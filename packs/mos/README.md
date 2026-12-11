# LLVM-09 · Eater W65C02 native reference

This is the Linux x86-64 reference for a future optional MOS pack. The
current CrispLLVM browser pack and its manifest remain independent.

## Run the gate

From the repository root with Node 22.12, Git, tar and xz installed, run

```sh
npm ci --ignore-scripts --no-audit --no-fund
node --test packs/mos/eater.test.mjs
node packs/mos/qualify.mjs
```

The [workflow](../../.github/workflows/mos.yml) runs both tests. The first
exercises the simulator with hand-assembled controls. The second downloads
the checksum-pinned Linux oracle and the SDK source into a temporary directory,
compiles the selected runtime and a two-unit fixture and writes
`.cache/mos-reference.json` on success. It does not publish a pack or ROM.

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

## Remaining work

Build native and Emscripten Clang/LLD from the locked compiler source,
compare the browser and native results and qualify the separate offline
pack. Verify the browser linker against the native SDK bitcode. Production
inventory, browser measurements and the Brickwright route are still open.
