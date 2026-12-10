#!/usr/bin/env bash
# compiler-rt builtins for one target from the pinned LLVM source, with the
# native reference Clang: every source in the named CMake list(s), expanded.
#   scripts/build-builtins.sh <clang> <llvm-ar> <compiler-rt/lib/builtins> <out.a> "<LIST ...>" -- <clang flags...>
# Example lists: "GENERIC_SOURCES GENERIC_TF_SOURCES" for wasm32.
set -euo pipefail
clang="$(realpath "$1")"; ar="$(realpath "$2")"; src="$(realpath "$3")"; out="$(realpath -m "$4")"; lists="$5"
shift 5; [ "${1:-}" = "--" ] && shift
flags=("$@" -ffile-prefix-map="$src"=/compiler-rt)
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mapfile -t sources < <(for l in $lists; do
  awk -v name="$l" '$0 == "set(" name {on=1; next} on && /^\)/ {exit} on {gsub(/^ +| +$/, ""); if ($0 != "") print}' "$src/CMakeLists.txt"
done)
[ "${#sources[@]}" -gt 50 ] || { echo "could not read $lists (${#sources[@]})" >&2; exit 1; }
objs=()
for f in "${sources[@]}"; do
  o="$work/b_$(echo "$f" | tr '/.' '__').o"
  "$clang" "${flags[@]}" -I"$src" -c "$src/$f" -o "$o"
  objs+=("$o")
done
mkdir -p "$(dirname "$out")"
"$ar" rcsD "$out" "${objs[@]}"
echo "built ${#objs[@]} builtins ($lists) into $out"
