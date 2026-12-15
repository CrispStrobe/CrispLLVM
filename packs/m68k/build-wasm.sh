#!/usr/bin/env bash
# AMIGA-06: Optional Emscripten WebAssembly cross-build of experimental
# LLVM 23.1.7 M68k Clang (no LLD needed; packs/m68k/linker.mjs links EM_68K).
#   packs/m68k/build-wasm.sh <inputCache> <nativeDir> <workDir> <outDir>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
cache="$(realpath "$1")"; native="$(realpath "$2")"; work="$(realpath -m "$3")"; out="$(realpath -m "$4")"
jobs="${JOBS:-$(nproc)}"

mkdir -p "$work" "$out"
"$root/scripts/extract-llvm.sh" "$cache" "$work/src"
python3 -m zipfile -e "$cache/ninja-linux.zip" "$work/tools" && chmod +x "$work/tools/ninja"
export PATH="$work/tools:$PATH"
emcc --version | head -1 | tee "$out/EMCC_VERSION.txt"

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
  -DLLVM_ENABLE_PROJECTS="clang" \
  -DLLVM_HOST_TRIPLE=wasm32-unknown-emscripten \
  -DLLVM_DEFAULT_TARGET_TRIPLE=m68k-unknown-elf \
  -DLLVM_TARGETS_TO_BUILD="" \
  -DLLVM_EXPERIMENTAL_TARGETS_TO_BUILD="M68k" \
  -DLLVM_ENABLE_THREADS=OFF -DLLVM_ENABLE_PIC=OFF \
  -DLLVM_BUILD_TOOLS=OFF -DLLVM_INCLUDE_TESTS=OFF -DLLVM_INCLUDE_BENCHMARKS=OFF \
  -DLLVM_INCLUDE_EXAMPLES=OFF -DLLVM_INCLUDE_DOCS=OFF -DLLVM_INCLUDE_UTILS=OFF \
  -DLLVM_ENABLE_BINDINGS=OFF -DLLVM_ENABLE_ZLIB=OFF -DLLVM_ENABLE_ZSTD=OFF \
  -DLLVM_ENABLE_LIBXML2=OFF -DLLVM_ENABLE_TERMINFO=OFF -DLLVM_ENABLE_LIBEDIT=OFF \
  -DLLVM_PARALLEL_LINK_JOBS=1 \
  -DCLANG_ENABLE_STATIC_ANALYZER=OFF -DCLANG_ENABLE_ARCMT=OFF

ninja -C "$work/build" -j "$jobs" clang

major="$(sed -n 's/^ *set(LLVM_VERSION_MAJOR \([0-9]*\)).*/\1/p' "$work/src/cmake/Modules/LLVMVersion.cmake")"
pick() {
  for c in "$@"; do [ -e "$work/build/bin/$c" ] && { echo "$work/build/bin/$c"; return; }; done
  echo "none of: $*" >&2; return 1
}
cp -L "$(pick "clang-$major.js" "clang.js-$major" clang.js)" "$out/clang.mjs"
cp -L "$(pick clang.wasm "clang-$major.wasm")" "$out/clang.wasm"
mkdir -p "$out/resource"
cp -r "$work/build/lib/clang/$major/include" "$out/resource/include"
echo "$major" > "$out/LLVM_MAJOR.txt"

em_root="$(dirname "$(command -v emcc)")"
mkdir -p "$out/notices"
cp "$work/src/llvm/LICENSE.TXT" "$out/notices/LLVM-LICENSE.TXT"
cp "$em_root/LICENSE" "$out/notices/EMSCRIPTEN-LICENSE.txt"
cp "$em_root/system/lib/libc/musl/COPYRIGHT" "$out/notices/MUSL-COPYRIGHT.txt"
