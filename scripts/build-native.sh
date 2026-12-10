#!/usr/bin/env bash
# LLVM-01 step 1: native build from the locked source revision.
# Produces the TableGen generators used by the Emscripten cross build and a
# native reference Clang/LLD (WebAssembly backend only) for result comparison.
#   scripts/build-native.sh <inputCache> <workDir> <outDir>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cache="$(realpath "$1")"; work="$(realpath -m "$2")"; out="$(realpath -m "$3")"
jobs="${JOBS:-$(nproc)}"

mkdir -p "$work" "$out/bin"
"$here/extract-llvm.sh" "$cache" "$work/src"
python3 -m zipfile -e "$cache/ninja-linux.zip" "$work/tools" && chmod +x "$work/tools/ninja"
export PATH="$work/tools:$PATH"

cmake -S "$work/src/llvm" -B "$work/build" -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_C_COMPILER=gcc -DCMAKE_CXX_COMPILER=g++ \
  -DCMAKE_C_FLAGS="-ffile-prefix-map=$work=/crispllvm" \
  -DCMAKE_CXX_FLAGS="-ffile-prefix-map=$work=/crispllvm" \
  -DLLVM_ENABLE_PROJECTS="clang;lld" \
  -DLLVM_TARGETS_TO_BUILD="WebAssembly;RISCV;AVR;ARM" \
  -DLLVM_DEFAULT_TARGET_TRIPLE=wasm32-unknown-unknown \
  -DLLVM_INCLUDE_TESTS=OFF -DLLVM_INCLUDE_BENCHMARKS=OFF -DLLVM_INCLUDE_EXAMPLES=OFF \
  -DLLVM_INCLUDE_DOCS=OFF -DLLVM_ENABLE_BINDINGS=OFF \
  -DLLVM_ENABLE_ZLIB=OFF -DLLVM_ENABLE_ZSTD=OFF -DLLVM_ENABLE_LIBXML2=OFF \
  -DLLVM_ENABLE_TERMINFO=OFF -DLLVM_PARALLEL_LINK_JOBS=1 \
  -DCLANG_ENABLE_STATIC_ANALYZER=OFF -DCLANG_ENABLE_ARCMT=OFF

ninja -C "$work/build" -j "$jobs" llvm-tblgen llvm-min-tblgen clang-tblgen clang lld llvm-ar llvm-nm llvm-ranlib

for t in llvm-tblgen llvm-min-tblgen clang-tblgen lld llvm-ar llvm-nm; do
  cp "$work/build/bin/$t" "$out/bin/$t"
done
# clang is a symlink to clang-<major>; ship the real file under its plain name.
cp -L "$work/build/bin/clang" "$out/bin/clang"
ln -sf lld "$out/bin/wasm-ld"
major="$(sed -n 's/^ *set(LLVM_VERSION_MAJOR \([0-9]*\)).*/\1/p' "$work/src/cmake/Modules/LLVMVersion.cmake")"
mkdir -p "$out/lib/clang"
cp -r "$work/build/lib/clang/$major" "$out/lib/clang/$major"
# LLVM-05: the riscv32-console target runtime, built by this reference Clang.
"$here/build-rv32-runtime.sh" "$out/bin/clang" "$out/bin/llvm-ar" "$work/src/compiler-rt/lib/builtins" \
  "$out/runtime/riscv32-console"
ln -sf llvm-ar "$out/bin/llvm-ranlib"
# LLVM-12: the wasm32-wasi-console runtime (wasi-libc from its locked commit).
"$here/build-wasi-runtime.sh" "$out/bin" "$work/src/compiler-rt/lib/builtins" "$cache/wasi-libc" \
  "$out/runtime/wasm32-wasi-console"
# LLVM-07: the atmega328p-console target runtime.
"$here/build-avr-runtime.sh" "$out/bin/clang" "$out/bin/llvm-ar" "$work/src/compiler-rt/lib/builtins" \
  "$out/runtime/atmega328p-console"
# LLVM-06: the stm32f103-console target runtime (Cortex-M3, soft float).
"$here/build-stm32-runtime.sh" "$out/bin/clang" "$out/bin/llvm-ar" "$work/src/compiler-rt/lib/builtins" \
  "$out/runtime/stm32f103-console"
"$out/bin/clang" --version | tee "$out/VERSION.txt"
(cd "$out" && find . -type f -print0 | sort -z | xargs -0 sha256sum) > "$out/SHA256SUMS"
