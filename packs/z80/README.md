# LLVM-10 · Z80 bench ROMs and CP/M commands

The optional `crispllvm-z80` compiler has two freestanding C11 profiles.
The **bench** profile boots from address zero on the
[Brickwright Z80 bench](https://github.com/CrispStrobe/brickwright/tree/d4b6cfcf54cfd00075aa4ba5a24342150910ffb4/overlay/scratch-gui/examples/z80-pd-bench).
The **cpm** profile creates a COM file for the 64 KiB CP/M 2.2 machine.
Each profile has its own startup, linker script and memory map.

The Linux reference is [qualified](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48935592314).
The [0.1.0 release](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.0)
passed the [two-build and three-browser comparison](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48969927323).
Follow the [archive verification instructions](../../README.md#z80-bench-and-cpm-with-llvm-z80-010)
and use the client example below. A current development build carries
its own manifest pin. Brickwright editor adoption remains separate.
The general compiler and LLVM-MOS install independently.

## Try a development build

Use the release archive, or the `z80-development` artifact from a
successful **Z80 browser** run. Extract it into an empty directory,
then run `shasum -a 256 -c SHA256SUMS` there. For the release, compare
`pack/manifest.json` with the [published manifest pin](../../README.md#z80-bench-and-cpm-with-llvm-z80-010).
For a development artifact, compare it with `record.manifestSha256`
in the same run's `z80-browser-chromium.json` from
`z80-browser-comparison`. Serve the directory on localhost or HTTPS.
The modular client includes the package's manifest pin.

Run the following code in a page module at the root of that directory.
Installation requires network access to the package only once. On later
visits, serve the page and client modules from your app's offline cache.

```js
import { installZ80, inspectZ80, createZ80Compiler } from './client/packs/z80/client.mjs';

if (!(await inspectZ80()).complete) {
  await installZ80(new URL('./pack/', location.href));
}
const compiler = createZ80Compiler();
try {
  const rom = await compiler.compile({
    'main.c': 'volatile unsigned char switches; int main(void) { return switches * 7; }',
  }, { profile: 'bench', opt: '-Os' });
  const command = await compiler.compile({
    'hello.c': "void putch(unsigned char); int main(void) { putch('O'); putch('K'); return 0; }",
  }, { profile: 'cpm' });
  console.log(rom.bytes, rom.symbols._start, command.bytes, command.symbols._start);
} finally {
  compiler.dispose();
}
```

Load `rom.bytes` at address zero and reset the bench. A port 0 input of 6
should light the latch with 42. The startup writes the port value to the
program's `volatile unsigned char switches` and sends the low byte of
`main`'s result to the latch. Save `command.bytes` as `HELLO.COM` on a CP/M
disk and run `HELLO`. The startup supplies `putch` via BDOS function 2,
prints `OK` for this program and returns to the command processor through
page zero. The file starts at the first instruction loaded at `$0100`.

- Pass a map of relative file paths to source strings. Use 1–16 `.c` files,
  up to 64 files including `.h` headers, 192 characters per path, 64 KiB
  per file and 512 KiB total in UTF-8. Include headers relative to the
  including file. The compiler supplies no system headers or libc.
- Specify `profile` on every request. The available optimizations are `-O0`,
  `-Os` (default) and `-O2`. Warnings from `-Wall -Wextra` are errors.
  See the [driver](compiler.mjs) for the exact flags and object order.
- The result includes `profile`, a `Uint8Array` named `bytes`, exported
  addresses in `symbols` and per-tool timings and memory in `stats`.
  [ELF conversion](image.mjs) copies initialized sections at load addresses
  and omits BSS. A ROM contains only the loaded bytes.
- One handle accepts one job at a time. Correct a source or link error and
  retry on the same handle. Calling `dispose()` or exceeding `timeoutMs`
  (default 60,000) stops the Worker. Create a fresh handle to continue.
  Call `removeZ80()` from the client module to remove the IndexedDB install.

## Repeat the browser comparison

Build from the repository root in the [pinned Emscripten container](../../lock/inputs.json)
with `packs/z80/build-wasm.sh`. It fetches the fork at the locked commit,
verifies its tree and the runtime sources, builds matching TableGen tools
and cross-compiles only Clang and LLD for Z80. Keep `z80-wasm/` in place.
Run the Linux reference below to produce the five runtime files before
starting the browser checks.

```sh
npx playwright install --with-deps chromium firefox webkit
node packs/z80/check-browser.mjs chromium
node packs/z80/check-browser.mjs firefox
node packs/z80/check-browser.mjs webkit
```

CI compares two independent tool builds. Each browser installs the package
in IndexedDB. The test shuts down its server and reloads offline. It rejects
HTTP requests outside the cached page and client modules, including attempts
blocked by the browser. Each engine builds six ROMs and six COM files and repeats
one build per profile with the single-file adapter. The harness checks sizes,
digests and symbol addresses against the Linux results. Node runs the emitted
bytes on the same pinned simulators and compares the observed state and
cycle counts. The suite also checks diagnostics, memory overflow, a further
edit to 54, overlapping work, cancellation and removal. The three browser
reports must agree on the package checksums before CI uploads the artifact.
The [release preflight](../../docs/Z80-RELEASE.md) reconstructs the package
and checks the native and browser results together. Its three digests in
the Actions summary identify the candidate, its full contents and its evidence.
Publication requires a separate release request.

## Repeat the Linux reference

From the repository root on Linux x86-64 with Node 22.12+, GNU tar and xz:

```sh
npm ci --ignore-scripts --no-audit --no-fund
node --test packs/z80/*.test.mjs
node packs/z80/qualify.mjs
```

The [native workflow](../../.github/workflows/z80.yml) uploads the resulting
`.cache/z80-reference.json`. To repeat without network access after
installing dependencies, set `Z80_INPUTS` to a directory holding the Linux
archive and each file listed in `builtins.files` in the [lock](inputs.json).
Both modes check size and SHA-256 before extraction or assembly.

The harness runs the project driver with the Linux tools in fresh directories
and checks its output against the independent direct commands. All 12 images
must match `llvm-objcopy -O binary` byte for byte. Selected symbol addresses
must match `llvm-nm`. The report includes the SHA-256 of both startup objects,
both linker scripts and the rebuilt helper archive in `.cache/z80-runtime/`.
[Packaging](package.mjs) checks these digests again.

## Compiler and runtime

- [LLVM-Z80 23.1.6-r1](https://github.com/llvm-z80/llvm-z80/releases/tag/llvmz80-23.1.6-r1)
  is pinned by commit, source tree and Linux archive digest. The harness
  checks the compiler's version string against that commit and uses the
  release tools only for testing. See
  [LICENSE.TXT](https://github.com/llvm-z80/llvm-z80/blob/2d65f681ad653d9f8080cd155a8cabb94c03b254/LICENSE.TXT)
  and [NOTICE](https://github.com/llvm-z80/llvm-z80/blob/2d65f681ad653d9f8080cd155a8cabb94c03b254/NOTICE).
- `clang --target=z80 --print-supported-cpus` lists `gbz80`, `sm83`, `z80`
  and `z80-undoc`. Only the default Z80 ELF path is tested. The release
  removed `z180`, `hd64180`, `r800` and `ez80`. C++, SM83, CPC and
  Spectrum remain outside this profile.
- Clang compiles freestanding C11. The [three integer helpers](https://github.com/llvm-z80/llvm-z80/tree/2d65f681ad653d9f8080cd155a8cabb94c03b254/compiler-rt/lib/builtins/z80)
  use the upstream Apache-2.0 WITH LLVM-exception option. Each object rebuilt
  with `llvm-mc` must equal its counterpart in the release archive byte for
  byte. Only these rebuilt objects enter the new `llvm-ar` archive.
  No SDCC or Z88DK installation is needed.
- `ld.lld` uses [our bench memory map](fixture/bench.ld) and
  [startup](fixture/boot.s). The upstream flat-memory defaults would put
  mutable C data in read-only memory. `llvm-objcopy` produces the ROM.
  The simulator comes from the existing MIT [bw-board pin](../../lock/inputs.json).

## Bench checks

ROM occupies `$0000–$7fff`, RAM `$8000–$ffff`. The reset jump leads to a
stack setup, a copy of initialized data from ROM and a BSS clear. RAM starts
at `$a5`. Port 0 reads six from the input buffer and writes the result to
the LED latch. A header edit changes the multiplier from −7 to −8.
The quotient of −37 and 6 truncates toward zero. Both DE and the latch
must change from 42 to 48.

| Mode | Bytes per image | Cycles for 42 / 48 | Peak stack bytes |
| --- | ---: | ---: | ---: |
| `-O0` | 583 | 38,141 / 38,135 | 28 |
| `-Os` | 417 | 30,607 / 30,601 | 17 |
| `-O2` | 417 | 30,607 / 30,601 | 17 |

These are local Linux x86-64 measurements on the pinned inputs. Each boot
checks ten additional signed vectors. The simulator must enter the separate
C function and all three runtime helpers eleven times each, halt at the
startup symbol and restore SP to `$fffe`. A 256-byte canary guards the top
1 KiB reserved for stack. Oversized code and BSS must trigger distinct
linker refusals. The limits bound this fixture only.

## CP/M checks

The [CP/M linker script](fixture/cpm.ld) sets the entry point to `$0100`.
The startup reserves a stack below the command processor at `$e400`
and clears the BSS. The linker aligns the BSS to the next 128-byte record boundary
so file padding cannot hide a missing clear. The command receives its
divisor through the CP/M command tail and prints through BDOS function 2.

Each of six builds boots a fresh 64 KiB [bw-board CP/M system](https://github.com/CrispStrobe/bw-board/blob/d3143a8a27cbf2606a4c65054c5c3a529ac72321/src/cpm-system.js).
The command processor loads `PROBE.COM` from drive A on each invocation.
The harness compares the loaded bytes, BDOS characters, serial output and
DE result at the jump to page zero. All four commands must warm-boot through
the BIOS and return to the prompt on the same machine.

| Command | Factor 7 | Factor 8 | Check |
| --- | --- | --- | --- |
| `PROBE 6` | 42 | 48 | Header edit reaches the console |
| `PROBE 7` | 35 | 40 | Second command reads a changed divisor and clears old data |
| `PROBE 0` | ? | ? | Reject zero before calling the arithmetic function |
| `PROBE 1` | ! | ! | Reject results wider than this fixture's two digits |

Local output sizes were 566 bytes at `-O0` and 360 bytes at `-Os` and
`-O2`. The linker must also reject an oversized transient program.
The six simulator control tests across both machines include runaway code,
stack imbalance, modified guards and damaged CP/M vectors.

The test uses the existing pinned bw-board dependency's MIT BIOS and
Digital Research CCP/BDOS under the grant described in
[PROVENANCE](https://github.com/CrispStrobe/bw-board/blob/d3143a8a27cbf2606a4c65054c5c3a529ac72321/roms/cpm/PROVENANCE).
Both images have separate SHA-256 pins. They stay in the test environment.
The native workflow uploads only JSON. The browser package excludes both
machine images, the simulator and the Linux compiler.
