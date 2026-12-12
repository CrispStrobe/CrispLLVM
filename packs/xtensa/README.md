# LLVM-11 · Classic ESP32

This is a Linux x86-64 reference for the original ESP32 (Xtensa LX6). It
builds a freestanding C11 program and runs it on Brickwright's LabWired
simulator. Editing one header changes the UART0 output and the return value
from 42 to 48. The [workflow](../../.github/workflows/xtensa.yml) uploads
only the JSON results. See the [browser development build](#browser-development-build)
for the separate WebAssembly compiler.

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
This check runs the release binaries. A future source build must verify
the commit and tree against the pin.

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

## Browser development build

The [ESP32 browser workflow](../../.github/workflows/xtensa-browser.yml)
builds Clang and LLD twice from the pinned Espressif source commit. Each
build verifies the Git tree and Ninja archive, generates its own native
TableGen tools and targets only Xtensa. The job compares the entire tool
directories, including notices, before starting browser checks. The development
toolchains passed [hosted qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49008516394).
The current `0.1.0` candidate passed all six comparisons in each of three local
browsers using those verified tools. Fresh hosted stable qualification and a
separate publication request remain open. This target has no public release
or Brickwright binding.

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

### Try a qualified development artifact

Download `xtensa-development` and `xtensa-browser-comparison` from the same
successful run. Serve the development directory over HTTPS or localhost.
Take `pin` from `record.manifestSha256` in the reviewed browser reports.
Use the [verified adapter bootstrap](../../docs/WORKER-API.md#consuming-a-pack-without-shipping-crispllvm-code)
to import the package's own `crispllvm-adapter.js` as `api`. With `base` set
to the directory URL ending in a slash, install once and keep the record.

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

### Check the 0.1.0 candidate

The [candidate manifest pin](../../docs/XTENSA-RELEASE.md) differs from the
earlier `0.1.0-dev` artifact. Install the candidate using the same API above
and its own pin; changing the version in an old manifest does not qualify it.
With an extracted candidate directory, repeat the deployment journey:

```sh
node scripts/inputs.mjs harness
node tests/consumers/verify-pages.mjs --family xtensa --pack /path/to/candidate
```

The [acceptance check](../../tests/consumers/README.md#classic-esp32-candidate-and-mirror)
compiles and boots six pinned ELF images after an offline page reload. It
also verifies recovery after a C error. Once the separate release has been
published, omit `--pack` to install from the public mirror. A local receipt
identifies `source: "local-pack"`; it is not evidence of a published compiler.
