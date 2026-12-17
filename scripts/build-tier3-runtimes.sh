#!/usr/bin/env bash
# Build Tier 3 upstream LLVM 23.1.7 optional target runtimes:
#   aarch64-console  (Raspberry Pi 3/4/5 64-bit bare-metal, PL011 UART)
#   i386-console     (32-bit protected mode x86, COM1 0x3F8)
# Usage:
#   scripts/build-tier3-runtimes.sh <clang> <llvm-ar> <compiler-rt/lib/builtins> <outRoot> [target...]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"
clang="$(realpath "$1")"; ar="$(realpath "$2")"; src="$(realpath "$3")"; out_root="$(realpath -m "$4")"
shift 4

targets=("$@")
if [ "${#targets[@]}" -eq 0 ]; then
  targets=(aarch64-console i386-console)
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

cmake_list() {
  awk -v name="$1" '$0 ~ "^ *set\\(" name "$" {on=1; next} on && /^ *\)/ {exit} on {gsub(/^ +| +$/, ""); if ($0 != "") print}' \
    "$src/CMakeLists.txt" | while read -r e; do
      if [[ "$e" =~ ^\$\{([A-Za-z0-9_]+)\}$ ]]; then cmake_list "${BASH_REMATCH[1]}"; else echo "$e"; fi
    done
}

build_target() {
  local name="$1"; shift
  local out="$out_root/$name" rt="$root/runtime/$name" w="$work/$name"
  local flags=("$@" -Os -ffreestanding -fno-builtin -ffunction-sections -fdata-sections
               ${CLANG_HEADERS:+-isystem "$CLANG_HEADERS"}
               -ffile-prefix-map="$src"=/compiler-rt -ffile-prefix-map="$rt"=/runtime)
  rm -rf "$out" "$w"; mkdir -p "$out/include" "$w"
  "$clang" "${flags[@]}" -c "$rt/crt0.S" -o "$out/crt0.o"
  "$clang" "${flags[@]}" -I"$rt/include" -c "$rt/bw_console.c" -o "$w/bw_console.o"
  "$ar" rcsD "$out/libbwconsole.a" "$w/bw_console.o"
  cp "$rt/link.ld" "$out/link.ld"
  cp "$rt/include/bw_console.h" "$out/include/bw_console.h"
  local objs=()
  mapfile -t generic < <(cmake_list GENERIC_SOURCES)
  for f in "${generic[@]}"; do
    # Skip floating-point and 128-bit builtins for integer bare-metal (-mgeneral-regs-only / -msoft-float).
    case "$f" in
      *tf3.c|*xf3.c|*ti*.c|*sf*.c|*df*.c|*hf*.c|*bf*.c|float*.c|fix*.c|extend*.c|trunc*.c|compare*.c|powi*.c|mul?c3.c|div?c3.c|fp_mode.c) continue ;;
    esac
    local o="$w/b_$(echo "$f" | tr '/.' '__').o"
    "$clang" "${flags[@]}" -I"$src" -c "$src/$f" -o "$o"
    objs+=("$o")
  done
  "$ar" rcsD "$out/libclang_rt.builtins.a" "${objs[@]}"
  echo "built $name (${#objs[@]} builtins)"
}

for t in "${targets[@]}"; do
  case "$t" in
    aarch64-console)
      build_target aarch64-console --target=aarch64-none-elf -mcpu=cortex-a53 -mgeneral-regs-only
      ;;
    i386-console)
      build_target i386-console --target=i386-unknown-elf -march=i386 -msoft-float -mno-sse -mno-mmx
      ;;
    *)
      echo "unknown Tier 3 target: $t" >&2
      exit 1
      ;;
  esac
done
