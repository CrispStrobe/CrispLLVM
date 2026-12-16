# CrispLLVM Target & Profile Matrix

CrispLLVM organizes browser-hosted compilers by **compiler pack** so consumers only download the backends they need, while adding new boards/machines on existing backends with **zero new Wasm binaries**.

---

## 1. General Pack (`WebAssembly;RISCV;AVR;ARM` — LLVM 23.1.7)

Latest release: **[v0.6.2](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.2)** (~99.3 MiB unpacked).

### Shipped in v0.6.2 (5 targets)

| Target ID | Board / Host | CPU / ABI | Output | Qualification |
| --- | --- | --- | --- | --- |
| `wasm32-unknown-unknown` | Freestanding Wasm | `wasm32` | `.wasm` | Shipped (`v0.6.2`, 3 browsers) |
| `wasm32-wasi-console` | WASI Preview 1 (C + C++20 + opt-in `libc++`) | `wasm32-wasip1` | `.wasm` | Shipped (`v0.6.2`, 3 browsers + CrispLib/CrispBASIC/CrispLogo) |
| `riscv32-console` | Brickwright RV32 console | `rv32imac` / `ilp32` | ELF32 + DWARF 4 | Shipped (`v0.6.2`, `bw-board` `RiscV32Machine`) |
| `stm32f103-console` | STM32F103C8 (Blue Pill) | `cortex-m3` / `thumbv7m` | ELF32 + DWARF | Shipped (`v0.6.2`, LabWired) |
| `atmega328p-console` | Arduino Uno / Nano | `atmega328p` (`avr5`) | ELF + Intel HEX | Shipped (`v0.6.2`, `avr8js`) |

### Tier 1 MCUs (8 targets — zero new compiler binaries, wired in `llvm-core.mjs` + `assemble-package.mjs --include-tier1` for `v0.7.0`)

| Target ID | Board / Alias | CPU / ABI | Output | Verification |
| --- | --- | --- | --- | --- |
| `atmega2560-console` | Arduino Mega 2560 (`mega`) | `atmega2560` (`avr6`) | ELF + Intel HEX | Compiled & linked on `v0.6.2` Wasm + native CI |
| `attiny85-console` | ATtiny85 (`attiny85`) | `attiny85` (`avr25`, no-`MUL` shift-and-add arith) | ELF + Intel HEX | Compiled & linked on `v0.6.2` Wasm |
| `rp2040-console` | Raspberry Pi Pico (`pico`, `rp2040`) | `cortex-m0plus` (`thumbv6m`) | ELF32 + DWARF | Compiled & linked on `v0.6.2` Wasm |
| `nrf51822-console` | BBC micro:bit v1 (`microbit-v1`) | `cortex-m0` (`thumbv6m`) | ELF32 + DWARF | Compiled & linked on `v0.6.2` Wasm |
| `nrf52833-console` | BBC micro:bit v2 (`microbit-v2`, `microbit`) | `cortex-m4` (`thumbv7em`) | ELF32 + DWARF | Compiled & linked on `v0.6.2` Wasm |
| `samd51-console` | Adafruit PyBadge (`pybadge`) | `cortex-m4` (`thumbv7em`) | ELF32 + DWARF | Compiled & linked on `v0.6.2` Wasm |
| `stm32f413-console` | LEGO SPIKE Prime (`spike`) | `cortex-m4` (`thumbv7em`) | ELF32 + DWARF | Compiled & linked on `v0.6.2` Wasm |
| `esp32c3-console` | ESP32-C3 (`esp32c3`) | `rv32imc` / `ilp32` | ELF32 + DWARF 4 | Compiled on `v0.6.2` Wasm + **emulated on `bw-board` `RiscV32Machine`** (`a0=42`, UART0 `"OK\n"`) |

---

## 2. Optional `LLVM-MOS` Pack (6502 Family — reuses `mos-v0.1.1`)

Latest release: **[mos-v0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.1)** (~67.7 MiB unpacked).

| Profile | Machine | CPU | Output / Container | Verification |
| --- | --- | --- | --- | --- |
| `mos-eater-w65c02` | Ben Eater W65C02 | `mosw65c02` | 32 KiB ROM (`$8000`) | **Shipped** (`mos-v0.1.1`, 3 browsers + `bw-board`) |
| `nes-nrom` | NES / Ricoh 2A03 (`packs/mos/nes/`) | `mos6502` (nondecimal, `SED`/`STP` refused) | `.nes` (iNES) + ELF/DWARF v5 | **3-browser offline qualified** (`49720521042`); awaiting `bw-board` NES-02 |
| `nes-nrom-chrram`, `nes-mmc1`, `nes-mmc3` | Extended NES (`packs/mos/nes/extensions.mjs`) | `mos6502` | NES 2.0 + bank-qualified DWARF | P2 contract + unit tests (FDS refused) |
| `c64` | Commodore 64 (`Pascuals-BASIC`/KERNAL) | `mos6502` | `.prg` (`$0801` `SYS 2061` / `$C000`) | **Live `mos-v0.1.1` Wasm + `bw-board` `NMOS6502`** (`packs/mos/qualify-retro.mjs`) |
| `kim1`, `kim1-expanded` | MOS KIM-1 (1 KiB / 8 KiB RAM) | `mos6502` | Intel HEX + MOS papertape | **Live `mos-v0.1.1` Wasm + `bw-board` `NMOS6502`** (`packs/mos/qualify-retro.mjs`) |
| `electron`, `bbc-b`, `bbc-master` | Acorn Electron / BBC Micro | `mos6502` / `mosw65c02` | `.bin` + Acorn `.inf` | **Live `mos-v0.1.1` Wasm + `bw-board` `NMOS6502`/`M6502Machine`** (`packs/mos/qualify-retro.mjs`) |

---

## 3. Optional `LLVM-Z80` Pack (Z80 Family — reuses `z80-v0.1.1`)

Latest release: **[z80-v0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.1)** (~66.4 MiB unpacked).

| Profile | Machine | Load / Layout | Output / Container | Verification |
| --- | --- | --- | --- | --- |
| `bench` | Brickwright Z80 Bench | ROM `0x0000`, RAM `0x8000` | Raw ROM | **Shipped** (`z80-v0.1.1`, 3 browsers + `bw-board`) |
| `cpm` | CP/M 2.2 | TPA `0x0100`, BDOS `CALL 5` | `.COM` | **Shipped** (`z80-v0.1.1`, 3 browsers + `bw-board` CP/M) |
| `cpc6128` | Amstrad CPC 6128 (`open-cpc-firmware`) | RAM `0x4000`, HIMEM `&AB7F` | 128-byte AMSDOS `.BIN` | **Live `z80-v0.1.1` Wasm + `bw-board` `Z80`** (`packs/z80/qualify-retro.mjs`) |
| `cpc6128-rom` | Amstrad CPC 6128 upper ROM slot 0–7 | ROM `0xC000` (16 KiB) | CPC upper ROM + RSX header | **Live `z80-v0.1.1` Wasm + `bw-board` `Z80`** (`packs/z80/qualify-retro.mjs`) |
| `zx48-rom` | ZX Spectrum 48K standalone reset ROM | ROM `0x0000`, ULA `0x4000`, RAM `0x5B00` | 16 KiB ROM | **Live `z80-v0.1.1` Wasm + `bw-board` `Z80`** (`packs/z80/qualify-retro.mjs`) |
| `zx48-tap`, `zx128-tap` | ZX Spectrum 48K / 128K RAM | RAM `0x8000`, `RST 0x10` | `.tap` CODE container | **Live `z80-v0.1.1` Wasm + `bw-board` `Z80`** (`packs/z80/qualify-retro.mjs`) |

---

## 4. Optional `LLVM-Xtensa` Pack (reuses `xtensa-v0.1.1`)

Latest release: **[xtensa-v0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.1)** (~66.6 MiB unpacked).

| Profile | Board | CPU / ABI | Verification |
| --- | --- | --- | --- |
| `esp32` | Classic ESP32 | Xtensa LX6 (`windowed`) | **Shipped** (`xtensa-v0.1.1`, 3 browsers) |
| `esp32s2` | ESP32-S2 (`packs/xtensa/extensions.mjs`) | Xtensa LX7 (`windowed`) | **Live `xtensa-v0.1.1` Wasm** (`packs/xtensa/qualify-extensions.mjs`) |
| `esp32s3` | ESP32-S3 (`packs/xtensa/extensions.mjs`) | Xtensa LX7 (`windowed`) | **Live `xtensa-v0.1.1` Wasm** (`packs/xtensa/qualify-extensions.mjs`) |
| `esp8266` | ESP8266 (`packs/xtensa/extensions.mjs`) | Xtensa LX106 (`call0`) | **Live `xtensa-v0.1.1` Wasm** (`packs/xtensa/qualify-extensions.mjs`) |

*(RISC-V ESP32 models such as ESP32-C3 / C6 / H2 / P4 are explicitly refused by `LLVM-Xtensa` and use the general `RISCV` backend instead.)*

---

## 5. Experimental & Tier 3 Optional Packs (Upstream LLVM 23.1.7)

| Pack / Profile | Target / Machine | Status |
| --- | --- | --- |
| `packs/m68k/` (`AMIGA-06`) | Base MC68000 (`-mcpu=M68000`, big-endian static linker + DWARF v5) | Native CI **PASSED** (`49879463237`, 12/12 + Line-F); real **Musashi MC68000** execution verified locally; browser CI (`49888202649`) queued |
| `aarch64-console` (Tier 3) | Raspberry Pi 3 / 4 / 5 64-bit bare-metal (PL011 UART) | Runtime + builder + manual CI (`.github/workflows/tier3.yml`) ready |
| `i386-console` (Tier 3) | 32-bit protected mode x86 (COM1 `0x3F8`) | Runtime + builder + manual CI (`.github/workflows/tier3.yml`) ready |

---

## 6. Explicit Non-LLVM Boundaries (Served by ACK / Other Toolchains)

CrispLLVM explicitly refuses targets that upstream LLVM cannot legally or accurately target:
- **True 16-bit `8086` / `dos86`:** Use ACK `dos86` (LLVM's `X86` backend does not support 16-bit segmented real-mode C ABI).
- **8051 / MCS-51 (`stc89`, `stc12`):** Use ACK `mcs51` / `turbo51` (no upstream LLVM MCS-51 backend).
- **Game Boy (`sm83` / `lr35902`):** Explicitly refused by `LLVM-Z80` (not binary-compatible with Z80 — lacks `IX`/`IY`, shadow registers, and matching opcode table).
