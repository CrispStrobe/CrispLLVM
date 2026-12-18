# LLVM-11 · Classic ESP32

[LLVM-Xtensa 0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.0)
is a separate offline compiler package for freestanding C11 on the original
ESP32 (Xtensa LX6). It returns an ELF image for the RAM-loaded LabWired
simulator. Start with [Using the published package](#using-the-published-package)
for installation and the project API. Hardware boot, ESP-IDF, Arduino,
ESP8266, ESP32-S3 and CrispWright editor adoption remain outside this release.

This directory also contains the Linux x86-64 reference that builds and runs
the same fixture. Editing one header changes UART0 output and the return
value from 42 to 48. The [native workflow](../../.github/workflows/xtensa.yml)
retains its JSON report; the [browser workflow](#browser-compiler-build-and-qualification)
compares the separate WebAssembly compiler against that reference.

## Repeat the checks

Use Node 22.12 or newer, npm, GNU tar and xz from the repository root.

```sh
npm ci --ignore-scripts --no-audit --no-fund
node scripts/inputs.mjs harness
node packs/xtensa/qualify.mjs
node --test packs/xtensa/*.test.mjs
```

The last command needs the first linked fixture left by qualification in
`.cache/xtensa-reference/program.elf`. The six runs and the refusal
diagnostics are in `.cache/xtensa-reference/report.json`.

For an offline repeat, retain the npm dependencies and the two verified
[LabWired files](../../lock/inputs.json) in `.cache/harness/labwired-wasm`
or set `LABWIRED_WASM` to their directory. Set `XTENSA_INPUTS` to the
directory containing the original [Linux archive](inputs.json). Run only
the last two commands. Both modes check the byte count and SHA-256 before
using the archive or loading the simulator.

## Inputs and ABI

[Espressif LLVM esp-22.1.4_20260825](https://github.com/espressif/llvm-project/releases/tag/esp-22.1.4_20260825)
has a [separate source pin](inputs.json) and
[license](https://github.com/espressif/llvm-project/blob/3f19539fb25df04eb74664ddf9dc81574953192c/LICENSE.TXT).
The native check runs the vendor's release binaries. The browser compiler
builds the pinned source and verifies its commit and tree before compilation.

| Input | Role |
| --- | --- |
| Espressif Linux Clang archive, 430,529,640 bytes | Only Clang, LLD, llvm-nm and llvm-readelf and their executable targets are extracted. All are test tools. |
| [Compiler flags](flags.mjs) | Clang `-cc1` and `-cc1as` with `xtensa-esp-elf`, `esp32` and static relocation for C. Direct invocation avoids driver discovery of a GNU toolchain. |
| [Startup](fixture/boot.s) and [linker script](fixture/esp32.ld) | Original assembly sets the stack, clears BSS, issues `call8 main` and loops at `bw_halt`. LLD takes only the startup and two C objects. |
| [Simulator](esp32.mjs) | The pinned bw-board classic ESP32 chip and LabWired engine load the ELF directly into RAM. The experiment uses one core and the simulated UART0 FIFO at `0x3ff40000`. |

The fixture requires little-endian 32-bit pointers and integers and the
windowed ABI. Before the callee's `entry`, the caller passes the argument
in `a10`. On return, the caller reads the result in `a10`. No vendor
headers, C library, compiler runtime, ROM image or SDK enters the link.

## What the reference checks

- IRAM starts at `0x40080000` and spans 128 KiB. DRAM starts at
  `0x3ffb0000` with 188 KiB for data and a 4 KiB stack ending at
  `0x3ffe0000`. The ELF entry is `0x4008000c`, after three startup words.
- The [ELF checker](elf.mjs) decodes the linked instruction fields and
  literal words against the relocation records retained by `--emit-relocs`.
  It checks the exact targets of the direct call, halt jump and backward
  literal loads. The native tools independently report the exported symbols
  and relocation counts. The checker is specific to this fixture.
- Each boot starts with a displaced stack pointer and dirty BSS. It must
  enter `main` with the stack set and BSS clear. Nine cross-file calls
  check eight signed products and the final multiplication by six. The
  harness reads RAM, the return register and the UART, checks the stack
  guard and allows time for the FIFO to drain after return.
- Negative controls include an undefined function, oversized code and
  data, and an attempt to include a system header. The tests also alter
  instructions, relocation records, startup and UART output.

Local results for each version of the header follow. The initialized
data changes while the instruction bytes stay identical within each pair.

| Mode | IRAM bytes | Initialized DRAM bytes | Relocations | Steps to halt | Peak stack bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| `-O0` | 288 | 36 | 21 | 326 | 96 |
| `-Os` | 212 | 36 | 19 | 197 | 64 |
| `-O2` | 328 | 4 | 33 | 170 | 64 |

These measurements apply to the simulator fixture. They do not establish
hardware boot, ESP-IDF, Arduino, ESP8266, ESP32-S3 or RISC-V support.

## Browser compiler build and qualification

The [ESP32 browser workflow](../../.github/workflows/xtensa-browser.yml)
builds Clang and LLD twice from the pinned Espressif source commit. Each
build verifies the Git tree and Ninja archive, generates its own native
TableGen tools and targets only Xtensa. The job compares the entire tool
directories, including notices, before starting browser checks.
[Stable qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49029999497) at
`6245a6076b4e19aa4e1231c4d106e4ee56185fb3` reproduced six native results in
each of Chromium 159.0.8154.6, Firefox 159.0 and WebKit 27.2, with zero
unexpected offline requests. The [publication workflow](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49075884248)
shipped those exact package bytes as 0.1.0; the
[live Pages check](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49076684312/job/150964085855) then repeated the
six-image installation and boot journey in Chromium.

To repeat one build, start at the repository root in the emsdk container
pinned in [the input lock](../../lock/inputs.json) with no `xtensa-wasm/`
directory. Run `packs/xtensa/build-wasm.sh`. To reuse an existing CI build,
unpack the `xtensa-wasm-tools-a` artifact under `xtensa-wasm/` instead.
On Linux, complete the native checks above in the checkout, then run

```sh
npx playwright install --with-deps chromium firefox webkit
for browser in chromium firefox webkit; do
  XTENSA_BROWSER="$browser" node packs/xtensa/check-browser.mjs || exit 1
done
```

A new IndexedDB installation contains the compiler, linker, startup source,
link script, adapter and notices. The test stops its server and disables
networking before reloading. Only the host document comes from the service
worker. The page verifies the saved adapter again and creates a fresh module
Worker from it. Each build assembles `boot.s`, compiles the C files and links
an Xtensa ELF. The checks include missing headers, undefined symbols, DRAM
overflow, an overlapping request, cancellation and removal.

The six returned ELFs run on the same LabWired simulator in Node as the
Linux programs. The comparison requires identical loaded IRAM and DRAM,
global symbols, relocation counts, execution steps, stack use, products
and UART output. The vendor tools record a tag and our source build records
a commit, so non-loaded ELF metadata may differ. Reports retain both file
hashes and require byte-identical ELFs across the three browsers.

### Using the published package

Use the [0.1.0 mirror](https://crispstrobe.github.io/CrispLLVM/packs/xtensa/0.1.0/manifest.json)
or serve an extracted [release archive](https://github.com/CrispStrobe/CrispLLVM/releases/download/xtensa-v0.1.0/crispllvm-xtensa-esp32-0.1.0.tar.gz)
over HTTPS or localhost. Verify the [archive checksum](../../docs/BUILD.md#published-archives)
before extracting it into an empty directory.
The 15 payload files total 69,820,875 bytes, excluding the manifest.

Set the package URL and reviewed manifest pin:

```js
const base = 'https://crispstrobe.github.io/CrispLLVM/packs/xtensa/0.1.0/';
const pin = 'fb1e4d6aef30ab5901f531fc08f7f1c281e7807d44b9acbe9ac7c7ec167196ec';
```

Use the [verified adapter bootstrap](../../docs/WORKER-API.md#consuming-a-pack-without-shipping-crispllvm-code)
to verify that manifest and import its own `crispllvm-adapter.js` as `api`.
For a self-hosted copy, change `base` to its directory URL with a trailing
slash and keep the pin. Install once, retain the record and create a compiler:

```js
const record = await api.installPackage(base, { manifestSha256: pin, storage: 'indexeddb' });
const compiler = api.createCompiler(record);
try {
  const { elf, stats } = await compiler.compile({
    'main.c': '#include "value.h"\nint main(void) { return VALUE; }',
    'value.h': '#define VALUE 42\n',
  }, { opt: '-Os' });
  console.log(elf.byteLength, stats);
} finally {
  compiler.dispose();
}
```

The input is a map of relative C source and header paths to text. The
[compiler](compiler.mjs) accepts 1–16 C units, up to 64 files, 64 KiB
per file and 512 KiB total. Choose `-O0`, `-Os` (default) or `-O2`.
Only one request runs at a time. Disposing stops an active request.
The ELF is for the RAM-loaded simulator profile described above.

### Check the 0.1.0 installation

With the repository's locked dependencies and Chromium installed, fetch the
pinned simulator and repeat the public deployment journey:

```sh
node scripts/inputs.mjs harness
node tests/consumers/verify-pages.mjs --family xtensa --version 0.1.0
```

To check an extracted archive, add `--pack /path/to/extracted/pack`.
Select another installed engine with `--browser firefox` or `--browser webkit`.
The [acceptance check](../../tests/consumers/README.md#classic-esp32-010-and-mirror)
compiles and boots six pinned ELF images after an offline page reload, and
requires recovery after a C error at each optimization level. The public
receipt identifies `source: "pages"`; a local archive check identifies
`source: "local-pack"`.

During release integration, a fresh run of the native qualifier with the
hash-verified vendor archive reproduced the hosted report byte for byte,
SHA-256 `06e4f42e33c6f6961cdf939ef4d994d2aef1b67b6b10ebf7b58bf84bcba1788b`.
All 42 ESP32 controls passed, including ELF mutations and simulator failures.
The [history](../../HISTORY.md#2026-12-13--classic-esp32-010-publication-and-live-installation)
records the independent artifact checks and publication evidence.
