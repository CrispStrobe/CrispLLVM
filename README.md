# CrispLLVM

**Compile C and C++ in the browser, even offline.** CrispLLVM packages real Clang and LLD compilers as WebAssembly. A web application can install a compiler once, compile and link multi-file projects locally in a background Worker, and run the resulting programs or load machine code into a simulator. No compiler server, native installation or account is required.

CrispLLVM is designed for browser IDEs, educational tools, retrocomputing and embedded-system simulators. [CrispWright](https://github.com/CrispStrobe/brickwright) is its first editor integration.

[Try it in an editor](#try-it-in-an-editor) · [Add it to a web app](#use-crispllvm-in-your-own-web-app) · [Download packages](#downloads-and-offline-installation) · [Build from source](docs/BUILD.md)

## Choose a compiler

The general compiler covers 13 targets in one installation (WebAssembly, WASI C/C++, AVR, ARM Cortex-M, and RISC-V). The other three compiler families are optional, independently installed packages; you do not need to download all of them.

| I want to compile for… | Target / output | Package |
| --- | --- | --- |
| WebAssembly without a system runtime | `wasm32-unknown-unknown` · Wasm module with explicit exports | [CrispLLVM v0.7.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.7.1) |
| C or C++ console programs | `wasm32-wasi-console` · WASI Preview 1 Wasm | General |
| RISC-V 32-bit (`riscv32-console`, ESP32-C3) | RV32 ELF + DWARF | General |
| ARM Cortex-M (STM32, Raspberry Pi Pico, micro:bit, PyBadge, SPIKE Prime) | ARM ELF + DWARF | General |
| AVR (Arduino Uno/Nano/Mega, ATtiny85) | AVR ELF and Intel HEX, integer C | General |
| 6502 / 65C02 (NES, Commodore 64, VIC-20, Acorn Electron / BBC Micro, Apple II, Atari 2600, KIM-1, Ben Eater 6502) | ROM, `.nes`, `.prg`, Intel HEX, `.inf` | [LLVM-MOS 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.1) |
| Z80 (CP/M 2.2, Amstrad CPC 6128, ZX Spectrum 48K/128K, MSX1, Sega SG-1000, Sega Master System, Z80 bench) | ROM, `.COM`, AMSDOS `.BIN`, `.tap` | [LLVM-Z80 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.1) |
| Espressif Xtensa (ESP32, ESP32-S2, ESP32-S3, ESP8266) | RAM-loaded ELF | [LLVM-Xtensa 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.1) |

See [docs/PROFILES.md](docs/PROFILES.md) for the full target table (including published vs. in-repository availability, Motorola 68000, Raspberry Pi 3/4/5 AArch64, and 32-bit x86).

### What the general compiler provides

- Real Clang diagnostics for multi-file C projects and project headers, compile/link, and structured build results.
- WASI console C with standard I/O, allocation, math, arguments, environment and clocks; C++20 with a lightweight default runtime or an opt-in libc++ profile for vectors, strings and algorithms.
- Buffered standard input, stdout/stderr capture, cancellation and time limits for WASI programs.
- Syntax checking, completion, signature help, hover and go-to-definition using the same installed compiler and target configuration.
- DWARF source debug information for STM32F103 and RV32 (at `-O0` for RV32).
- Verified, versioned offline packages, with IndexedDB as the default storage backend. Compilation and execution are separate operations.

## Try it in an editor

Start with [CrispWright's compiler walkthroughs](https://github.com/CrispStrobe/brickwright/blob/main/docs/COMPILER-WORKFLOWS.md#compile-c-in-the-browser-with-clang) for C, C++, WebAssembly and simulated boards.

CrispWright's production pin is currently general v0.4.0 (adapter 0.7.0) plus the separate Eater W65C02 compiler. The newer v0.6.2 supplier package (and optional `0.1.1` maintenance releases) are available for other integrations now. Navigation, buffered input and the Z80 and ESP32 packages require their own editor adoption and qualification; see the [shared roadmap](https://github.com/CrispStrobe/brickwright/blob/main/docs/LLVM-WASM-ROADMAP.md).

## Use CrispLLVM in your own web app

<a id="v060"></a>
<a id="v061"></a>
<a id="v062"></a>
<a id="v070"></a>

The current general release is **v0.7.1** (adapter 0.8.0), built from LLVM 23.1.7. Use its [versioned package](https://crispstrobe.github.io/CrispLLVM/packs/0.7.1/manifest.json), served with CORS, or self-host the extracted [release archive](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.7.1/crispllvm-wasm-minimal-0.7.1.tar.gz) (~100.5 MiB unpacked across 13 targets). Serve your application over HTTPS or localhost in a browser with WebAssembly, module Workers, Web Crypto and IndexedDB.

v0.7.1 ships all 13 general targets — WebAssembly, WASI C/C++, RV32, STM32F103, Arduino Uno, Arduino Mega 2560, ATtiny85, Raspberry Pi Pico (RP2040), BBC micro:bit v1/v2 (nRF51822 / nRF52833), Adafruit PyBadge (SAMD51 on `SERCOM1`), LEGO SPIKE Prime (STM32F413), and ESP32-C3 (RISC-V) — verified by real-emulator guest execution across all microcontrollers while keeping the same browser Wasm compiler binary and adapter interface 0.8.0. Optional compiler packages (`mos-v0.1.1`, `z80-v0.1.1`, `xtensa-v0.1.1`) remain independently versioned.

Every release contains a self-contained JavaScript module, `crispllvm-adapter.js`. It includes the Worker code; there is no npm runtime dependency or need to build LLVM yourself. Pin the manifest digest, verify the adapter before importing it, and let the adapter verify the rest of the package.

### First program

Save this as `main.mjs` and load it from a page with `<script type="module" src="./main.mjs"></script>`. It installs the pinned compiler, compiles a C function to WebAssembly, and prints `42` in the browser console. The first installation downloads the package.

```js
const base = 'https://crispstrobe.github.io/CrispLLVM/packs/0.7.1/';
const pin = 'b053515d8124500581e3f23cafc5c886e5eca5ce1179b108bf980e0ec3c84ea3';

async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function download(path) {
  const response = await fetch(new URL(path, base), { cache: 'no-store' });
  if (!response.ok) throw new Error(path + ': HTTP ' + response.status);
  return new Uint8Array(await response.arrayBuffer());
}

const manifestBytes = await download('manifest.json');
if (await sha256(manifestBytes) !== pin) throw new Error('Wrong manifest');
const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
const entry = manifest.files.find(f => f.path === 'crispllvm-adapter.js');
if (!entry) throw new Error('Adapter is missing');
const bytes = await download(entry.path);
if (bytes.length !== entry.bytes || await sha256(bytes) !== entry.sha256) {
  throw new Error('Wrong adapter');
}

const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
let llvm;
try {
  llvm = await import(url);
} finally {
  URL.revokeObjectURL(url);
}

const cacheName = llvm.cacheNameFor(pin);
if (!(await llvm.inspectPackage(cacheName)).complete) {
  await llvm.installPackage(base, {
    cacheName, manifestSha256: pin,
    onProgress: ({ done, total }) => console.log(done + '/' + total)
  });
}

const compiler = llvm.createCompiler({ cacheName, manifestSha256: pin });
try {
  const result = await compiler.compile({
    target: 'wasm32-unknown-unknown',
    opt: '-O2',
    units: ['main.c'],
    exports: ['answer'],
    files: { 'main.c': 'int answer(void) { return 6 * 7; }' }
  });
  if (!result.ok) throw new Error(result.log);
  console.log(await llvm.runExport(result.artifact, 'answer')); // 42
} finally {
  compiler.dispose();
}
```

`runExport` runs the exported function on the calling thread and has no built-in timeout. For editable programs that may loop indefinitely, run it inside a Worker that your application can terminate. The console example below uses `runWasiInWorker`, which provides Stop and a time limit.

For **offline reloads**, retain the verified adapter and manifest with your application's offline assets, then verify the saved bytes against the same pins before importing. The compiler can reuse its installed package; your application must also retain its page and scripts. The example above fetches the adapter and manifest on each page load. Keep enough browser storage for the pack and a staged update.

If your application sets a Content Security Policy, it must permit package downloads, module imports and Workers from Blob URLs, and WebAssembly compilation.

### Supplying input to a WASI program

Append this to the same module to compile an ordinary console program. It reuses the verified adapter and installed package from the first example, with a fresh compiler handle:

```js
if (manifest.targets['wasm32-wasi-console']?.stdin?.mode !== 'buffered' ||
    llvm.WASI_STDIN?.mode !== 'buffered') throw new Error('Input-capable pack required');

const consoleCompiler = llvm.createCompiler({ cacheName, manifestSha256: pin });
try {
  const result = await consoleCompiler.compile({
    target: 'wasm32-wasi-console', opt: '-O2',
    units: ['main.c'], exports: [],
    files: { 'main.c': `#include <stdio.h>
int main(void) {
  int a, b;
  if (scanf("%d %d", &a, &b) != 2) return 1;
  printf("%d\\n", a * b);
  return 0;
}` }
  });
  if (!result.ok) throw new Error(result.log);
  const run = llvm.runWasiInWorker(result.artifact, { stdin: '6 7\n', timeoutMs: 5000 });
  const { stdout, stderr, exitCode } = await run.result;
  if (exitCode !== 0) throw new Error(stderr || 'Program exited with code ' + exitCode);
  console.log(stdout); // 42
} finally {
  consoleCompiler.dispose();
}
```

Each run reads a fixed UTF-8 string or byte buffer (up to 1 MiB); it does not wait for live keystrokes. `run.stop()` stops execution, and `timeoutMs` bounds its running time. In an editor, keep a compiler handle for repeated builds and call `dispose()` when the editor closes.

For C++20 use `.cpp` or `.cc` units on the WASI target and select `cxxLibrary: 'libc++'` for the supported standard-library subset. See the [complete C++ example](docs/WORKER-API.md#c-standard-library-on-wasi).

### Source navigation

An IDE can use `compiler.capabilities()` to discover available targets and operations, then submit requests for `check`, `complete`, `hover` or `definition` instead of building. Results include structured diagnostics and a source-state digest so the editor can discard stale answers. See the [Worker API](docs/WORKER-API.md#request), [completion and signature help](docs/WORKER-API.md#completion-and-signature-help) and [navigation example](docs/WORKER-API.md#source-navigation).

## Optional compiler packages

### Eater W65C02 with LLVM-MOS 0.1.0

Freestanding C for the Eater simulator with 16-bit integers and pointers. Compiles multiple translation units and headers into a 32 KiB ROM. Supports `-O0`, `-Os` and full LTO with `-Os`.

[Usage and API](packs/mos/README.md#using-the-package) · [CrispWright walkthrough](https://github.com/CrispStrobe/brickwright/blob/main/docs/COMPILER-WORKFLOWS.md#run-c-on-the-eater-w65c02) · [Release](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.0)

### Z80 bench and CP/M with LLVM-Z80 0.1.0

Freestanding C11 for a Z80 bench ROM with port-0 I/O or a CP/M 2.2 command loaded at `$0100`. Returns image bytes and exported symbol addresses.

[Project API](packs/z80/README.md#try-a-development-build) · [Release and mirror guide](docs/Z80-RELEASE.md) · [Release](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.0)

### Classic ESP32 with LLVM-Xtensa 0.1.0

Freestanding C11 for the classic ESP32 LX6 simulator. Produces a RAM-loaded ELF and supports `-O0`, `-Os` and `-O2`. This is not an ESP-IDF or Arduino SDK, a physical-device flashing tool, or a compiler for ESP8266 or ESP32-S3.

[Installation and project API](packs/xtensa/README.md#using-the-published-package) · [Release and mirror guide](docs/XTENSA-RELEASE.md) · [Release](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.0)

## Downloads and offline installation

Use one of these immutable versioned manifests and its corresponding release. Each optional family supplies its own adapter and storage namespace; consult its project API rather than passing its target to the general compiler.

| Package | Installed payload | Manifest | Download |
| --- | ---: | --- | --- |
| General v0.7.1 (latest, 13 targets) | 100.5 MiB | [manifest](https://crispstrobe.github.io/CrispLLVM/packs/0.7.1/manifest.json) | [tar.gz](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.7.1/crispllvm-wasm-minimal-0.7.1.tar.gz) |
| General v0.6.2 | 99.3 MiB | [manifest](https://crispstrobe.github.io/CrispLLVM/packs/0.6.2/manifest.json) | [tar.gz](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.2/crispllvm-wasm-minimal-0.6.2.tar.gz) |
| General v0.6.1 | 99.3 MiB | [manifest](https://crispstrobe.github.io/CrispLLVM/packs/0.6.1/manifest.json) | [tar.gz](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.1/crispllvm-wasm-minimal-0.6.1.tar.gz) |
| MOS 0.1.1 (latest) | 67.7 MiB | [manifest](https://crispstrobe.github.io/CrispLLVM/packs/mos/0.1.1/manifest.json) | [tar.gz](https://github.com/CrispStrobe/CrispLLVM/releases/download/mos-v0.1.1/crispllvm-mos-eater-0.1.1.tar.gz) |
| MOS 0.1.0 | 67.7 MiB | [manifest](https://crispstrobe.github.io/CrispLLVM/packs/mos/0.1.0/manifest.json) | [tar.gz](https://github.com/CrispStrobe/CrispLLVM/releases/download/mos-v0.1.0/crispllvm-mos-eater-0.1.0.tar.gz) |
| Z80 0.1.1 (latest) | 66.4 MiB | [manifest](https://crispstrobe.github.io/CrispLLVM/packs/z80/0.1.1/manifest.json) | [tar.gz](https://github.com/CrispStrobe/CrispLLVM/releases/download/z80-v0.1.1/crispllvm-z80-0.1.1.tar.gz) |
| Z80 0.1.0 | 66.4 MiB | [manifest](https://crispstrobe.github.io/CrispLLVM/packs/z80/0.1.0/manifest.json) | [tar.gz](https://github.com/CrispStrobe/CrispLLVM/releases/download/z80-v0.1.0/crispllvm-z80-0.1.0.tar.gz) |
| Xtensa 0.1.1 (latest) | 66.6 MiB | [manifest](https://crispstrobe.github.io/CrispLLVM/packs/xtensa/0.1.1/manifest.json) | [tar.gz](https://github.com/CrispStrobe/CrispLLVM/releases/download/xtensa-v0.1.1/crispllvm-xtensa-esp32-0.1.1.tar.gz) |
| Xtensa 0.1.0 | 66.6 MiB | [manifest](https://crispstrobe.github.io/CrispLLVM/packs/xtensa/0.1.0/manifest.json) | [tar.gz](https://github.com/CrispStrobe/CrispLLVM/releases/download/xtensa-v0.1.0/crispllvm-xtensa-esp32-0.1.0.tar.gz) |
| AArch64 / i386 0.1.0 (latest) | 113.0 MiB | [manifest](https://crispstrobe.github.io/CrispLLVM/packs/aarch64-i386/0.1.0/manifest.json) | [tar.gz](https://github.com/CrispStrobe/CrispLLVM/releases/download/aarch64-i386-v0.1.0/crispllvm-aarch64-i386-0.1.0.tar.gz) |

These are unpacked payload sizes, not download sizes or peak RAM. Pin manifest SHA-256 values in your integration:

| Release | Manifest SHA-256 |
| --- | --- |
| General v0.7.1 | `24a986647aea1b23478042125acfe2c996b39ef12fb514dcf799f60f164a8f2c` |
| General v0.7.0 | `b053515d8124500581e3f23cafc5c886e5eca5ce1179b108bf980e0ec3c84ea3` |
| General v0.6.2 | `ee5f8b34210a2b51d2ac4a3812f34c4cdf40fba01f467a401912913add3886e6` |
| General v0.6.1 | `3165971c11cc11074bc7c68db43978ad981bf5d6e400a19de6e99c1dbb53da55` |
| MOS 0.1.1 | `c6f08f592ccad7195e88c31baf5f7583ca4c22f3887e7773520a6af02c927bae` |
| MOS 0.1.0 | `f8842385e87fbf3ed7e65cd7c33cf53e58a7a6b2cc2ce824bb704c912679d93c` |
| Z80 0.1.1 | `bba616b256ed51331108f0fc88f2e4aec15fb88acaf02c8f66d62e67ddfa03c4` |
| Z80 0.1.0 | `02857d28a596c517e6e66002db1cb8cf6504e15ec009b39ae2db1effb3c53408` |
| Xtensa 0.1.1 | `b9a71ed635438d2fb0966c0f3462d26844090e30a62ddd19d2f3ae90720eec35` |
| Xtensa 0.1.0 | `fb1e4d6aef30ab5901f531fc08f7f1c281e7807d44b9acbe9ac7c7ec167196ec` |
| AArch64 / i386 0.1.0 | `c7fca8f37bf045c3fdb3cab3abd4f8217733d9c32dbfbf1fbfc569379aa6718c` |

Version indexes: [General](https://crispstrobe.github.io/CrispLLVM/packs/index.json) · [MOS](https://crispstrobe.github.io/CrispLLVM/packs/mos/index.json) · [Z80](https://crispstrobe.github.io/CrispLLVM/packs/z80/index.json) · [Xtensa](https://crispstrobe.github.io/CrispLLVM/packs/xtensa/index.json) · [AArch64/i386](https://crispstrobe.github.io/CrispLLVM/packs/aarch64-i386/index.json).

### Check a download

Download an archive and verify it against the release checksum before extracting it. For the latest general release (`v0.7.1`), on macOS or Linux:

```sh
echo 'afb37873f790f9861b92d32f59bb3400db78b9b5b3e6c9cff4419cba1c23291d  crispllvm-wasm-minimal-0.7.1.tar.gz' | shasum -a 256 -c -
mkdir -p pkg
tar -xzf crispllvm-wasm-minimal-0.7.1.tar.gz -C pkg
echo '24a986647aea1b23478042125acfe2c996b39ef12fb514dcf799f60f164a8f2c  pkg/manifest.json' | shasum -a 256 -c -
```

See [archive checksums for all compiler families](docs/BUILD.md#published-archives). Serve the extracted directory over HTTPS or localhost; the adapter verifies every member when installing and loading the compiler. Use `inspectPackage` to check stored files and `removePackage` to reclaim storage. See [installation options](docs/WORKER-API.md#installation).

## Compatibility and limits

- **Browser support:** desktop Chromium, Firefox and Playwright WebKit have passed offline and native-reference qualification. Playwright WebKit is not a native Safari test; named macOS Safari, iOS and Android receipts are still needed. Browser storage eviction can require reinstalling a pack.
- **Language and runtime:** the general board profiles are freestanding C, not full board SDKs. WASI C++20 lacks exceptions, RTTI, threads, filesystem, localization and iostream support; the libc++ subset is opt-in. The WASI console has no filesystem or interactive terminal input.
- **Execution:** the freestanding Wasm runner requires explicit exports and no imports. WASI programs use a separate restricted host. Board images need an appropriate simulator or separately qualified hardware integration. A successful compile alone does not establish hardware or SDK compatibility.
- **Language services:** navigation is bounded to the supplied project files and supported symbol kinds; it is not a persistent clangd workspace index.
- **Offline:** the compiler can compile without contacting a server after installation; the application must also retain its own assets. Build and runtime Workers have resource limits.

## Evidence, development and contributing

Release packages are built from locked source inputs, compared across independent builds, checked against native compilers and exercised in browser Workers. The general [v0.6.2 tag qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49808238748) (8/8 jobs) and [v0.6.1 public offline installation](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49124531260/job/151113624560) passed. Each optional package (`mos-v0.1.1`, `z80-v0.1.1`, `xtensa-v0.1.1`) has its own release evidence.

[CrispLib](tests/consumers/README.md#strict-c89-and-shared-vectors), [CrispBASIC and CrispLogo](tests/consumers/README.md) also provide real programs for compiler testing. Their release reports identify the supported cases and remaining gaps.

To contribute, start with the source-only checks in the build guide. Compiler and runtime changes also need the relevant native and browser comparisons.

- [Build from source, test and verify releases](docs/BUILD.md)
- [Complete target and profile matrix](docs/PROFILES.md)
- [Worker API reference](docs/WORKER-API.md)
- [Reproduce consumer checks](tests/consumers/README.md)
- [Run on a real browser/device and validate receipts](reports/README.md#llvm-03-device-runs)
- [Supplier roadmap](PLAN.md) and [development history](HISTORY.md)

## License

CrispLLVM's own code is [Apache-2.0](LICENSE); see [NOTICE](NOTICE). Compiled packages include LLVM (Apache-2.0 WITH LLVM-exception), Emscripten and the relevant runtime components with their own notices. The package inventories identify their individual licenses.
