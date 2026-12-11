#!/usr/bin/env bash
# LLVM-01 step 2: cross-build Clang and LLD for the browser (wasm32-unknown-emscripten)
# using the native generators from build-native.sh. Single-threaded; no pthreads.
#   scripts/build-wasm.sh <inputCache> <nativeDir> <workDir> <outDir>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cache="$(realpath "$1")"; native="$(realpath "$2")"; work="$(realpath -m "$3")"; out="$(realpath -m "$4")"
jobs="${JOBS:-$(nproc)}"

mkdir -p "$work" "$out"
"$here/extract-llvm.sh" "$cache" "$work/src"
python3 -m zipfile -e "$cache/ninja-linux.zip" "$work/tools" && chmod +x "$work/tools/ninja"
export PATH="$work/tools:$PATH"
emcc --version | head -1 | tee "$out/EMCC_VERSION.txt"

# Kept in one place so the manifest can record exactly what the host was built with.
link_flags=(
  -sINVOKE_RUN=0 -sEXIT_RUNTIME=1
  -sSTACK_SIZE=4194304 -sINITIAL_HEAP=134217728 -sALLOW_MEMORY_GROWTH=1
  -sMAXIMUM_MEMORY=536870912
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node
  -sMALLOC=dlmalloc -sEXPORTED_RUNTIME_METHODS=FS,callMain
)
printf '%s\n' "${link_flags[@]}" > "$out/EMSCRIPTEN_LINK_FLAGS.txt"
prefix_map="-ffile-prefix-map=$work=/crispllvm"

emcmake cmake -S "$work/src/llvm" -B "$work/build" -G Ninja \
  -DCMAKE_BUILD_TYPE=MinSizeRel \
  -DCMAKE_C_FLAGS="-mbulk-memory $prefix_map" \
  -DCMAKE_CXX_FLAGS="-mbulk-memory $prefix_map" \
  -DCMAKE_EXE_LINKER_FLAGS="${link_flags[*]}" \
  -DLLVM_NATIVE_TOOL_DIR="$native/bin" \
  -DLLVM_TABLEGEN="$native/bin/llvm-tblgen" \
  -DCLANG_TABLEGEN="$native/bin/clang-tblgen" \
  -DLLVM_ENABLE_PROJECTS="clang;lld" \
  -DLLVM_HOST_TRIPLE=wasm32-unknown-emscripten \
  -DLLVM_DEFAULT_TARGET_TRIPLE=wasm32-unknown-unknown \
  -DLLVM_TARGETS_TO_BUILD="WebAssembly;RISCV;AVR;ARM" \
  -DLLVM_ENABLE_THREADS=OFF -DLLVM_ENABLE_PIC=OFF \
  -DLLVM_BUILD_TOOLS=OFF -DLLVM_INCLUDE_TESTS=OFF -DLLVM_INCLUDE_BENCHMARKS=OFF \
  -DLLVM_INCLUDE_EXAMPLES=OFF -DLLVM_INCLUDE_DOCS=OFF -DLLVM_INCLUDE_UTILS=OFF \
  -DLLVM_ENABLE_BINDINGS=OFF -DLLVM_ENABLE_ZLIB=OFF -DLLVM_ENABLE_ZSTD=OFF \
  -DLLVM_ENABLE_LIBXML2=OFF -DLLVM_ENABLE_TERMINFO=OFF -DLLVM_ENABLE_LIBEDIT=OFF \
  -DLLVM_PARALLEL_LINK_JOBS=1 \
  -DCLANG_ENABLE_STATIC_ANALYZER=OFF -DCLANG_ENABLE_ARCMT=OFF

ninja -C "$work/build" -j "$jobs" clang lld
ls -la "$work/build/bin"

major="$(sed -n 's/^ *set(LLVM_VERSION_MAJOR \([0-9]*\)).*/\1/p' "$work/src/cmake/Modules/LLVMVersion.cmake")"
# CMake's versioned-tool naming varies; take the real file behind whichever name exists.
pick() {
  for c in "$@"; do [ -e "$work/build/bin/$c" ] && { echo "$work/build/bin/$c"; return; }; done
  echo "none of: $*" >&2; return 1
}
cp -L "$(pick "clang-$major.js" "clang.js-$major" clang.js)" "$out/clang.mjs"
cp -L "$(pick clang.wasm "clang-$major.wasm")" "$out/clang.wasm"
cp -L "$(pick lld.js)" "$out/lld.mjs"
cp -L "$(pick lld.wasm)" "$out/lld.wasm"
mkdir -p "$out/resource"
cp -r "$work/build/lib/clang/$major/include" "$out/resource/include"
echo "$major" > "$out/LLVM_MAJOR.txt"

# Notices for code compiled into the compiler host (Emscripten runtime, musl, dlmalloc).
em_root="$(dirname "$(command -v emcc)")"
mkdir -p "$out/notices"
cp "$work/src/llvm/LICENSE.TXT" "$out/notices/LLVM-LICENSE.TXT"
cp "$em_root/LICENSE" "$out/notices/EMSCRIPTEN-LICENSE.txt"
cp "$em_root/system/lib/libc/musl/COPYRIGHT" "$out/notices/MUSL-COPYRIGHT.txt"
