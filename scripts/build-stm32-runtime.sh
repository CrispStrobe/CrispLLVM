#!/usr/bin/env bash
# LLVM-06: the stm32f103-console target runtime (thumbv7m, soft float), built
# with the NATIVE reference Clang from the same LLVM source as the pack:
#   crt0.o, link.ld, include/bw_console.h, libbwconsole.a  (CrispLLVM, Apache-2.0)
#   libclang_rt.builtins.a  (compiler-rt, Apache-2.0 WITH LLVM-exception)
#   scripts/build-stm32-runtime.sh <clang> <llvm-ar> <compiler-rt/lib/builtins> <outDir>
# The builtins are compiler-rt's arm_SOURCES for a bare-metal EABI target as the
# pinned CMakeLists declares them: arm_or_thumb2_base_SOURCES (which includes
# GENERIC_SOURCES) + arm_EABI_RT_SOURCES + arm_EABI_CLIB_SOURCES, with each
# generic C file dropped where an arm/ assembly version of the same name exists
# (CMake's filter_builtin_sources). Not included: the optional optimized
# soft-float assembly, the Linux __sync helpers and the Thumb-1 (v6-M) jump
# tables, none of which a Cortex-M3 console program needs.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
clang="$(realpath "$1")"; ar="$(realpath "$2")"; src="$(realpath "$3")"; out="$(realpath -m "$4")"
rt="$here/../runtime/stm32f103-console"
flags=(--target=thumbv7m-none-eabi -mcpu=cortex-m3 -mfloat-abi=soft -Os -ffreestanding -fno-builtin
       -ffunction-sections -fdata-sections -ffile-prefix-map="$src"=/compiler-rt -ffile-prefix-map="$rt"=/runtime)
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
rm -rf "$out"; mkdir -p "$out/include"

"$clang" "${flags[@]}" -c "$rt/crt0.S" -o "$out/crt0.o"
"$clang" "${flags[@]}" -I"$rt/include" -c "$rt/bw_console.c" -o "$work/bw_console.o"
"$ar" rcsD "$out/libbwconsole.a" "$work/bw_console.o"
cp "$rt/link.ld" "$out/link.ld"
cp "$rt/include/bw_console.h" "$out/include/bw_console.h"

list() {   # the entries of set(NAME ...) at any indentation, ${VAR} expanded
  awk -v name="$1" '$0 ~ "^ *set\\(" name "$" {on=1; next} on && /^ *\)/ {exit} on {gsub(/^ +| +$/, ""); if ($0 != "") print}' \
    "$src/CMakeLists.txt" | while read -r e; do
      if [[ "$e" =~ ^\$\{([A-Za-z0-9_]+)\}$ ]]; then list "${BASH_REMATCH[1]}"; else echo "$e"; fi
    done
}
mapfile -t sources < <(list arm_or_thumb2_base_SOURCES; list arm_EABI_RT_SOURCES; list arm_EABI_CLIB_SOURCES)
[ "${#sources[@]}" -gt 100 ] || { echo "could not read the arm source lists (${#sources[@]})" >&2; exit 1; }
declare -A arch=()
for f in "${sources[@]}"; do [[ "$f" == arm/* ]] && arch["$(basename "${f%.*}")"]=1; done
objs=()
for f in "${sources[@]}"; do
  [[ "$f" != */* && -n "${arch[${f%.*}]:-}" ]] && continue
  o="$work/b_$(echo "$f" | tr '/.' '__').o"
  "$clang" "${flags[@]}" -I"$src" -c "$src/$f" -o "$o"
  objs+=("$o")
done
"$ar" rcsD "$out/libclang_rt.builtins.a" "${objs[@]}"
echo "built ${#objs[@]} builtins into $out"
(cd "$out" && find . -type f -print0 | sort -z | xargs -0 sha256sum)
