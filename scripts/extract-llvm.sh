#!/usr/bin/env bash
# Extract the locked LLVM source subset into $2. Inputs must already be verified.
#   scripts/extract-llvm.sh <inputCache> <srcDir>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cache="$1"; dest="$2"
node "$here/inputs.mjs" verify "$cache" >/dev/null
read -r file topdir subdirs < <(node -e '
  const l = require(process.argv[1]).sources["llvm-project"];
  console.log(l.file, l.topdir, l.extract.join(","));' "$here/../lock/inputs.json")
rm -rf "$dest"; mkdir -p "$dest"
members=()
IFS=, read -ra parts <<<"$subdirs"
for p in "${parts[@]}"; do members+=("$topdir/$p"); done
tar -xJf "$cache/$file" -C "$dest" --strip-components=1 "${members[@]}"
echo "extracted ${parts[*]} into $dest"
