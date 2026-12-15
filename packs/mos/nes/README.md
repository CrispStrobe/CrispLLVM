# NES-01 · Ricoh 2A03 / NROM freestanding C (MOS extension)

This directory defines the **NES-01a / NES-01b / NES-01c** runtime pin, compiler
driver, iNES 2.0 / Ricoh 2A03 validator, ELF symbol/debug map extractor, and
native qualification harness extending the existing pinned `llvm-mos` toolchain.

The released Eater W65C02 pack (`packs/mos/inputs.json`, `packs/mos/package.mjs`,
`mos-v0.1.0`) is preserved unchanged. No NES capability is claimed on the Eater
profile, and no Eater UART, W65C02-only opcode, or `STP` instruction may enter
an NES NROM image.

## Machine and cartridge contract (NES-01a)

- **Proposed profile ID (frozen at RETRO-00):** `nes-nrom` (internal target key `mos-nes-nrom-2a03`).
- **Compiler & CPU flags:** `--no-default-config --target=mos -mcpu=mos6502 -D__NES__ -D__NES_NROM__ -ffreestanding -ffunction-sections -fdata-sections -I.`
- **Instruction set discipline:** Documented NMOS 6502 subset only. A static
  opcode validator decodes every `SHF_EXECINSTR` section in the linked ELF and
  rejects all W65C02 opcodes (including `STP`, `WAI`, `BRA`, `STZ`, `PHX`/`PLX`,
  `PHY`/`PLY`), all undocumented 6502X opcodes, and `SED` (`0xF8`) to enforce
  the Ricoh 2A03 nondecimal contract.
- **Cartridge geometry:** iNES 2.0, Mapper 0 (NROM), Submapper 0, NTSC (`__timing = 0`),
  16 KiB PRG-ROM (`$C000–$FFFF`, NROM-128, 24,592 bytes total) or 32 KiB PRG-ROM
  (`$8000–$FFFF`, NROM-256, 40,976 bytes total), explicit 8 KiB CHR-ROM (`.chr_rom`),
  0 KiB PRG-RAM, 0 KiB CHR-RAM, selectable vertical or horizontal mirroring.
- **Memory map:**
  - `$0000–$001F`: LLVM-MOS imaginary registers (`__rc0..__rc31`)
  - `$0020–$00FF`: Allocatable zero page (224 bytes; `-zp-avail=224` under LTO)
  - `$0100–$01FF`: Hardware stack (256 bytes; initialized to `$FF` by `nes/crt0.c`)
  - `$0200–$07FF`: CPU RAM (1,536 bytes; `.aligned` OAM buffer at `$0200`, static
    `.data`/`.bss`/`.noinit`/`.ram`, descending soft stack from `__stack = $0800`
    with 256-byte static-data guard at `$0700`)
  - `$FFFA/$FFFC/$FFFE`: NMI, RESET (`_start`), and IRQ vectors inside PRG-ROM.

## Audited SDK inputs and licenses

All SDK sources come from the already-pinned `llvm-mos-sdk` `v23.4.0` commit
`327de902ffc49f8455ca5447b7682bc77be5de05` (tree `a3e99c30db07a12853ee267308149919d591acf0`),
enumerated explicitly in [inputs.json](inputs.json):

| Component | License | Origin / Notes |
| --- | --- | --- |
| `llvm-mos` compiler & LLD | `Apache-2.0 WITH LLVM-exception` | Same locked commit `a40207a371b60ff787ece46817d9c0f62eada719` as MOS Eater |
| `common/crt0/*`, `common/c/mem.c`, `common/crt/*`, `common/ldscripts/*`, `nes/crt0.c`, `nes/ines.s`, `nes/ines.h`, `nes/rompoke/rompoke.s`, `nes-nrom/*`, `nes/*.ld` | `Apache-2.0 WITH LLVM-exception` | Selected freestanding startup, runtime library and NROM linker scripts |
| `nes/nes.h`, `nes/nes.inc` | `Zlib AND Apache-2.0 WITH LLVM-exception` | Originally from cc65 `(C) 2002-2003 Groepaz/Hitmen`, modified by LLVM-MOS Project |
| Fixture (`fixture/*`) & CrispLLVM driver/validators | `Apache-2.0` | Original 42->48 NMI/controller/tile fixture and qualification harness |

Explicitly excluded: `eater/*`, `halt.S`, `nes/neslib/*`, `nes/nesdoug/*`,
`nes/famitone2/*`, `nes/putchar.c`, and all non-NROM mappers (`nes-mmc1`,
`nes-mmc3`, `nes-unrom`, etc.).

## Debug metadata (NES-01c / RETRO-02)

`ld.lld` emits both the validated `.nes` cartridge image and the relocated
ELF32 file (`.nes.elf`). [debug.mjs](debug.mjs) extracts relocated symbols with
CPU address, PRG/CHR/iNES offsets, section ranges, and DWARF `.debug_line`
line-table entries when compiled with `debug: true` (`-g -fdebug-compilation-dir=/src`),
bound to `romSha256` and `elfSha256` for stale-map rejection. Capabilities are
reported strictly from what is actually decoded in the ELF.

## Remaining open acceptance gates

- **Native Linux oracle run:** Run `node packs/mos/nes/qualify.mjs` on Linux x86-64
  (CI or Linux host) to verify the native LLVM-MOS oracle, direct LLD parity,
  and budget overflow refusals.
- **Full-system NES guest execution:** Blocked on `bw-board` NES-02 supplying
  the independent Ricoh 2A03 + PPU + controller machine.
- **Browser offline qualification & publication:** Package staging and
  Chromium/Firefox/WebKit offline checks follow once the native and guest gates
  are green.
