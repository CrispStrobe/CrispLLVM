#!/usr/bin/env bash
# From the repository root in the pinned emsdk image. Use a fresh work dir.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$PWD/z80-wasm"
mkdir -p "$out/notices"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
node "$here/build-inputs.mjs"
repository="$(git -C src remote get-url origin)"
revision="$(git -C src rev-parse HEAD)"
python3 -m zipfile -e ninja-linux.zip tools
chmod +x tools/ninja
export PATH="$work/tools:$PATH"

common=(
  -S "$work/src/llvm" -G Ninja
  -DCMAKE_BUILD_TYPE=MinSizeRel
  -DLLVM_FORCE_VC_REPOSITORY="$repository" -DLLVM_FORCE_VC_REVISION="$revision"
  -DLLVM_ENABLE_PROJECTS="clang;lld"
  -DLLVM_TARGETS_TO_BUILD= -DLLVM_EXPERIMENTAL_TARGETS_TO_BUILD=Z80
  -DLLVM_DEFAULT_TARGET_TRIPLE=z80
  -DLLVM_INCLUDE_TESTS=OFF -DLLVM_INCLUDE_EXAMPLES=OFF
  -DLLVM_INCLUDE_DOCS=OFF -DLLVM_INCLUDE_BENCHMARKS=OFF
  -DLLVM_ENABLE_BINDINGS=OFF -DLLVM_ENABLE_ZLIB=OFF -DLLVM_ENABLE_ZSTD=OFF
  -DLLVM_ENABLE_LIBXML2=OFF -DLLVM_ENABLE_TERMINFO=OFF -DLLVM_ENABLE_LIBEDIT=OFF
  -DLLVM_PARALLEL_LINK_JOBS=1
  -DCLANG_ENABLE_CIR=OFF -DCLANG_ENABLE_STATIC_ANALYZER=OFF -DCLANG_ENABLE_ARCMT=OFF
)
# Generate the native helpers from the same fork. Do not mix TableGen
# from a different LLVM revision with the experimental Z80 backend.
cmake "${common[@]}" -B native -DCMAKE_C_COMPILER=gcc -DCMAKE_CXX_COMPILER=g++
ninja -C native llvm-tblgen llvm-min-tblgen clang-tblgen -j "$(nproc)"

flags=(
  -sINVOKE_RUN=0 -sEXIT_RUNTIME=1 -sSTACK_SIZE=4194304 -sINITIAL_HEAP=134217728
  -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=536870912 -sMODULARIZE=1
  -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node -sMALLOC=dlmalloc
  -sEXPORTED_RUNTIME_METHODS=FS,callMain
)
prefix="-mbulk-memory -ffile-prefix-map=$work=/crispllvm-z80"
emcmake cmake "${common[@]}" -B wasm \
  -DCMAKE_C_FLAGS="$prefix" -DCMAKE_CXX_FLAGS="$prefix" \
  -DCMAKE_EXE_LINKER_FLAGS="${flags[*]}" \
  -DLLVM_HOST_TRIPLE=wasm32-unknown-emscripten \
  -DLLVM_NATIVE_TOOL_DIR="$work/native/bin" \
  -DLLVM_TABLEGEN="$work/native/bin/llvm-tblgen" \
  -DCLANG_TABLEGEN="$work/native/bin/clang-tblgen" \
  -DLLVM_BUILD_TOOLS=OFF -DLLVM_INCLUDE_UTILS=OFF \
  -DLLVM_ENABLE_THREADS=OFF -DLLVM_ENABLE_PIC=OFF
ninja -C wasm clang lld -j "$(nproc)"

major="$(sed -n 's/^ *set(LLVM_VERSION_MAJOR \([0-9]*\)).*/\1/p' src/cmake/Modules/LLVMVersion.cmake)"
test -n "$major"
for ext in js wasm; do
  file="wasm/bin/clang.$ext"
  if [[ ! -e "$file" ]]; then file="wasm/bin/clang-$major.$ext"; fi
  if [[ ! -e "$file" ]]; then file="wasm/bin/clang.$ext-$major"; fi
  cp -L "$file" "$out/clang.$ext"
  cp -L "wasm/bin/lld.$ext" "$out/lld.$ext"
done
for tool in clang lld; do mv "$out/$tool.js" "$out/$tool.mjs"; done
em_root="$(dirname "$(command -v emcc)")"
cp src/LICENSE.TXT "$out/notices/LLVM-Z80-LICENSE.TXT"
cp src/NOTICE "$out/notices/LLVM-Z80-NOTICE"
cp src/compiler-rt/lib/builtins/z80/LICENSE "$out/notices/Z80-BUILTINS-LICENSE"
cp "$em_root/LICENSE" "$out/notices/EMSCRIPTEN-LICENSE.txt"
cp "$em_root/system/lib/libc/musl/COPYRIGHT" "$out/notices/MUSL-COPYRIGHT.txt"
printf '%s\n' "$revision" > "$out/revision.txt"
for tool in clang lld; do
  grep -aFq "$repository" "$out/$tool.wasm"
  grep -aFq "$revision" "$out/$tool.wasm"
done
if grep -aFq "$work" "$out/"*.wasm "$out/"*.mjs; then
  echo "temporary build directory leaked into Z80 payload" >&2
  exit 1
fi
(cd "$out" && sha256sum *.wasm *.mjs)
