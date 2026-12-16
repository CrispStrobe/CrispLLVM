# Preparing an optional MOS NES (Ricoh 2A03 / NROM) compiler release

[The MOS NES native workflow](../.github/workflows/mos-nes.yml) verifies the
pinned LLVM-MOS compiler and SDK, compiles the Ricoh 2A03 / NROM runtime,
checks 12/12 cases (`-O0`, `-Os`, `-Os -flto` × 16/32 KiB PRG-ROM × 42→48),
direct `ld.lld` parity, 4/4 `zp`/`ram`/`prg_rom`/`chr_rom` overflow refusals,
documented nondecimal NMOS 6502 opcodes, and DWARF v5 `.debug_line` decoding.
[The MOS NES browser workflow](../.github/workflows/mos-nes-browser.yml) reuses
the two independent `mos-wasm` toolchains (`a` and `b`) and runs Chromium,
Firefox, and WebKit offline from IndexedDB.

The released MOS Eater pack (`mos-v0.1.0`, `mosw65c02`) is completely separate
and preserved unchanged.

## Inspect a development candidate

Run from the repository root at the same commit as the **MOS NES browser** run:

```sh
repo=CrispStrobe/CrispLLVM
gh run download "$RUN" --repo "$repo" -n mos-nes-development -D candidate
gh run download "$RUN" --repo "$repo" -n mos-nes-browser-comparison -D evidence
node scripts/mos-nes-release.mjs verify candidate \
  evidence/mos-nes-reference.json \
  evidence/mos-nes-browser.json \
  evidence/mos-nes-browser-firefox.json \
  evidence/mos-nes-browser-webkit.json
```

This read-only check reconstructs the allowlisted package from the checkout and
downloaded binaries, verifies every member SHA-256 and `SHA256SUMS`, confirms
no Eater/W65C02 artifacts leaked into the runtime, and checks that Chromium,
Firefox, and WebKit all reported 12/12 byte-identical offline builds with zero
unexpected network requests.

## Stable publication gate (`bw-board` NES-02)

`scripts/mos-nes-release.mjs prepare` enforces `requireGuestExecution: true`:
it refuses to stage a stable `mos-nes-v<version>` distribution while
`bwBoardNesExecutionPending` is `true` on the native or browser reports.

Once `bw-board` NES-02 supplies the independent Ricoh 2A03 + PPU + controller
machine and executes the 42→48 NMI/controller/tile fixture with retained guest
receipts:

1. Bump `version` in [packs/mos/nes/package.json](../packs/mos/nes/package.json) from `0.1.0-dev` to `0.1.0` and run a fresh **MOS NES browser** qualification.
2. Prepare reproducible release archives locally or via [.github/workflows/mos-nes-release.yml](../.github/workflows/mos-nes-release.yml):

```sh
node scripts/mos-nes-release.mjs prepare candidate evidence release request.json
(cd release && sha256sum -c SHA256SUMS)
```

3. Run `node --test scripts/mos-nes-release.test.mjs` to exercise all packaging and gate controls.

## Check the public mirror

After `mos-nes-v<version>` is published and [pages.yml](../.github/workflows/pages.yml)
runs [scripts/build-pages.mjs](../scripts/build-pages.mjs), the browser payload
is mirrored under `packs/mos-nes/<version>/` with its own index at
`https://crispstrobe.github.io/CrispLLVM/packs/mos-nes/index.json`:

```sh
version=$(jq -er .version release/manifest.json)
curl -fsS "https://crispstrobe.github.io/CrispLLVM/packs/mos-nes/$version/manifest.json" -o mirror.json
cmp release/manifest.json mirror.json
```
