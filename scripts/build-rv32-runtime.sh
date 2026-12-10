#!/usr/bin/env bash
# LLVM-05: the riscv32-console target runtime, built with the NATIVE reference
# Clang from the same LLVM source as the pack:
#   crt0.o, link.ld, include/bw_console.h, libbwconsole.a  (CrispLLVM, Apache-2.0)
#   libclang_rt.builtins.a  (compiler-rt GENERIC_SOURCES + RV32 helpers,
#                            Apache-2.0 WITH LLVM-exception)
#   scripts/build-rv32-runtime.sh <clang> <llvm-ar> <compiler-rt/lib/builtins> <outDir>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
clang="$(realpath "$1")"; ar="$(realpath "$2")"; src="$(realpath "$3")"; out="$(realpath -m "$4")"
rt="$here/../runtime/riscv32-console"
flags=(--target=riscv32-unknown-elf -march=rv32imac -mabi=ilp32 -O2 -ffreestanding -fno-builtin
       -fno-pic -fno-common -ffunction-sections -fdata-sections -ffile-prefix-map="$src"=/compiler-rt -ffile-prefix-map="$rt"=/runtime)
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
rm -rf "$out"; mkdir -p "$out/include"

"$clang" "${flags[@]}" -c "$rt/crt0.S" -o "$out/crt0.o"
"$clang" "${flags[@]}" -I"$rt/include" -c "$rt/bw_console.c" -o "$work/bw_console.o"
"$ar" rcsD "$out/libbwconsole.a" "$work/bw_console.o"
cp "$rt/link.ld" "$out/link.ld"
cp "$rt/include/bw_console.h" "$out/include/bw_console.h"

# The base GENERIC_SOURCES list exactly as the pinned CMakeLists declares it,
# plus the RV32 helpers riscv32_SOURCES adds. Not taken: cpu_model/riscv.c and
# riscv/fp_mode.c (need an OS / the F extension) and GENERIC_TF_SOURCES
# (128-bit float; no __int128 on RV32).
mapfile -t generic < <(awk '/^set\(GENERIC_SOURCES$/{on=1;next} on&&/^\)/{exit} on{gsub(/^ +| +$/,""); if ($0!="") print}' "$src/CMakeLists.txt")
[ "${#generic[@]}" -gt 100 ] || { echo "could not read GENERIC_SOURCES (${#generic[@]})" >&2; exit 1; }
objs=()
for f in "${generic[@]}" riscv/mulsi3.S riscv/save.S riscv/restore.S; do
  o="$work/b_$(echo "$f" | tr '/.' '__').o"
  "$clang" "${flags[@]}" -I"$src" -c "$src/$f" -o "$o"
  objs+=("$o")
done
"$ar" rcsD "$out/libclang_rt.builtins.a" "${objs[@]}"
echo "built ${#objs[@]} builtins into $out"
(cd "$out" && find . -type f -print0 | sort -z | xargs -0 sha256sum)
