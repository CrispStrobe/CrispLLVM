#!/usr/bin/env bash
# AMIGA-06: Optional native build of experimental LLVM 23.1.7 M68k Clang
# (and TableGen generators) plus the base-68000 freestanding runtime.
# Uses the locked llvm-project 23.1.7 archive from lock/inputs.json.
#   packs/m68k/build-native.sh <inputCache> <workDir> <outDir>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
cache="$(realpath "$1")"; work="$(realpath -m "$2")"; out="$(realpath -m "$3")"
jobs="${JOBS:-$(nproc)}"

mkdir -p "$work" "$out/bin"
"$root/scripts/extract-llvm.sh" "$cache" "$work/src"
python3 -m zipfile -e "$cache/ninja-linux.zip" "$work/tools" && chmod +x "$work/tools/ninja"
export PATH="$work/tools:$PATH"

cmake -S "$work/src/llvm" -B "$work/build" -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_C_COMPILER=gcc -DCMAKE_CXX_COMPILER=g++ \
  -DCMAKE_C_FLAGS="-ffile-prefix-map=$work=/crispllvm" \
  -DCMAKE_CXX_FLAGS="-ffile-prefix-map=$work=/crispllvm" \
  -DLLVM_ENABLE_PROJECTS="clang" \
  -DLLVM_TARGETS_TO_BUILD="" \
  -DLLVM_EXPERIMENTAL_TARGETS_TO_BUILD="M68k" \
  -DLLVM_DEFAULT_TARGET_TRIPLE=m68k-unknown-elf \
  -DLLVM_INCLUDE_TESTS=OFF -DLLVM_INCLUDE_BENCHMARKS=OFF -DLLVM_INCLUDE_EXAMPLES=OFF \
  -DLLVM_INCLUDE_DOCS=OFF -DLLVM_ENABLE_BINDINGS=OFF \
  -DLLVM_ENABLE_ZLIB=OFF -DLLVM_ENABLE_ZSTD=OFF -DLLVM_ENABLE_LIBXML2=OFF \
  -DLLVM_ENABLE_TERMINFO=OFF -DLLVM_PARALLEL_LINK_JOBS=1 \
  -DCLANG_ENABLE_STATIC_ANALYZER=OFF -DCLANG_ENABLE_ARCMT=OFF

ninja -C "$work/build" -j "$jobs" llvm-tblgen llvm-min-tblgen clang-tblgen clang

for t in llvm-tblgen llvm-min-tblgen clang-tblgen; do
  cp "$work/build/bin/$t" "$out/bin/$t"
done
cp -L "$work/build/bin/clang" "$out/bin/clang"

major="$(sed -n 's/^ *set(LLVM_VERSION_MAJOR \([0-9]*\)).*/\1/p' "$work/src/cmake/Modules/LLVMVersion.cmake")"
mkdir -p "$out/lib/clang"
cp -r "$work/build/lib/clang/$major" "$out/lib/clang/$major"

"$here/build-runtime.sh" "$out/bin/clang" "$work/src/compiler-rt/lib/builtins" "$out/runtime/m68k-bare-68000"
"$out/bin/clang" --version | tee "$out/VERSION.txt"
(cd "$out" && find . -type f -print0 | sort -z | xargs -0 sha256sum) > "$out/SHA256SUMS"
