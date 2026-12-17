#!/usr/bin/env bash
# AMIGA-06: Build the freestanding base-68000 startup object (crt0.o) and
# locked compiler-rt integer builtins from llvm-project 23.1.7.
#   packs/m68k/build-runtime.sh <clang> <builtinsSrcDir> <outDir>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
clang="$1"
builtins_src="$2"
out="$3"

mkdir -p "$out/builtins"
flags=(--target=m68k-unknown-elf -mcpu=M68000 -fno-pic -fno-pie -ffreestanding -fno-builtin -fno-common -Os
       -ffunction-sections -fdata-sections
       -ffile-prefix-map="$builtins_src"=/compiler-rt -ffile-prefix-map="$here"=/runtime)

"$clang" "${flags[@]}" -c "$here/fixture/crt0.S" -o "$out/crt0.o"
"$clang" "${flags[@]}" -c "$here/fixture/mulsi3.c" -o "$out/builtins/mulsi3.o"
"$clang" "${flags[@]}" -c "$here/fixture/divmodsi3.S" -o "$out/builtins/divmodsi3.o"

# Read the exact audited compiler-rt builtins list from packs/m68k/inputs.json.
while IFS= read -r src; do
  [ -n "$src" ] || continue
  base="${src%.c}"
  "$clang" "${flags[@]}" -I"$builtins_src" -c "$builtins_src/$src" -o "$out/builtins/${base}.o"
done < <(node -e "for (const f of JSON.parse(require('node:fs').readFileSync('$here/inputs.json', 'utf8')).builtins.files) console.log(f);")

echo "Built M68000 freestanding runtime in $out"
