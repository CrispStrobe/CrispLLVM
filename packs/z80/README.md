# LLVM-10 · Native Z80 reference

The harness builds two freestanding C programs with distinct startup files.
One boots from ROM on the
[Brickwright Z80 bench](https://github.com/CrispStrobe/brickwright/tree/d4b6cfcf54cfd00075aa4ba5a24342150910ffb4/overlay/scratch-gui/examples/z80-pd-bench).
The other runs as a CP/M 2.2 command loaded from disk.
This is a Linux x86-64 reference for a separate browser compiler. The
published CrispLLVM package remains unchanged.

## Run

From the repository root on Linux x86-64 with Node 22.12+, GNU tar and xz:

```sh
npm ci --ignore-scripts --no-audit --no-fund
node --test packs/z80/*.test.mjs
node packs/z80/qualify.mjs
```

The [workflow](../../.github/workflows/z80.yml) uploads the resulting
`.cache/z80-reference.json`. To repeat without network access after
installing dependencies, set `Z80_INPUTS` to a directory holding the Linux
archive and each file listed in `builtins.files` in the [lock](inputs.json).
Both modes check size and SHA-256 before extraction or assembly.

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
CI uploads only JSON. Browser builds and editor integration remain open.
