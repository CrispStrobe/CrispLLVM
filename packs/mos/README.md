# LLVM-09 · Eater W65C02 freestanding C

## Planned additional NES profiles (not in MOS 0.1.0)

[NES-01/07 in PLAN](../../PLAN.md#nes-and-amiga-native-compilation--14-december-2026) and the [cross-project roadmap](https://github.com/CrispStrobe/brickwright/blob/main/docs/NES-AMIGA-ROADMAP.md) extend the existing released compiler and installer with a distinct Ricoh 2A03/NROM runtime, linker and iNES artifact, not this Eater memory map. Audit SDK inputs, native/browser bytes, opcode/decimal/stack/zero-page/ROM budgets, actual emulator execution and relocated debug metadata before adding a target or claiming support. Later mapper/PAL profiles require independent gates. This file's existing Eater contract and release evidence are unchanged.

The optional `crispllvm-mos-eater` browser pack compiles C to a 32 KiB ROM
for the Eater W65C02 machine. It shares a machine contract and comparison
fixture with the Linux x86-64 reference. The released five-target CrispLLVM pack,
its manifest and its Worker target registry remain independent.

## Run the gate

From the repository root with Node 22.12, Git, tar and xz installed, run

```sh
npm ci --ignore-scripts --no-audit --no-fund
node --test packs/mos/*.test.mjs
node packs/mos/qualify.mjs
```

The [workflow](../../.github/workflows/mos.yml) runs both tests. The first
checks the simulator, project driver and package inventory. The second downloads
the checksum-pinned Linux oracle and the SDK source into a temporary directory,
compiles the selected runtime and a two-unit fixture and writes
`.cache/mos-reference.json` on success. It also verifies that invoking
`ld.lld` directly with the flags in [compiler.mjs](compiler.mjs) produces
the same ROM as the Clang driver, including with full LTO. This is required
because a browser Worker cannot spawn a linker. It stages just the startup
objects, two archives, linker scripts and SDK notice in `.cache/mos-runtime`.

## Inputs and license inventory

The [MOS lock](inputs.json) lists each selected SDK input relative to
`mos-platform/`. Git commit and tree cover the complete SDK source. Only the
listed files enter the build directory. The reference uses the SDK's
[October compiler build](https://github.com/llvm-mos/llvm-mos/actions/runs/40238888764),
[SDK build](https://github.com/llvm-mos/llvm-mos-sdk/actions/runs/40253456799)
and [v23.4.0 Linux archive](https://github.com/llvm-mos/llvm-mos-sdk/releases/tag/v23.4.0).
The harness checks archive length, SHA-256 and the version string in Clang.

| Role | Input and notice | Scope |
| --- | --- | --- |
| Native oracle | [LLVM-MOS](https://github.com/llvm-mos/llvm-mos/blob/a40207a371b60ff787ece46817d9c0f62eada719/llvm/LICENSE.TXT), Apache-2.0 WITH LLVM-exception | Test tools and Clang resource headers |
| Target runtime | [SDK](https://github.com/llvm-mos/llvm-mos-sdk/blob/327de902ffc49f8455ca5447b7682bc77be5de05/LICENSE), Apache-2.0 WITH LLVM-exception for the selected sources | Common startup, memory and arithmetic routines, Eater startup, serial and timer assembly, linker scripts |
| Test hardware | [bw-board](../../lock/inputs.json), MIT | The existing pinned `EATER6502` machine |
| Fixture and harness | [CrispLLVM](../../LICENSE), Apache-2.0 | Two C files, project header, simulator halt and qualification tools |

No third-party ROM is required. The SDK's other platforms are excluded. The
Eater assembly retains Rhys Weatherley's notices in the SDK tree. The build
bypasses SDK CMake bootstrap. It disables default driver configs and
automatic runtime linkage, builds the selected objects and archive from
source and uses the upstream Eater linker script.

## Machine contract

- `--target=mos -mcpu=mosw65c02`, 16-bit int and pointer. This profile is the
  W65C02 variant on the 1 MHz Ben Eater preset. NMOS 6502 has a separate
  instruction set and is outside this reference.
- ROM covers `$8000–$ffff`. All three vectors must point into program ROM.
  RESET must match the ELF `_start` symbol. The SDK reserves `$e0–$ff` for
  imaginary registers, `$0100–$01ff` holds the hardware stack, and RAM from
  `$0200` up to the descending software stack at `$4000` holds static data.
- Boot with RAM filled with `$a5`. Verify initialized globals, zeroed BSS,
  signed division and multiplication through a separate non-inlined call.
  The header edit must change the serial result from `42\n` to `48\n` at
  both optimization levels. A third run uses full LTO at `-Os` and verifies
  the two C units and the C and C++ library sources produced bitcode.
  Startup stays native. Observe W65C51 output at `$5000` and the W65C22
  timer interrupt at `$6000`. The fixture terminates with W65C02 STP after
  main returns. A/X retain the low/high result bytes.
- Reject execution outside program ROM, runaway code, excessive output and a
  hardware stack pointer below 16. Require at least 1 KiB between the end of
  static data and the top of RAM and both stacks restored at halt. A 256-byte
  canary below the top 1 KiB must remain intact. The gate also links three
  deliberately oversized objects and requires separate zero-page, RAM and
  ROM overflow errors. These fixture checks do not guarantee a maximum stack
  requirement for arbitrary C programs.

## LLVM-09b browser compiler build

The [browser workflow](../../.github/workflows/mos-browser.yml) builds the
MOS backend separately. [build-inputs.mjs](build-inputs.mjs) reads the
compiler commit and tree from the MOS lock and the Ninja archive hash and
length from the main lock. The pinned Emscripten container builds the LLVM
24 fork’s own TableGen binaries before the WebAssembly Clang and LLD build.
ClangIR is disabled because its MLIR dependency is unnecessary here.

Two independent build slots use separate cache keys. The build pins the VCS
repository and revision in both version strings, checks for temporary paths
in the tools and compares every file in the two output trees before use.
To reproduce, run `packs/mos/build-wasm.sh` in two clean checkouts inside the
locked container and compare the resulting trees with `diff -qr`. Copy one
of the identical `mos-wasm/` directories
to the root of the Linux reference checkout, run the native gate above,
then run the following commands with the browser dependencies installed.

```sh
npx playwright install chromium firefox webkit
node packs/mos/check-browser.mjs chromium
node packs/mos/check-browser.mjs firefox
node packs/mos/check-browser.mjs webkit
```

## LLVM-09c package and browser checks

[package.mjs](package.mjs) stages the exact list of tools, SDK runtime
members, license notices and the self-contained adapter. Every member of
`pack/` has a byte count, SHA-256 digest, inventory class and license in
`pack/manifest.json`. The manifest identifies host code embedded in Clang
and LLD separately from code linked into a user's ROM. The MIT-licensed
simulator, native compiler, test objects and reference ROMs stay out of the
download. The SDK and the local `halt.S` object have separate runtime entries.
`inventory.json` ties the manifest to the inputs, build recipes and modular
client. The MOS version comes from [package.json](package.json).

[check-browser.mjs](check-browser.mjs) installs the pinned pack to IndexedDB,
disables package serving, takes the browser offline and reloads. A test service
worker caches only the HTML shell and client modules. A fresh Worker compiles
each edit and mode. Node boots each image and compares both its digest and
every machine observation with the native oracle.

The gate also requires a diagnostic, recovery to 54, Stop, overlap and size
refusals. It imports the verified single-file adapter from IndexedDB and
requires a single-file program (serial `A`, result 17) and a nested three-unit
LTO project with repeated basenames (serial `B`, result 23). It checks
invalid paths, an unresolved symbol, removal and the next offline start
after removal. Only then does the harness promote `.cache/mos-candidate/`.
The Chromium, Firefox and WebKit reports must identify the same inventory
and checksums. A passing development workflow by itself does not publish a
release.

## Using the package

Check `sha256sum -c SHA256SUMS` in the extracted directory. Use an
independently trusted release digest to authenticate the download.
Serve the directory on localhost or HTTPS. The two interfaces share the
same project format and compiler payload.

### Modular client

Keep the entire `client/` directory available in the app shell. Its
generated `profile.mjs` pins the pack. The first install fetches from a
directory URL ending in a slash. Cross-origin serving requires CORS.

```js
import { installEater, inspectEater, createEaterCompiler } from './client/packs/mos/client.mjs';

if (!(await inspectEater()).complete) {
  await installEater(new URL('./pack/', import.meta.url));
}
const compiler = await createEaterCompiler({ timeoutMs: 60000 });
try {
  const { rom, stats } = await compiler.compile({
    'src/app.c': '#include "inc/calc.h"\nint main(void) { return calc(7); }',
    'src/calc.c': 'int calc(int n) { return 6 * n; }',
    'inc/calc.h': 'int calc(int);',
  }, { opt: '-Os', lto: true });
  console.log(rom.byteLength, stats); // 32768
} finally {
  compiler.dispose();
}
```

`removeEater()` removes this client's installation. Compiling after an
offline reload requires only the app shell and the installed pack.

### Manifest-pinned single-file adapter

An app that downloads all compiler code on demand can use just `pack/`.
Pin `manifest.json` in the app. Check its byte length and SHA-256 before
parsing it, then check the `crispllvm-adapter.js` member against that
manifest before importing it from a Blob URL. Repeat those checks when
reading the installed adapter offline. This module embeds its own Worker.

```js
// adapter is the verified module. manifestSha256 is the app's trusted pin.
const where = { cacheName: 'my-app-mos-v1', manifestSha256, storage: 'indexeddb' };
const installed = await adapter.inspectPackage(where.cacheName);
if (!installed.complete || installed.record.manifestSha256 !== manifestSha256) {
  await adapter.installPackage(packUrl, where);
}
const compiler = adapter.createCompiler(where, { limits: { timeLimitMs: 60000 } });
try {
  const { rom } = await compiler.compile({ 'hello.c': 'int main(void) { return 42; }' });
  // Load rom at $8000 on EATER6502, then reset from the ROM vector.
} finally {
  compiler.dispose();
}
```

Use `adapter.removePackage(where.cacheName)` for removal. A fresh handle
rejects an installation with a different manifest pin. Use a separate
cache name for the general-purpose compiler.

### Project contract and limits

- Pass a plain object mapping relative paths to text. Supply 1–16 lowercase
  `.c` units and optional `.h` headers, up to 64 files. Each file is limited
  to 64 KiB of UTF-8 and the whole project to 512 KiB. NUL is rejected.
- Use slash-separated paths up to 192 ASCII characters. Each component
  starts with a letter, digit or underscore. The remaining characters
  may also include hyphens and, in filenames only, periods. The project
  root is on the include path. This freestanding profile provides no
  installed system headers or hosted C library.
- All C units are compiled. A root `main.c` links first when present.
  Other units link in ASCII path order. The project must define `main`
  somewhere. Choose `-O0`, `-Os` (default) or `-Os` with full LTO.
- Each handle accepts one compile at a time. Errors reject the promise
  with a diagnostic. Reuse the handle after a source or link error.
  Stop via `dispose()`, then create a new handle. A timeout also stops
  the Worker. A successful result contains a 32 KiB `Uint8Array` with
  three in-range ROM vectors and per-invocation timing and memory stats.
  Run user programs with independent simulator limits.

The native oracle is the verified upstream compiler binary. A source-built
native reference, physical Safari/mobile results and consumer qualification
are separate checks.
