# Preparing an optional M68k (AMIGA-06 base-68000) compiler release

[The M68k native pilot](../.github/workflows/m68k.yml) builds the experimental
LLVM 23.1.7 `M68k` Clang target (`-DLLVM_EXPERIMENTAL_TARGETS_TO_BUILD=M68k`),
compiles `crt0.o` and the 27 locked `compiler-rt` integer builtins, links them
with the freestanding big-endian `EM_68K` static linker
([packs/m68k/linker.mjs](../packs/m68k/linker.mjs)), validates base-MC68000
instructions, verifies 12/12 cases (`-O0`/`-Os`/`-O2` × `0x1000`/`0x20000` ×
42→48), DWARF v5 `.debug_line` relocation, and deliberate C++/FPU/HUNK/budget
refusals. [The M68k browser pilot](../.github/workflows/m68k-browser.yml)
compares two independent Wasm Clang builds (`a` and `b`) and runs Chromium,
Firefox, and WebKit offline from IndexedDB.

See [docs/M68K-AUDIT.md](M68K-AUDIT.md) for the LLVM 23.1.7 audit. Native CI
([run 49879463237](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49879463237))
and two-slot Wasm / three-browser offline CI
([run 49888202649](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49888202649):
Chromium 159, Firefox 159, WebKit 27.2, 12/12 byte-identical offline images with
zero unexpected network requests) both passed, and real Musashi MC68000 execution
is supported via `--musashi <bin>` in [packs/m68k/qualify.mjs](../packs/m68k/qualify.mjs).

## Inspect a development candidate

Run from the repository root at the same commit as the **M68k browser pilot** run:

```sh
repo=CrispStrobe/CrispLLVM
gh run download "$RUN" --repo "$repo" -n m68k-development -D candidate
gh run download "$RUN" --repo "$repo" -n m68k-browser-comparison -D evidence
node scripts/m68k-release.mjs verify candidate \
  evidence/m68k-reference.json \
  evidence/m68k-browser.json \
  evidence/m68k-browser-firefox.json \
  evidence/m68k-browser-webkit.json
```

This read-only check reconstructs the allowlisted package from the checkout and
downloaded binaries, verifies every member SHA-256 and `SHA256SUMS`, and checks
that Chromium, Firefox, and WebKit all reported 12/12 byte-identical offline
images and ELFs with zero unexpected network requests.

## Stable publication gates (RETRO-00, AMIGA-01/02/03/05)

`scripts/m68k-release.mjs prepare` enforces `requireGuestExecution: true`:
it refuses to stage a stable `m68k-v<version>` distribution while
`musashiExecutionPending` or `vAmigaExecutionPending` is `true` on the native
or browser reports.

Before promoting a stable `m68k-v0.1.0` release:

1. Freeze the bare-68000 memory/vector/termination contract with RETRO-00 and ACK AMIGA-02.
2. Execute the relocated 42→48 and 32/64-bit arithmetic/overflow fixtures on the ACK Musashi CPU oracle and vAmiga full-system machine (AMIGA-01/05) and retain the guest receipts.
3. Keep AmigaOS HUNK conversion gated on ACK AMIGA-03 shared format fixtures and an explicit OS ABI (never relabel Linux ELF or claim full AmigaOS).
4. Bump `version` in [packs/m68k/package.json](../packs/m68k/package.json) from `0.1.0-dev` to `0.1.0`, run a fresh **M68k browser pilot**, and stage archives via [.github/workflows/m68k-release.yml](../.github/workflows/m68k-release.yml):

```sh
node scripts/m68k-release.mjs prepare candidate evidence release request.json
(cd release && sha256sum -c SHA256SUMS)
```

5. Run `node --test scripts/m68k-release.test.mjs` to exercise all packaging and gate controls.

## Check the public mirror

After `m68k-v<version>` is published and [pages.yml](../.github/workflows/pages.yml)
runs [scripts/build-pages.mjs](../scripts/build-pages.mjs), the browser payload
is mirrored under `packs/m68k/<version>/` with its own index at
`https://crispstrobe.github.io/CrispLLVM/packs/m68k/index.json`:

```sh
version=$(jq -er .version release/manifest.json)
curl -fsS "https://crispstrobe.github.io/CrispLLVM/packs/m68k/$version/manifest.json" -o mirror.json
cmp release/manifest.json mirror.json
```
