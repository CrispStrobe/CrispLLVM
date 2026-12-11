#!/usr/bin/env bash
# LLVM-12: the wasm32-wasi-console runtime, built from source by the NATIVE
# reference Clang: compiler-rt builtins for wasm32 (GENERIC + GENERIC_TF) and
# wasi-libc (locked commit) with dlmalloc, static only, with libsetjmp (setjmp/
# longjmp over WebAssembly exception handling — CrispBASIC's error trapping
# needs it). Nothing is
# downloaded: wasi-libc is given our builtins instead of fetching its own.
#   scripts/build-wasi-runtime.sh <native-bin> <compiler-rt/lib/builtins> <wasi-libc src> <outDir>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
bin="$(realpath "$1")"; crt="$(realpath "$2")"; wasi="$(realpath "$3")"; out="$(realpath -m "$4")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
rm -rf "$out"; mkdir -p "$out/lib" "$out/sysroot/lib/wasm32-wasip1" "$out/sysroot/include" "$out/notices"

"$here/build-builtins.sh" "$bin/clang" "$bin/llvm-ar" "$crt" "$out/lib/libclang_rt.builtins-wasm32.a" \
  "GENERIC_SOURCES GENERIC_TF_SOURCES" -- --target=wasm32-wasip1 -O2 -ffreestanding -fno-builtin

cmake -S "$wasi" -B "$work/build" -G Ninja \
  -DCMAKE_C_COMPILER="$bin/clang" -DCMAKE_AR="$bin/llvm-ar" -DCMAKE_NM="$bin/llvm-nm" -DCMAKE_RANLIB="$bin/llvm-ranlib" \
  -DCMAKE_C_FLAGS="-ffile-prefix-map=$wasi=/wasi-libc" \
  -DTARGET_TRIPLE=wasm32-wasip1 -DMALLOC=dlmalloc -DBUILD_SHARED=OFF -DSETJMP=ON -DBUILD_TESTS=OFF \
  -DBUILTINS_LIB="$out/lib/libclang_rt.builtins-wasm32.a" -DCMAKE_INSTALL_PREFIX="$work/sysroot"
ninja -C "$work/build"
ninja -C "$work/build" install

# Only what the profile links, and every header.
cp -r "$work/sysroot/include/wasm32-wasip1" "$out/sysroot/include/wasm32-wasip1"
for f in crt1-command.o libc.a libm.a libsetjmp.a; do cp "$work/sysroot/lib/wasm32-wasip1/$f" "$out/sysroot/lib/wasm32-wasip1/$f"; done
# LLVM-12 C++: allocation and virtual-call traps for C++ without exceptions/RTTI (CrispLLVM, original).
"$bin/clang" --target=wasm32-wasip1 --sysroot="$out/sysroot" -O2 -std=c++20 -fno-exceptions -fno-rtti \
  -ffile-prefix-map="$here/../runtime"=/runtime -c "$here/../runtime/wasm32-wasi-console/cxxrt.cpp" -o "$work/cxxrt.o"
"$bin/llvm-ar" rcsD "$out/lib/libcxxrt-lite.a" "$work/cxxrt.o"
cp "$wasi/LICENSE" "$out/notices/WASI-LIBC-LICENSE"
cp "$wasi/LICENSE-MIT" "$out/notices/WASI-LIBC-LICENSE-MIT"
cp "$wasi/libc-top-half/musl/COPYRIGHT" "$out/notices/MUSL-COPYRIGHT"
cp "$wasi/libc-bottom-half/cloudlibc/LICENSE" "$out/notices/CLOUDLIBC-LICENSE"
echo "wasi console runtime: $(find "$out" -type f | wc -l) files"
