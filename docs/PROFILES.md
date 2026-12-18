# Supported Targets and Profiles

CrispLLVM packages real Clang and LLD compilers as WebAssembly so web applications can compile C, C++, and assembly locally in the browser without a server.

Targets are grouped into **compiler packages** by CPU family so applications only download the backends they need. Multiple boards and retro machines that share a CPU architecture reuse the exact same compiler binary.

---

## 1. WebAssembly and Console Programs

Included in the **General compiler** ([v0.7.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.7.1), ~100.5 MiB unpacked).

| Target | Use case | Output | Availability |
| --- | --- | --- | --- |
| `wasm32-unknown-unknown` | Freestanding C compiled to WebAssembly with explicit exports and no runtime imports | `.wasm` | Published (`v0.7.1`) |
| `wasm32-wasi-console` | Hosted C and C++20 console programs (stdio, malloc, math, buffered stdin, optional `libc++` for `<vector>`, `<string>`, `<algorithm>`) | `.wasm` (WASI Preview 1) | Published (`v0.7.1`) |

---

## 2. Microcontrollers (AVR, ARM Cortex-M, RISC-V, Xtensa)

### AVR, ARM Cortex-M, and RISC-V (General compiler)

All of these share the general LLVM 23.1.7 compiler binary (`WebAssembly;RISCV;AVR;ARM`) — no extra compiler download is required.

| Target | Board / Device | CPU / Architecture | Output | Availability |
| --- | --- | --- | --- | --- |
| `atmega328p-console` | Arduino Uno, Arduino Nano | ATmega328P (`avr5`) | ELF + Intel HEX | Published (`v0.7.1`) |
| `stm32f103-console` | STM32F103C8 (Blue Pill) | ARM Cortex-M3 (`thumbv7m`) | ELF32 + DWARF | Published (`v0.7.1`) |
| `riscv32-console` | Generic 32-bit RISC-V console | RV32IMAC (`ilp32`) | ELF32 + DWARF 4 | Published (`v0.7.1`) |
| `atmega2560-console` | Arduino Mega 2560 | ATmega2560 (`avr6`) | ELF + Intel HEX | Published (`v0.7.1`) |
| `attiny85-console` | ATtiny85 | ATtiny85 (`avr25`, software multiply/divide) | ELF + Intel HEX | Published (`v0.7.1`) |
| `rp2040-console` | Raspberry Pi Pico | ARM Cortex-M0+ (`thumbv6m`) | ELF32 + DWARF | Published (`v0.7.1`) |
| `nrf51822-console` | BBC micro:bit v1 | ARM Cortex-M0 (`thumbv6m`) | ELF32 + DWARF | Published (`v0.7.1`) |
| `nrf52833-console` | BBC micro:bit v2 | ARM Cortex-M4 (`thumbv7em`) | ELF32 + DWARF | Published (`v0.7.1`) |
| `samd51-console` | Adafruit PyBadge | ARM Cortex-M4 (`thumbv7em`) | ELF32 + DWARF | Published (`v0.7.1`) |
| `stm32f413-console` | LEGO SPIKE Prime | ARM Cortex-M4 (`thumbv7em`) | ELF32 + DWARF | Published (`v0.7.1`) |
| `esp32c3-console` | ESP32-C3 | RISC-V RV32IMC (`ilp32`) | ELF32 + DWARF 4 | Published (`v0.7.1`) |

Convenience board aliases (`uno`, `nano`, `mega`, `attiny85`, `pico`, `rp2040`, `microbit`, `microbit-v1`, `microbit-v2`, `pybadge`, `spike`, `stm32f103`, `esp32c3`) resolve to these canonical target names via `resolveTarget()` in `packages/core/llvm-core.mjs`.

### Espressif Xtensa (`LLVM-Xtensa` optional package)

Uses the standalone **[LLVM-Xtensa 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.1)** compiler (~66.6 MiB unpacked).

| Profile | Board / Chip | CPU / Calling Convention | Output | Availability |
| --- | --- | --- | --- | --- |
| `esp32` | Classic ESP32 | Xtensa LX6 (`windowed`) | RAM-loaded ELF32 | Published (`xtensa-v0.1.1`) |
| `esp32s2` | ESP32-S2 | Xtensa LX7 (`windowed`) | RAM-loaded ELF32 | Profile in `packs/xtensa/extensions.mjs` |
| `esp32s3` | ESP32-S3 | Xtensa LX7 (`windowed`) | RAM-loaded ELF32 | Profile in `packs/xtensa/extensions.mjs` |
| `esp8266` | ESP8266 | Xtensa LX106 (`call0`) | RAM-loaded ELF32 | Profile in `packs/xtensa/extensions.mjs` |

*(Note: RISC-V-based ESP32 chips such as ESP32-C3, C6, H2, and P4 use the general RISC-V compiler rather than `LLVM-Xtensa`.)*

---

## 3. Retro Computers and Consoles

### 6502 Family (`LLVM-MOS` optional package)

All 6502 profiles reuse the standalone **[LLVM-MOS 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.1)** compiler (~67.7 MiB unpacked).

| Profile | Machine | CPU | Output / Container | Availability |
| --- | --- | --- | --- | --- |
| `mos-eater-w65c02` | Ben Eater 6502 breadboard computer | W65C02 | 32 KiB ROM (`$8000`) | Published (`mos-v0.1.1`) |
| `nes-nrom` | Nintendo Entertainment System (NROM) | Ricoh 2A03 (NMOS 6502, non-decimal) | `.nes` (iNES) + ELF/DWARF v5 | Browser-qualified in `packs/mos/nes/` |
| `nes-nrom-chrram`, `nes-mmc1`, `nes-mmc3` | NES extended mappers & PAL timing | Ricoh 2A03 | NES 2.0 + bank-qualified DWARF | In development (`packs/mos/nes/extensions.mjs`) |
| `c64` | Commodore 64 | MOS 6510 (NMOS 6502) | `.prg` (`$0801` BASIC `SYS` stub or `$C000` raw) | Profile in `packs/mos/extensions.mjs` |
| `vic20` | Commodore VIC-20 | NMOS 6502 | `.prg` (`$1001` BASIC `SYS` stub) | Profile in `packs/mos/extensions.mjs` |
| `kim1`, `kim1-expanded` | MOS KIM-1 (1 KiB / 8 KiB RAM) | NMOS 6502 | Intel HEX & MOS papertape | Profile in `packs/mos/extensions.mjs` |
| `electron`, `bbc-b`, `bbc-master` | Acorn Electron & BBC Micro | NMOS 6502 / W65C02 | Raw binary + Acorn `.inf` metadata | Profile in `packs/mos/extensions.mjs` |
| `atari2600` | Atari 2600 | MOS 6507 (NMOS 6502) | 4 KiB cartridge ROM (`$F000–$FFFF`) | Profile in `packs/mos/extensions.mjs` |
| `apple2` | Apple II | NMOS 6502 | Raw binary (`$0803`, Monitor `COUT`) | Profile in `packs/mos/extensions.mjs` |

### Z80 Family (`LLVM-Z80` optional package)

All Z80 profiles reuse the standalone **[LLVM-Z80 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.1)** compiler (~66.4 MiB unpacked).

| Profile | Machine / OS | Memory Layout | Output / Container | Availability |
| --- | --- | --- | --- | --- |
| `bench` | Freestanding Z80 bench | ROM `0x0000`, RAM `0x8000` | Raw ROM | Published (`z80-v0.1.1`) |
| `cpm` | CP/M 2.2 | TPA `0x0100`, BDOS `CALL 5` | `.COM` executable | Published (`z80-v0.1.1`) |
| `cpc6128` | Amstrad CPC 6128 (RAM program) | RAM `0x4000`, HIMEM `&AB7F` | 128-byte AMSDOS `.BIN` | Profile in `packs/z80/extensions.mjs` |
| `cpc6128-rom` | Amstrad CPC 6128 (upper ROM slot 0–7) | ROM `0xC000` (16 KiB) | CPC upper ROM with RSX header | Profile in `packs/z80/extensions.mjs` |
| `zx48-rom` | ZX Spectrum 48K (standalone reset ROM) | ROM `0x0000`, ULA `0x4000`, RAM `0x5B00` | 16 KiB ROM | Profile in `packs/z80/extensions.mjs` |
| `zx48-tap`, `zx128-tap` | ZX Spectrum 48K / 128K (RAM program) | RAM `0x8000`, ROM `RST 0x10` | `.tap` tape image | Profile in `packs/z80/extensions.mjs` |
| `msx1-rom` | MSX1 (32 KiB cartridge ROM) | ROM `0x4000`, RAM `0xC000` | MSX `AB` cartridge ROM | Profile in `packs/z80/extensions.mjs` |
| `sg1000-rom` | Sega SG-1000 | ROM `0x0000`, RAM `0xC000` (1 KiB) | 32 KiB cartridge ROM | Profile in `packs/z80/extensions.mjs` |
| `sms-rom` | Sega Master System | ROM `0x0000`, RAM `0xC000` (8 KiB) | 32 KiB ROM with `TMR SEGA` header & checksum | Profile in `packs/z80/extensions.mjs` |

### Motorola 68000 (Experimental)

| Profile | Target | Notes | Availability |
| --- | --- | --- | --- |
| `m68k-bare` (`packs/m68k/`) | Base Motorola MC68000 (big-endian) | Freestanding C11 + assembly, built-in static ELF32 linker, base-68000 instruction validator, and DWARF v5 line maps | Experimental (3-browser offline qualified; full-system emulator gate pending) |

---

## 4. 64-bit ARM and 32-bit x86 Bare-Metal (Optional)

| Target | System | Notes | Availability |
| --- | --- | --- | --- |
| `aarch64-console` | Raspberry Pi 3 / 4 / 5 (64-bit bare-metal) | Cortex-A53 (`aarch64-none-elf`), PL011 UART console, entry `0x80000` | Published ([`aarch64-i386-v0.1.0`](https://github.com/CrispStrobe/CrispLLVM/releases/tag/aarch64-i386-v0.1.0), [guide](../packs/aarch64-i386/README.md)) |
| `i386-console` | 32-bit protected-mode x86 | `i386-unknown-elf`, COM1 (`0x3F8`) serial console, entry `0x100000` | Published ([`aarch64-i386-v0.1.0`](https://github.com/CrispStrobe/CrispLLVM/releases/tag/aarch64-i386-v0.1.0), [guide](../packs/aarch64-i386/README.md)) |

---

## 5. Explicitly Unsupported Architectures

CrispLLVM refuses targets that LLVM cannot accurately compile rather than silently emitting broken machine code:

- **16-bit real-mode x86 (`8086` / DOS `.COM`):** LLVM's x86 backend does not support a 16-bit segmented real-mode C ABI. Use a dedicated 16-bit compiler such as ACK (`dos86`).
- **8051 / MCS-51 (`stc89`, `stc12`):** Not supported by upstream LLVM. Use a dedicated MCS-51 compiler such as ACK (`mcs51`) or SDCC.
- **Game Boy (`SM83` / `LR35902`):** Although inspired by the Z80, the Game Boy CPU lacks `IX`/`IY`, shadow registers, and several Z80 instructions, so it cannot run Z80 binaries produced by `LLVM-Z80`.
