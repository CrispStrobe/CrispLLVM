#!/usr/bin/env bash
# LLVM-12. Build a static C++ runtime alongside the existing WASI sysroot.
# Run after restoring compiler caches, independently for each pack.
# scripts/build-wasi-libcxx.sh <input cache> <native-out> <empty work dir>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cache="$(realpath "$1")"; native="$(realpath "$2")"; work="$(realpath -m "$3")"
bin="$native/bin"; wasi="$native/runtime/wasm32-wasi-console"; out="$wasi/libcxx"
src="$work/src"
mkdir -p "$work"
mkdir "$src"
node "$here/inputs.mjs" verify-libcxx "$cache"
read -r file top < <(node -e '
  const l = require(process.argv[1]).sources["llvm-project"];
  console.log(l.file, l.topdir)' "$here/../lock/inputs.json")
XZ_OPT=-T1 tar -xJf "$cache/$file" --strip-components=1 -C "$src" \
  --exclude='*/test' --exclude='*/benchmarks' \
  "$top"/{libc,libcxx,libcxxabi,runtimes,cmake,llvm/cmake,llvm/include/llvm/Config,libunwind/include}
python3 -m zipfile -e "$cache/ninja-linux.zip" "$work/tools"
chmod +x "$work/tools/ninja"
export PATH="$work/tools:$PATH"

# CMake 3.28 in the locked image has no Platform/WASI module. Follow the
# wasi-sdk-34 runtimes configuration and set UNIX for HandleLLVMOptions.
# Clang still targets wasm32-wasip1 and uses only the target sysroot.
# LLVM 23's charconv.cpp uses shared/fp_bits.h and the LLVM libc support
# headers. Keep those private to this runtime build, outside the WASI sysroot.
flags="-I$src/libc -ffile-prefix-map=$work=/crispllvm-cxx -ffile-prefix-map=$native=/native"
cmake -S "$src/runtimes" -B "$work/build" -G Ninja \
  -DCMAKE_BUILD_TYPE=MinSizeRel -DCMAKE_SYSTEM_NAME=WASI -DCMAKE_SYSTEM_PROCESSOR=wasm32 -DUNIX:BOOL=ON \
  -DCMAKE_INSTALL_PREFIX="$out" -DCMAKE_SYSROOT="$wasi/sysroot" \
  -DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY \
  -DCMAKE_C_COMPILER="$bin/clang" -DCMAKE_CXX_COMPILER="$bin/clang" \
  -DCMAKE_C_COMPILER_TARGET=wasm32-wasip1 -DCMAKE_CXX_COMPILER_TARGET=wasm32-wasip1 \
  -DCMAKE_C_FLAGS="$flags" -DCMAKE_CXX_FLAGS="$flags" \
  -DCMAKE_AR="$bin/llvm-ar" -DCMAKE_RANLIB="$bin/llvm-ranlib" -DCMAKE_NM="$bin/llvm-nm" \
  -DLLVM_ENABLE_RUNTIMES='libcxx;libcxxabi' -DLLVM_ENABLE_PER_TARGET_RUNTIME_DIR=OFF \
  -DLLVM_INCLUDE_TESTS=OFF -DLLVM_INCLUDE_DOCS=OFF -DLIBCXX_INCLUDE_BENCHMARKS=OFF \
  -DLIBCXX_ENABLE_SHARED=OFF -DLIBCXXABI_ENABLE_SHARED=OFF \
  -DLIBCXX_USE_COMPILER_RT=ON -DLIBCXXABI_USE_COMPILER_RT=ON \
  -DLIBCXX_ENABLE_EXCEPTIONS=OFF -DLIBCXXABI_ENABLE_EXCEPTIONS=OFF \
  -DLIBCXXABI_USE_LLVM_UNWINDER=OFF -DLIBCXXABI_SILENT_TERMINATE=ON \
  -DLIBCXX_ENABLE_RTTI=OFF -DLIBCXX_ENABLE_THREADS=OFF -DLIBCXXABI_ENABLE_THREADS=OFF \
  -DLIBCXX_ENABLE_FILESYSTEM=OFF -DLIBCXX_ENABLE_TIME_ZONE_DATABASE=OFF \
  -DLIBCXX_ENABLE_LOCALIZATION=OFF -DLIBCXX_ENABLE_RANDOM_DEVICE=OFF \
  -DLIBCXX_INSTALL_MODULES=OFF -DLIBCXX_ENABLE_ABI_LINKER_SCRIPT=OFF
ninja -C "$work/build" -k 0 -j "${JOBS:-$(nproc)}" install
for f in lib/libc++.a lib/libc++abi.a include/c++/v1/{__config_site,vector,string,algorithm}; do
  test -s "$out/$f" || { echo "missing libc++ member: $f" >&2; exit 1; }
done
cp "$src/libcxx/LICENSE.TXT" "$wasi/notices/LIBCXX-LICENSE.TXT"
cp "$src/libcxxabi/LICENSE.TXT" "$wasi/notices/LIBCXXABI-LICENSE.TXT"
