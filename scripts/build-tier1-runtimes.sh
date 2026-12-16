#!/usr/bin/env bash
# Tier 1 MCU runtimes reusing the ALREADY-BUILT general LLVM 23.1.7 backends
# (AVR, ARM, RISCV) — zero extra compiler Wasm binaries required:
#   atmega2560-console  (Arduino Mega 2560, avr:6)
#   attiny85-console    (ATtiny85, avr:25)
#   rp2040-console      (Raspberry Pi Pico, Cortex-M0+, thumbv6m)
#   nrf51822-console    (BBC micro:bit v1, Cortex-M0, thumbv6m)
#   nrf52833-console    (BBC micro:bit v2, Cortex-M4, thumbv7em)
#   samd51-console      (Adafruit PyBadge, Cortex-M4, thumbv7em)
#   stm32f413-console   (LEGO SPIKE Prime, Cortex-M4, thumbv7em)
#   esp32c3-console     (ESP32-C3, RISC-V rv32imc)
# Usage:
#   scripts/build-tier1-runtimes.sh <clang> <llvm-ar> <compiler-rt/lib/builtins> <outRoot> [target...]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"
clang="$(realpath "$1")"; ar="$(realpath "$2")"; src="$(realpath "$3")"; out_root="$(realpath -m "$4")"
shift 4

targets=("$@")
if [ "${#targets[@]}" -eq 0 ]; then
  targets=(
    atmega2560-console
    attiny85-console
    rp2040-console
    nrf51822-console
    nrf52833-console
    samd51-console
    stm32f413-console
    esp32c3-console
  )
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

cmake_list() {
  awk -v name="$1" '$0 ~ "^ *set\\(" name "$" {on=1; next} on && /^ *\)/ {exit} on {gsub(/^ +| +$/, ""); if ($0 != "") print}' \
    "$src/CMakeLists.txt" | while read -r e; do
      if [[ "$e" =~ ^\$\{([A-Za-z0-9_]+)\}$ ]]; then cmake_list "${BASH_REMATCH[1]}"; else echo "$e"; fi
    done
}

build_avr() {
  local name="$1" mcu="$2" out="$out_root/$1" rt="$root/runtime/$1"
  local flags=(--target=avr -mmcu="$mcu" -Os -ffreestanding -fno-builtin -ffunction-sections -fdata-sections
               -ffile-prefix-map="$src"=/compiler-rt -ffile-prefix-map="$rt"=/runtime)
  local w="$work/$name"
  rm -rf "$out" "$w"; mkdir -p "$out/include" "$w"
  "$clang" "${flags[@]}" -c "$rt/crt0.S" -o "$out/crt0.o"
  "$clang" "${flags[@]}" -I"$rt/include" -c "$rt/bw_console.c" -o "$w/bw_console.o"
  "$ar" rcsD "$out/libbwconsole.a" "$w/bw_console.o"
  cp "$rt/link.ld" "$out/link.ld"
  cp "$rt/include/bw_console.h" "$out/include/bw_console.h"
  local arith="$root/runtime/atmega328p-console/bw_avr_arith.S"
  [ -f "$rt/bw_avr_arith.S" ] && arith="$rt/bw_avr_arith.S"
  "$clang" "${flags[@]}" -c "$arith" -o "$w/a_bw_avr_arith.o"
  local objs=("$w/a_bw_avr_arith.o")
  mapfile -t generic < <(cmake_list GENERIC_SOURCES)
  for f in avr/divmodhi4.S avr/udivmodhi4.S avr/divmodqi4.S avr/udivmodqi4.S "${generic[@]}"; do
    case "$f" in divmodsi4.c|udivmodsi4.c) continue ;; esac
    local o="$w/b_$(echo "$f" | tr '/.' '__').o"
    "$clang" "${flags[@]}" -I"$src" -c "$src/$f" -o "$o"
    objs+=("$o")
  done
  "$ar" rcsD "$out/libclang_rt.builtins.a" "${objs[@]}"
  echo "built $name (${#objs[@]} builtins)"
}

build_arm() {
  local name="$1" triple="$2" cpu="$3" thumb1="$4" out="$out_root/$1" rt="$root/runtime/$1"
  local flags=(--target="$triple" -mcpu="$cpu" -mfloat-abi=soft -Os -ffreestanding -fno-builtin
               -ffunction-sections -fdata-sections -ffile-prefix-map="$src"=/compiler-rt -ffile-prefix-map="$rt"=/runtime)
  local w="$work/$name"
  rm -rf "$out" "$w"; mkdir -p "$out/include" "$w"
  "$clang" "${flags[@]}" -c "$rt/crt0.S" -o "$out/crt0.o"
  "$clang" "${flags[@]}" -I"$rt/include" -c "$rt/bw_console.c" -o "$w/bw_console.o"
  "$ar" rcsD "$out/libbwconsole.a" "$w/bw_console.o"
  cp "$rt/link.ld" "$out/link.ld"
  cp "$rt/include/bw_console.h" "$out/include/bw_console.h"
  local sources=()
  if [ "$thumb1" = "1" ]; then
    mapfile -t sources < <(cmake_list GENERIC_SOURCES; cmake_list arm_EABI_RT_SOURCES; cmake_list arm_EABI_CLIB_SOURCES)
  else
    mapfile -t sources < <(cmake_list arm_or_thumb2_base_SOURCES; cmake_list arm_EABI_RT_SOURCES; cmake_list arm_EABI_CLIB_SOURCES)
  fi
  declare -A arch=()
  for f in "${sources[@]}"; do [[ "$f" == arm/* ]] && arch["$(basename "${f%.*}")"]=1; done
  local objs=()
  for f in "${sources[@]}"; do
    [[ "$f" != */* && -n "${arch[${f%.*}]:-}" ]] && continue
    local o="$w/b_$(echo "$f" | tr '/.' '__').o"
    "$clang" "${flags[@]}" -I"$src" -c "$src/$f" -o "$o"
    objs+=("$o")
  done
  "$ar" rcsD "$out/libclang_rt.builtins.a" "${objs[@]}"
  echo "built $name (${#objs[@]} builtins)"
}

build_rv32() {
  local name="$1" march="$2" out="$out_root/$1" rt="$root/runtime/$1"
  local flags=(--target=riscv32-unknown-elf -march="$march" -mabi=ilp32 -Os -ffreestanding -fno-builtin
               -fno-pic -fno-common -ffunction-sections -fdata-sections
               -ffile-prefix-map="$src"=/compiler-rt -ffile-prefix-map="$rt"=/runtime)
  local w="$work/$name"
  rm -rf "$out" "$w"; mkdir -p "$out/include" "$w"
  "$clang" "${flags[@]}" -c "$rt/crt0.S" -o "$out/crt0.o"
  "$clang" "${flags[@]}" -I"$rt/include" -c "$rt/bw_console.c" -o "$w/bw_console.o"
  "$ar" rcsD "$out/libbwconsole.a" "$w/bw_console.o"
  cp "$rt/link.ld" "$out/link.ld"
  cp "$rt/include/bw_console.h" "$out/include/bw_console.h"
  mapfile -t generic < <(cmake_list GENERIC_SOURCES)
  local objs=()
  for f in "${generic[@]}"; do
    local o="$w/b_$(echo "$f" | tr '/.' '__').o"
    "$clang" "${flags[@]}" -I"$src" -c "$src/$f" -o "$o"
    objs+=("$o")
  done
  "$ar" rcsD "$out/libclang_rt.builtins.a" "${objs[@]}"
  echo "built $name (${#objs[@]} builtins)"
}

for t in "${targets[@]}"; do
  case "$t" in
    atmega2560-console) build_avr "$t" atmega2560 ;;
    attiny85-console)   build_avr "$t" attiny85 ;;
    rp2040-console)     build_arm "$t" thumbv6m-none-eabi cortex-m0plus 1 ;;
    nrf51822-console)   build_arm "$t" thumbv6m-none-eabi cortex-m0 1 ;;
    nrf52833-console)   build_arm "$t" thumbv7em-none-eabi cortex-m4 0 ;;
    samd51-console)     build_arm "$t" thumbv7em-none-eabi cortex-m4 0 ;;
    stm32f413-console)  build_arm "$t" thumbv7em-none-eabi cortex-m4 0 ;;
    esp32c3-console)    build_rv32 "$t" rv32imc ;;
    *) echo "unknown Tier 1 target: $t" >&2; exit 2 ;;
  esac
done
