# LLVM-09 · Eater W65C02 native reference and experimental browser pack

The Linux x86-64 reference and the optional MOS browser experiment share
a fixture and machine contract. The released five-target CrispLLVM pack,
its manifest and its Worker target registry remain independent.

## Run the gate

From the repository root with Node 22.12, Git, tar and xz installed, run

```sh
npm ci --ignore-scripts --no-audit --no-fund
node --test packs/mos/*.test.mjs
node packs/mos/qualify.mjs
```

The [workflow](../../.github/workflows/mos.yml) runs both tests. The first
checks the simulator and the two-unit compiler driver. The second downloads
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

## LLVM-09b experimental browser check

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

[check-browser.mjs](check-browser.mjs) builds a test-only manifest and stages a matching browser client.
It combines the WASM tools and host license notices with the staged runtime.
The worker receives the fixture sources separately. No compiled fixture
object or reference ROM is served. After installing to IndexedDB with a
pinned manifest digest, the test disables package serving and takes Chromium
offline. A test service worker caches only the HTML shell and client modules.
The page reloads offline and starts a fresh module Worker, which runs two
independent compilations and a direct link for each edit and mode. Node
then boots each returned 32 KiB image in the same simulator and compares
every machine observation and ROM SHA-256 against the native gate.
After those comparisons, the test also requires a diagnostic, a successful
third edit with output 54, cancellation, overlap and size refusals, and
removal followed by a fresh offline Worker refusing to compile. Only then does it promote
`.cache/mos-candidate/` and write `.cache/mos-browser.json`.

## Using the development artifact

The browser job uploads `mos-eater-development` after verification. Check
`sha256sum -c SHA256SUMS` in the extracted directory. Its checksums cover
the client, the package, input identities and license notices.
`inventory.json` identifies the runtime components and build modes.
Each comparison report records the hashes of `inventory.json` and
`SHA256SUMS` separately. Firefox and WebKit require the same staged bytes
as the Chromium run. The workflow uploads the candidate after all three pass.
The generated `profile.mjs` binds the client to that exact manifest.

Serve the extracted directory from localhost or HTTPS. The following example
expects an ES module at its root and three C source strings supplied by the
editor. The app must keep the `client/` tree available when starting a Worker.
`pack/` is the separately installable compiler. Pass a directory URL with
a trailing slash and allow CORS if serving it on another origin.

```js
import { installEater, createEaterCompiler } from './client/packs/mos/client.mjs';

// Run once online. The compiler handle below also works after a reload.
await installEater(new URL('./pack/', import.meta.url));

const compiler = await createEaterCompiler({ timeoutMs: 60000 });
try {
  const { rom, stats } = await compiler.compile({
    'main.c': mainSource, 'calc.c': calcSource, 'calc.h': headerSource,
  }, { opt: '-Os', lto: true });
  console.log(rom.byteLength, stats); // 32768
} finally {
  compiler.dispose();
}
```

Use one request at a time. Options are `-O0`, `-Os` (default) and `-Os` with
full LTO. The source limit is 64 KiB per file. A compilation error rejects
the promise and the next edit can reuse the Worker. Call `dispose()` to stop
the running request, then create a new handle. `removeEater()` removes this
client's installation. No reference ROM, fixture object or native host
executable is distributed in the candidate.

Only two fixed C file names and a project header are supported. Native Clang and LLD still come from the
verified oracle, and all target objects and archives are built from the
selected sources. Source-built native compilers, production inventory,
native Safari and mobile browser coverage and Brickwright admission remain open.
