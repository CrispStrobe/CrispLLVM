# AMIGA-06 · M68k freestanding base-68000 pilot

This directory holds the **AMIGA-06** freestanding Motorola 68000 compiler
driver, big-endian `EM_68K` static ELF linker, base-68000 ISA entry validator,
audited `compiler-rt` integer builtins list, and original 42→48 fixture.

See [docs/M68K-AUDIT.md](../../docs/M68K-AUDIT.md) for the locked LLVM 23.1.7
(`6532c21545b74e8dbc62183785d397da73e2442e`) audit establishing that `M68k` is an
experimental LLVM target (`-DLLVM_EXPERIMENTAL_TARGETS_TO_BUILD=M68k`) and that
`lld/ELF/Arch/M68k.cpp` does not exist in LLVM 23.1.7.

## Target contract (proposed until RETRO-00 & ACK AMIGA-02 freeze)

- **Internal target key:** `m68k-bare-68000` (proposed roadmap profile: `amiga-ocs-bare`).
- **Compiler flags:** `--target=m68k-unknown-elf -mcpu=M68000 -fno-pic -fno-pie -ffreestanding -ffunction-sections -fdata-sections -I.`
- **ABI & ISA discipline:** Base MC68000 only, big-endian (`ELFDATA2MSB`),
  32-bit `int`/`long`/pointer, 16-bit natural alignment, no FPU (`68881`/`68882`),
  no 68020+ instructions (`MULS.L`, `DIVS.L`, `CAS`, `MOVEC`).
- **Static linker ([linker.mjs](linker.mjs)):** Links multi-unit `EM_68K`
  `ET_REL` objects at arbitrary even load addresses, resolves only the six
  non-PIC `RELA` relocations (`R_68K_{32,16,8}`, `R_68K_PC{32,16,8}`), rejects
  PIC/GOT/PLT/TLS relocations, odd addresses, duplicate/unresolved symbols, and
  chip-RAM budget overflows.
- **Builtins ([inputs.json](inputs.json), [build-runtime.sh](build-runtime.sh)):**
  Explicitly locks the 27 `compiler-rt/lib/builtins` integer helpers needed on
  base 68000 (32-bit/64-bit multiply/divide/modulo/shift, exact-width overflow
  `mulosi4`/`mulodi4`, bit-count and byte-swap helpers).

## Using the package

### Modular client

```js
import { installM68k, inspectM68k, createM68kCompiler } from './client/packs/m68k/client.mjs';

if (!(await inspectM68k()).complete) {
  await installM68k(new URL('./pack/', import.meta.url));
}
const compiler = await createM68kCompiler({ timeoutMs: 60000 });
try {
  const { image, elf, entry, layout, debugMap, stats } = await compiler.compile(
    { 'main.c': 'int main(void) { return 42; }' },
    { opt: '-Os', loadAddress: 0x00001000, maxBytes: 524288 },
  );
  console.log(image.byteLength, elf.byteLength, entry, layout, debugMap.capabilities, stats);
} finally {
  compiler.dispose();
}
```

### Manifest-pinned single-file adapter

```js
const where = { cacheName: 'my-app-m68k-v1', manifestSha256, storage: 'indexeddb' };
if (!(await adapter.inspectPackage(where.cacheName)).complete) {
  await adapter.installPackage(packUrl, where);
}
const compiler = adapter.createCompiler(where, { limits: { timeLimitMs: 60000 } });
try {
  const { image, elf, entry, debugMap } = await compiler.compile(
    { 'main.c': 'int main(void) { return 42; }' },
    { opt: '-O2', loadAddress: 0x00020000 },
  );
  // Load image at loadAddress (or elf via ELF loader) on Musashi/vAmiga.
} finally {
  compiler.dispose();
}
```

### Project contract and limits

- Plain object mapping relative ASCII paths (1–16 `.c`/`.s`/`.S` units, up to 64 `.c`/`.h`/`.s`/`.S`/`.inc` files, 64 KiB per file, 512 KiB total, no NUL). C++ (`.cpp`/`.cc`/`.cxx`) is explicitly refused.
- Freestanding base-68000 profile with no installed system headers or hosted C library (use built-in C types / `_Static_assert`).
- Options: `opt` (`-O0` | `-Os` | `-O2`), `loadAddress` (non-negative even address), `maxBytes` (default 512 KiB chip RAM), `entrySymbol` (default `_start`), `debug` (`false` | `true`), `format` (`elf32-be` only; `hunk` refused pending ACK AMIGA-03), `osAbi` (`bare` only; `amigaos` refused).
- Returns `{ image, elf, entry, layout, debugMap, isaCheck, stats }`. [debug.mjs](debug.mjs) exports digest-bound RETRO-02 query helpers (`m68kSourceLineToPc`, `m68kPcToSourceLine`, `m68kSymbolByName`, `m68kSymbolAtAddress`, `m68kSectionAtAddress`, `m68kRelocationsInRange`).
- Release verification CLI: `node scripts/m68k-release.mjs verify ...` (and `prepare` enforces Musashi/vAmiga guest execution).

## Run local unit tests

```sh
node --test packs/m68k/*.test.mjs scripts/m68k-release.test.mjs
```

## Remaining open gates

- Freeze bare-68000 memory/vector/termination contract with RETRO-00 and ACK AMIGA-02.
- Complete the optional experimental `M68k` Clang native + two-slot Wasm CI runs (`.github/workflows/m68k.yml`, `.github/workflows/m68k-browser.yml`).
- Execute relocated 42→48 and arithmetic/overflow fixtures on the ACK Musashi CPU
  oracle and vAmiga full-system machine (AMIGA-01/05) before promoting via `.github/workflows/m68k-release.yml`.
- Any AmigaOS HUNK conversion will use ACK AMIGA-03 shared format fixtures.
