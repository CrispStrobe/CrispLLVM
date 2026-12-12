#!/usr/bin/env bash
# Run from the repository root in the pinned emsdk image. Each slot uses
# independent sources, native generators and Emscripten build directories.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$PWD/xtensa-wasm"
if [[ -e "$out" ]]; then
  echo "Expected a fresh output directory at $out" >&2
  exit 1
fi
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
node "$here/build-inputs.mjs"
# Read the original URL, even when a local Git configuration rewrites fetches.
repository="$(git -C src config --get remote.origin.url)"
revision="$(git -C src rev-parse HEAD)"
python3 -m zipfile -e ninja-linux.zip tools
chmod +x tools/ninja
export PATH="$work/tools:$PATH"

# Espressif's 22.1.4 tree lists Xtensa as experimental and includes the
# Xtensa ELF backend in LLD. No embedded SDK or runtime project is needed.
common=(
  -S "$work/src/llvm" -G Ninja
  -DCMAKE_BUILD_TYPE=MinSizeRel
  -DLLVM_FORCE_VC_REPOSITORY="$repository" -DLLVM_FORCE_VC_REVISION="$revision"
  -DLLVM_ENABLE_PROJECTS="clang;lld"
  -DLLVM_TARGETS_TO_BUILD= -DLLVM_EXPERIMENTAL_TARGETS_TO_BUILD=Xtensa
  -DLLVM_DEFAULT_TARGET_TRIPLE=xtensa-esp-elf
  -DLLVM_INCLUDE_TESTS=OFF -DLLVM_INCLUDE_EXAMPLES=OFF
  -DLLVM_INCLUDE_DOCS=OFF -DLLVM_INCLUDE_BENCHMARKS=OFF
  -DLLVM_ENABLE_BINDINGS=OFF -DLLVM_ENABLE_ZLIB=OFF -DLLVM_ENABLE_ZSTD=OFF
  -DLLVM_ENABLE_LIBXML2=OFF -DLLVM_ENABLE_TERMINFO=OFF -DLLVM_ENABLE_LIBEDIT=OFF
  -DLLVM_PARALLEL_LINK_JOBS=1
  -DCLANG_ENABLE_CIR=OFF -DCLANG_ENABLE_STATIC_ANALYZER=OFF -DCLANG_ENABLE_ARCMT=OFF
)
cmake "${common[@]}" -B native -DCMAKE_C_COMPILER=gcc -DCMAKE_CXX_COMPILER=g++
ninja -C native llvm-tblgen llvm-min-tblgen clang-tblgen -j "$(nproc)"

flags=(
  -sINVOKE_RUN=0 -sEXIT_RUNTIME=1 -sSTACK_SIZE=4194304 -sINITIAL_HEAP=134217728
  -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=536870912 -sMODULARIZE=1
  -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node -sMALLOC=dlmalloc
  -sEXPORTED_RUNTIME_METHODS=FS,callMain
)
prefix="-mbulk-memory -ffile-prefix-map=$work=/crispllvm-xtensa"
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
mkdir -p payload/notices
for ext in js wasm; do
  file="wasm/bin/clang.$ext"
  if [[ ! -e "$file" ]]; then file="wasm/bin/clang-$major.$ext"; fi
  if [[ ! -e "$file" ]]; then file="wasm/bin/clang.$ext-$major"; fi
  cp -L "$file" "payload/clang.$ext"
  cp -L "wasm/bin/lld.$ext" "payload/lld.$ext"
done
for tool in clang lld; do
  mv "payload/$tool.js" "payload/$tool.mjs"
  grep -aFq "$repository" "payload/$tool.wasm"
  grep -aFq "$revision" "payload/$tool.wasm"
done
if grep -aFq "$work" payload/*.wasm payload/*.mjs; then
  echo "temporary build directory leaked into Xtensa payload" >&2
  exit 1
fi

# The fork has separate legacy copyright statements for Clang and LLD.
em_root="$(dirname "$(command -v emcc)")"
cp src/LICENSE.TXT payload/notices/LLVM-XTENSA-LICENSE.TXT
cp src/clang/LICENSE.TXT payload/notices/CLANG-LICENSE.TXT
cp src/lld/LICENSE.TXT payload/notices/LLD-LICENSE.TXT
cp "$em_root/LICENSE" payload/notices/EMSCRIPTEN-LICENSE.txt
cp "$em_root/system/lib/libc/musl/COPYRIGHT" payload/notices/MUSL-COPYRIGHT.txt
printf '%s\n' 'dlmalloc by Doug Lea (-sMALLOC=dlmalloc)' \
  'CC0-1.0 https://creativecommons.org/publicdomain/zero/1.0/' > payload/notices/DLMALLOC.txt
printf '%s\n' "$revision" > payload/revision.txt
(cd payload && sha256sum *.wasm *.mjs revision.txt notices/*)
mv payload "$out"
