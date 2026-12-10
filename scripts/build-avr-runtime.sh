#!/usr/bin/env bash
# LLVM-07: the atmega328p-console target runtime, built with the NATIVE reference
# Clang from the same LLVM source as the pack:
#   crt0.o, link.ld, include/bw_console.h, libbwconsole.a  (CrispLLVM, Apache-2.0)
#   libclang_rt.builtins.a  (bw_avr_arith.S [CrispLLVM] + compiler-rt avr_SOURCES,
#                            Apache-2.0 WITH LLVM-exception)
#   scripts/build-avr-runtime.sh <clang> <llvm-ar> <compiler-rt/lib/builtins> <outDir>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
clang="$(realpath "$1")"; ar="$(realpath "$2")"; src="$(realpath "$3")"; out="$(realpath -m "$4")"
rt="$here/../runtime/atmega328p-console"
flags=(--target=avr -mmcu=atmega328p -Os -ffreestanding -fno-builtin -ffunction-sections -fdata-sections
       -ffile-prefix-map="$src"=/compiler-rt -ffile-prefix-map="$rt"=/runtime)
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
rm -rf "$out"; mkdir -p "$out/include"

"$clang" "${flags[@]}" -c "$rt/crt0.S" -o "$out/crt0.o"
"$clang" "${flags[@]}" -I"$rt/include" -c "$rt/bw_console.c" -o "$work/bw_console.o"
"$ar" rcsD "$out/libbwconsole.a" "$work/bw_console.o"
cp "$rt/link.ld" "$out/link.ld"
cp "$rt/include/bw_console.h" "$out/include/bw_console.h"

# avr_SOURCES = the AVR assembly helpers + GENERIC_SOURCES, exactly as the pinned
# CMakeLists declares them, EXCEPT divmodsi4.c and udivmodsi4.c: Clang's AVR
# backend calls __divmodsi4/__udivmodsi4 with libgcc's register convention, and
# those generic C versions (same names, C convention) compute wrong results.
# bw_avr_arith.S provides them, and __mulsi3, in the right convention.
mapfile -t generic < <(awk '/^set\(GENERIC_SOURCES$/{on=1;next} on&&/^\)/{exit} on{gsub(/^ +| +$/,""); if ($0!="") print}' "$src/CMakeLists.txt")
[ "${#generic[@]}" -gt 100 ] || { echo "could not read GENERIC_SOURCES (${#generic[@]})" >&2; exit 1; }
"$clang" "${flags[@]}" -c "$rt/bw_avr_arith.S" -o "$work/a_bw_avr_arith.o"
objs=("$work/a_bw_avr_arith.o")
for f in avr/mulqi3.S avr/mulhi3.S avr/exit.S avr/divmodhi4.S avr/udivmodhi4.S avr/divmodqi4.S avr/udivmodqi4.S "${generic[@]}"; do
  case "$f" in divmodsi4.c|udivmodsi4.c) continue ;; esac
  o="$work/b_$(echo "$f" | tr '/.' '__').o"
  "$clang" "${flags[@]}" -I"$src" -c "$src/$f" -o "$o"
  objs+=("$o")
done
"$ar" rcsD "$out/libclang_rt.builtins.a" "${objs[@]}"
echo "built ${#objs[@]} builtins into $out"
(cd "$out" && find . -type f -print0 | sort -z | xargs -0 sha256sum)
