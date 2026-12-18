# CrispLLVM plan

## NES and Amiga native compilation — 14 December 2026

Open supplier tasks **NES-01/07, AMIGA-06, RETRO-02/04** in the [shared NES/Amiga roadmap](https://github.com/CrispStrobe/brickwright/blob/main/docs/NES-AMIGA-ROADMAP.md); these extend LLVM-09 and LLVM-14, not a second MOS compiler. Preserve current general, MOS Eater, Z80 and Xtensa release manifests and their qualification. The existing MOS pack uses `mosw65c02`, Eater runtime/LLD scripts and a 32 KiB ROM return; no NES capability or MOS DWARF is implied.

- [ ] **NES-01a — Select and pin the NES runtime (P0; RETRO-00).** Inspect the already pinned LLVM-MOS SDK and compiler for Ricoh 2A03 support. Freeze CPU flags, NROM mapper 0 16/32 KiB PRG and explicit CHR geometry, startup/vector/ZP/stack/RAM contract, original tiles and controller example. Audit each selected SDK input/license and ensure nondecimal NMOS instruction subset; never reuse W65C02-only instructions, Eater UART or STP. *In progress:* pinned SDK/license inventory, Ricoh 2A03 `-mcpu=mos6502` contract and original 42->48 NMI/controller/tile fixture added under [packs/mos/nes/](packs/mos/nes/README.md); awaits RETRO-00 profile freeze and Linux native oracle run.
- [ ] **NES-01b — Extend the MOS build and Worker profile.** Reuse the Clang/LLD executable, multi-unit/LTO pipeline, checksum-verified installer and offline qualification. Select target-specific runtime/archives/scripts explicitly; return a validated .nes artifact and associated ELF or relocated symbol/line map, not a renamed Eater ROM. Build 42->48, original NMI/frame/input demo and multi-unit static initialization; reject malformed header, missing vectors, unresolved symbols, invalid asset and ROM/RAM/ZP/stack budget overflow. Compare native and Worker bytes at supported flags, execute in the independent NES machine supplied by bw-board, retain actual guest results. *In progress:* [nes/compiler.mjs](packs/mos/nes/compiler.mjs), [nes/image.mjs](packs/mos/nes/image.mjs), Worker/client/package modules ([nes/host.mjs](packs/mos/nes/host.mjs), [nes/browser-worker.mjs](packs/mos/nes/browser-worker.mjs), [nes/package.mjs](packs/mos/nes/package.mjs)), [nes/qualify.mjs](packs/mos/nes/qualify.mjs), [nes/check-browser.mjs](packs/mos/nes/check-browser.mjs), and CI workflows [.github/workflows/mos-nes.yml](.github/workflows/mos-nes.yml) & [.github/workflows/mos-nes-browser.yml](.github/workflows/mos-nes-browser.yml) landed. Native Linux x86-64 oracle passed (`49731119540`: 12/12 cases, direct `ld.lld` parity, 4/4 `zp`/`ram`/`prg_rom`/`chr_rom` overflow refusals, nondecimal 2A03 opcode check) AND **three-browser offline qualification passed** ([run 49720521042](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49720521042): Chromium 12/12, Firefox 12/12, WebKit 12/12 byte-identical `.nes` + `.nes.elf`, zero unexpected offline requests, reusing cached `mos-wasm` `a`/`b`). Only `bw-board` NES-02 guest execution remains open.
- [ ] **NES-01c / RETRO-02 — Debug metadata and handoff.** Qualify emitted symbols, relocated CPU/PRG addresses, optional DWARF support and actual line/step in Brickwright; if DWARF unsupported, export a proven map and advertise only its capabilities. Publish separately identified target/runtime package or compatible new MOS release with exact lock, notices, size and Chromium/Firefox/WebKit offline checks; existing Eater consumers keep working. Brickwright adoption uses immutable pin and separate Run/Debug/export receipt. *In progress:* ELF32 (`EM_MOS`) symbol/section/PRG/iNES offset and DWARF v2–v5 `.debug_line` real-filename extractor with digest-bound stale-map rejection and RETRO-02 query helpers in [nes/debug.mjs](packs/mos/nes/debug.mjs) (verified in CI on LLVM-MOS 24 `-g` and live Wasm), release verifier/packager [scripts/mos-nes-release.mjs](scripts/mos-nes-release.mjs), [.github/workflows/mos-nes-release.yml](.github/workflows/mos-nes-release.yml), Pages mirroring in [scripts/build-pages.mjs](scripts/build-pages.mjs), and [docs/MOS-NES-RELEASE.md](docs/MOS-NES-RELEASE.md) landed (gating stable publication on `bw-board` NES-02 guest execution); Brickwright handoff and publication remain open.
- [ ] **NES-07 — Demand-driven extensions (P2).** MMC1/MMC3, CHR-RAM, expanded cartridge RAM, bank-qualified source maps and PAL each get explicit artifact/profile/asset and execution gates. FDS firmware/media rights separate. Do not market all upstream SDK targets by backend availability. *P2 contract scaffolding landed in [packs/mos/nes/extensions.mjs](packs/mos/nes/extensions.mjs) & [extensions.test.mjs](packs/mos/nes/extensions.test.mjs) (`nes-nrom-chrram`, `nes-mmc1`, `nes-mmc3`, PAL timing, bank-qualified ELF/DWARF maps, explicit FDS refusal — all marked `unqualified-p2-gate` pending NROM closure and independent bank-switch/IRQ execution gates).*
- [ ] **AMIGA-06 — M68k freestanding pilot (P1; RETRO-00, ACK AMIGA-02).** Inspect current locked LLVM target list and M68k LLD capabilities; build an optional or measured shared browser profile, base 68000 only, big-endian aligned ABI, startup, needed builtins and bounded C runtime. Verify C generated by owned frontends, arithmetic helpers (including exact width/overflow), multi-unit relocations, 42->48 and deliberate unsupported operations with native and Worker byte comparisons. Retain ELF/relocated maps, run on ACK Musashi CPU oracle and vAmiga full-system machine when available. Any HUNK conversion uses the ACK AMIGA-03 shared format fixtures and explicit OS ABI; no Linux ELF relabel, no automatic C++ or full AmigaOS claim. *In progress:* [docs/M68K-AUDIT.md](docs/M68K-AUDIT.md) records the locked LLVM 23.1.7 (`6532c215`) audit (`M68k` is experimental and `lld/ELF/Arch/M68k.cpp` is absent; non-PIC `-mcpu=M68000` emits only `R_68K_{32,16,8}` and `R_68K_PC{32,16,8}` RELA relocations). Freestanding big-endian `EM_68K` static linker with lazy transitive builtins, DWARF v5 `.debug_line`/`.debug_line_str` relocation & `ET_EXEC` ELF32 emission ([packs/m68k/linker.mjs](packs/m68k/linker.mjs)), base-68000 ISA validator ([packs/m68k/isa.mjs](packs/m68k/isa.mjs)), digest-bound debug map & RETRO-02 queries ([packs/m68k/debug.mjs](packs/m68k/debug.mjs)), compiler driver with explicit C++/HUNK/AmigaOS refusals ([packs/m68k/compiler.mjs](packs/m68k/compiler.mjs)), Clang-only Worker/client/package/browser harness ([packs/m68k/package.mjs](packs/m68k/package.mjs), [packs/m68k/check-browser.mjs](packs/m68k/check-browser.mjs)), audited 27-file `compiler-rt` builtins lock + original `__mulsi3` ([packs/m68k/inputs.json](packs/m68k/inputs.json), [packs/m68k/fixture/mulsi3.c](packs/m68k/fixture/mulsi3.c)), `.bss`-zeroing [crt0.S](packs/m68k/fixture/crt0.S), 32/64-bit arithmetic & exact-width overflow fixture ([packs/m68k/fixture/arith.c](packs/m68k/fixture/arith.c)), release verifier ([scripts/m68k-release.mjs](scripts/m68k-release.mjs)), Pages mirroring ([scripts/build-pages.mjs](scripts/build-pages.mjs)), [docs/M68K-RELEASE.md](docs/M68K-RELEASE.md), and manual native/two-slot browser CI workflows ([.github/workflows/m68k.yml](.github/workflows/m68k.yml), [.github/workflows/m68k-browser.yml](.github/workflows/m68k-browser.yml)) landed. Native LLVM 23.1.7 M68k Clang is cached in Actions (`m68k-native-5c6e6a06…`), **native qualification PASSED** ([run 49879463237](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49879463237): 12/12 real compiler+linker+DWARF v5 cases + Line-F refusal), **two-slot Wasm & three-browser offline qualification PASSED** ([run 50001367501](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50001367501) with base-68000 `divmodsi3.S` + `arith.c` fixes, superseding [49888202649](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49888202649): Chromium 159 / Firefox 159 / WebKit 27.2 all 12/12 byte-identical offline from IndexedDB, 0 unexpected network requests), and real Musashi MC68000 execution (`$A5`-poisoned RAM, 6/6 `-O0`/`-Os`/`-O2` × `d0=42/48` including 32/64-bit mul/div/mod/overflow, `.bss` zeroing + dirty-`.bss` negative control) is verified locally and wired via `--musashi` in [packs/m68k/qualify.mjs](packs/m68k/qualify.mjs). vAmiga full-system check and RETRO-00/AMIGA-02 freeze remain open.

## Brickwright MCU and retro profile expansions

- **Tier 1 MCUs (zero new compiler binaries — reuses general LLVM 23.1.7 `AVR;ARM;RISCV`):** 8 freestanding console runtimes (`atmega2560`, `attiny85` with shift-and-add no-`MUL` `__mulhi3`/`__mulsi3` in `bw_avr_arith.S`, `rp2040`, `nrf51822`, `nrf52833`, `samd51` on PyBadge/Metro M4 `SERCOM1` with `MCLK.APBAMASK` + `GCLK.PCHCTRL[8]`, `stm32f413`, `esp32c3`) under `runtime/*-console/`, wired into `TARGETS` + `TARGET_ALIASES`/`resolveTarget` in [packages/core/llvm-core.mjs](packages/core/llvm-core.mjs), `--include-tier1` in [scripts/assemble-package.mjs](scripts/assemble-package.mjs), registry [packs/tier1-profiles.mjs](packs/tier1-profiles.mjs), builder [scripts/build-tier1-runtimes.sh](scripts/build-tier1-runtimes.sh), qualifier [scripts/qualify-tier1.mjs](scripts/qualify-tier1.mjs), real-emulator guest execution suite [tests/tier1-exec.mjs](tests/tier1-exec.mjs) (wired into [.github/workflows/build.yml](.github/workflows/build.yml)), and [.github/workflows/tier1.yml](.github/workflows/tier1.yml). **Native CI PASSED** ([run 49991750742](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49991750742): 32/32 cases across all 8 MCUs), and **all 8 MCUs passed 16/16 real-emulator guest execution in main CI** ([run 50178336795](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50178336795): `avr8js` for `atmega2560`/`attiny85` in `$A5`-poisoned SRAM, `LabWired` for `rp2040`/`nrf51822`/`nrf52833`/`samd51`/`stm32f413`, and `bw-board` `RiscV32Machine` for `esp32c3`: every target printed `"OK\n"` and halted at `bw_halt` with exit `42` and `48`).
- **Tier 2 Xtensa models (reuses `xtensa-v0.1.1`):** `esp32s2`, `esp32s3` (`windowed`), and `esp8266` (`call0`) linker scripts, `call0` boot stub, explicit RISC-V ESP32 refusal in [packs/xtensa/extensions.mjs](packs/xtensa/extensions.mjs), and permanent live Wasm qualifier [packs/xtensa/qualify-extensions.mjs](packs/xtensa/qualify-extensions.mjs) — all 3 compiled & linked on published `xtensa-v0.1.1` Wasm Clang/LLD, with `esp32s3` verified by real **LabWired Xtensa-LX7** guest execution (`bw_halt`, `a10=42`) in [.github/workflows/retro-extensions.yml](.github/workflows/retro-extensions.yml) ([run 50178885305](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50178885305)).
- **Tier 3 upstream LLVM 23.1.7 optional packs:** `aarch64-console` (Pi 3/4/5) and `i386-console` (32-bit protected mode) published as [aarch64-i386-v0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/aarch64-i386-v0.1.0) ([release run 50252351912](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50252351912), live on GitHub Pages in [run 50253284720](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50253284720), `manifest.json` SHA-256 `c7fca8f37bf045c3fdb3cab3abd4f8217733d9c32dbfbf1fbfc569379aa6718c` verified bit-for-bit, `crispllvm-aarch64-i386-0.1.0.tar.gz` SHA-256 `2f186f7d594ec632d99b516265f4658fa9de65c9f28210362c859c1c1bea1877`), with browser Wasm pack ([packs/aarch64-i386/](packs/aarch64-i386/README.md)) verified 8/8 byte-identical offline in Chromium 159 / Firefox 159 / WebKit 27.2 ([run 50250958406](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50250958406)), and explicit refusal of true 16-bit `8086`/`dos86` and `8051`/`stc89`/`stc12` (served by ACK).
- **Strict-permissive retro breadboard lane (17 December 2026 — `RB-LIC-04`, `RB-P1`–`RB-P5`, [BREADBOARD-ROADMAP.md](https://github.com/CrispStrobe/brickwright/blob/main/docs/BREADBOARD-ROADMAP.md#retrocomputer-and-console-breadboards)):** All 17 retro 6502 & Z80 profiles reuse the published `mos-v0.1.1` and `z80-v0.1.1` Wasm binaries (`Apache-2.0 WITH LLVM-exception`, zero SDCC/GPL tools) and are verified on `bw-board` via [.github/workflows/retro-extensions.yml](.github/workflows/retro-extensions.yml) ([run 50004649770](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50004649770)):
  - `LLVM-MOS` ([packs/mos/extensions.mjs](packs/mos/extensions.mjs), [packs/mos/qualify-retro.mjs](packs/mos/qualify-retro.mjs)): `c64` (RB-P2), `vic20` (RB-P2), `kim1` / `kim1-expanded`, `electron` / `bbc-b` / `bbc-master`, `atari2600` (RB-P3, 6507 4 KiB ROM + 128 B RIOT RAM), `apple2` (RB-P5, Monitor `COUT`) — all 9 compiled on `mos-v0.1.1` Wasm and executed on `bw-board` (`NMOS6502` / `M6502Machine`, `A=42`, reserved ZP untouched).
  - `LLVM-Z80` ([packs/z80/extensions.mjs](packs/z80/extensions.mjs), [packs/z80/qualify-retro.mjs](packs/z80/qualify-retro.mjs)): `zx48-rom` / `zx48-tap` / `zx128-tap` (RB-P1/P5), `msx1-rom` (RB-P1, `AB` header + `CHPUT`), `sg1000-rom` (RB-P1, TMS9918/PSG), `cpc6128` / `cpc6128-rom` (RB-P2, `open-cpc-firmware`), `sms-rom` (RB-P3, 32 KiB `TMR SEGA` header + checksum), with explicit refusal of Game Boy `sm83` (RB-P4 separate CPU/ABI) — all 8 compiled on `z80-v0.1.1` Wasm and executed on `bw-board` (`Z80`, `DE=42`).

**Done per cell:** named profile, toolchain/SDK hashes and licenses, actual guest execution, resource/stack/cycle receipts, native/browser comparison, offline install/recovery, positioned diagnostics and consumer pin. The new lane does not block existing LLVM-03/04/08/12–14 or NA modern application work.

Active supplier queue. Task IDs, scope and acceptance criteria come from the
[programme roadmap](https://github.com/CrispStrobe/brickwright/blob/b9dd9489a833d533db9f73be9894827d4a64917c/docs/LLVM-WASM-ROADMAP.md);
this file tracks supplier status only and does not restate the criteria.
Finished tasks move to [HISTORY.md](HISTORY.md) with their evidence.

## Current releases

[v0.7.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.7.1) is the
latest general release (adapter 0.8.0, from
`f2568cddc720dc07a9c93bf9215d8d857d452a28`), shipping all **13 targets** with
the `samd51-console` PyBadge/Metro M4 `SERCOM1` UART fix and permanent 16/16
real-emulator MCU guest execution (`avr8js`, `LabWired`, `RiscV32Machine`). Its
[main build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50238200370)
and [tag release](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50238207493)
passed 9/9 jobs across two-slot reproducibility, 16/16 MCU guest execution,
consumer suites, and Chromium/Firefox/WebKit. Published `manifest.json` SHA-256
is `24a986647aea1b23478042125acfe2c996b39ef12fb514dcf799f60f164a8f2c`
(`crispllvm-wasm-minimal-0.7.1.tar.gz` SHA-256
`afb37873f790f9861b92d32f59bb3400db78b9b5b3e6c9cff4419cba1c23291d`). GitHub Pages
mirror, live offline browser installation, consumer qualification, and release
report attachment all passed ([run 50242551987](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50242551987);
live Pages `manifest.json` SHA-256 verified bit-for-bit).

[v0.7.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.7.0) is the
earlier 13-target general release (adapter 0.8.0, from
`75708d93306a8d4ea609b14f61cb7dca698fad30`), expanding the general browser pack
from 5 to **13 targets** (adding `atmega2560`, `attiny85`, `rp2040`,
`nrf51822`, `nrf52833`, `samd51`, `stm32f413`, and `esp32c3` with zero new Wasm
compiler binaries, ~100.5 MiB unpacked). Its
[main build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50006123155)
and [tag release](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50073553589)
passed 8/8 jobs across two-slot reproducibility, 32/32 MCU qualification,
consumer suites, and Chromium/Firefox/WebKit. Published `manifest.json` SHA-256
is `b053515d8124500581e3f23cafc5c886e5eca5ce1179b108bf980e0ec3c84ea3`
(`crispllvm-wasm-minimal-0.7.0.tar.gz` SHA-256
`0e7e9ca400ef4ec57f69caf9ea9a608ef7602efcb441a82f5fd249b104a64f23`). GitHub Pages
mirror, live offline browser installation, and consumer qualification all passed
([run 50145018826](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50145018826);
consumer reports attached to the release in [run 50140578329](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50140578329)).

[v0.6.2](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.2) is the
earlier 5-target general release (adapter 0.8.0, from
`7f26e24e8d9531cb00bd3a92fadd194c66ab5224`), delivering atomic Cache
Storage / IndexedDB activation (`#48`) and accurate retry-transfer accounting
(`#45`) atop v0.6.1. Its [main build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49731119617)
and [tag qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49808238748)
passed across native/Node and Chromium/Firefox/WebKit. The published
`manifest.json` SHA-256 is
`ee5f8b34210a2b51d2ac4a3812f34c4cdf40fba01f467a401912913add3886e6`
(`crispllvm-wasm-minimal-0.6.2.tar.gz` SHA-256 `980fde5968cf77b5ba859911a109a5b2e52f3baddabd1d923fcdceee95dbe5ae`);
GitHub Pages mirror deployment ([run 49877912493](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49877912493)) succeeded and the live Pages `manifest.json` SHA-256 matches bit-for-bit.

[v0.6.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.1) delivers
bounded package-download retries, compiler Worker recovery and WASI run cleanup
with adapter 0.8.0, from
`3092ee5f34b8a6a2df91f9eff43df1aa3d7ce6c3`. The [main build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49119674804),
[tag qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49122988131),
[public offline installation](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49124531260/job/151113624560)
and [consumer qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49124531260/job/151113624861)
passed. The public [manifest](https://crispstrobe.github.io/CrispLLVM/packs/0.6.1/manifest.json)
SHA-256 is `3165971c11cc11074bc7c68db43978ad981bf5d6e400a19de6e99c1dbb53da55`. Use this release hash for installations;
the original main build has a distinct CI version and pin. The release carries
[four consumer reports](tests/consumers/README.md#repeat-a-published-release-run),
including the separate CrispBASIC INPUT receipt. Its buffered-input and
navigation capabilities continue those of v0.6.0. Editor adoption and named
Safari/mobile runs remain separate acceptance work.

The [v0.6.0 record](HISTORY.md#2026-12-13--v060-buffered-input-host-corrections-and-live-installation)
retains its original receipts and the unresolved cause of its initial public
fetch failure. v0.6.1 does not change any earlier released bytes or pins.

[LLVM-MOS 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.1)
(manifest `c6f08f592ccad7195e88c31baf5f7583ca4c22f3887e7773520a6af02c927bae`,
qualified in [run 49818550510](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49818550510)),
[LLVM-Z80 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.1)
(manifest `bba616b256ed51331108f0fc88f2e4aec15fb88acaf02c8f66d62e67ddfa03c4`,
qualified in [run 49818557073](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49818557073)),
and [LLVM-Xtensa 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.1)
(manifest `b9a71ed635438d2fb0966c0f3462d26844090e30a62ddd19d2f3ae90720eec35`,
qualified in [run 49818563880](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49818563880))
are all published with the shared `#45`/`#48` installer and atomic storage fixes;
GitHub Pages mirror deployment ([run 49877912493](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49877912493)) succeeded and all three live Pages manifests match bit-for-bit. Earlier `0.1.0` archives and pins remain unchanged.

[LLVM-MOS 0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.0) has its own
[manifest](https://crispstrobe.github.io/CrispLLVM/packs/mos/0.1.0/manifest.json), install location and
[archive verification instructions](docs/BUILD.md#published-archives).
The Eater simulator uses a fixed memory map. [Brickwright #2684](https://github.com/CrispStrobe/brickwright/pull/2684)
covers installation, compilation and the ROM handoff to the debugger.

[LLVM-Xtensa 0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.0)
ships the separate classic ESP32 simulator compiler from
`6245a6076b4e19aa4e1231c4d106e4ee56185fb3`. Its [stable qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49029999497),
[publication](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49075884248) and
[live Pages installation](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49076684312/job/150964085855) passed.
The [manifest](https://crispstrobe.github.io/CrispLLVM/packs/xtensa/0.1.0/manifest.json)
SHA-256 is `fb1e4d6aef30ab5901f531fc08f7f1c281e7807d44b9acbe9ac7c7ec167196ec`.
See the [download and installation guide](packs/xtensa/README.md#using-the-published-package).
Editor adoption, hardware and SDK acceptance remain separate.

Brickwright [#2680](https://github.com/CrispStrobe/brickwright/pull/2680)
[merged](https://github.com/CrispStrobe/brickwright/commit/b9dd9489a833d533db9f73be9894827d4a64917c) the general and MOS compilers, offline C++,
parameter help and RV32 and STM32 debugging. [#2681](https://github.com/CrispStrobe/brickwright/pull/2681)
binds source navigation behind the adapter version check. Run and save use
the active document. The companion files used by symbol queries are temporary.

**How to verify state**

- `gh run list -R CrispStrobe/CrispLLVM --limit 5`
- `gh release list -R CrispStrobe/CrispLLVM`
- `curl -sI https://crispstrobe.github.io/CrispLLVM/packs/0.7.1/manifest.json`

**Build and test notes**

- **Never build LLVM on the VPS.** CI builds it (native ~1 h, each wasm build ~1 h; the queue is starved). For a local repeat, unpack both `native.tar` and `pkg-a.tar` in the same directory. The second adds the C++ sysroot under `native-out`. With host clang++ and libc++ available, run `node tests/node-qualify.mjs pkg --native native-out`.
- **Cache scope:** a tag run can read only `main`'s caches. Tag **after** a green `main` push run of the same commit, or the tag run rebuilds everything (v0.2.0 lost about 2 h this way).
- **Don't cancel duplicate runs** if one of them is the `main` push run: it is the one that saves the cache.
- **Run browser suites one at a time locally.** Concurrent runs produce fake timeouts. Browsers: `PLAYWRIGHT_BROWSERS_PATH=/mnt/volume1/tmp/claude-1000/pw-browsers`.
- **Git author:** use the repo-local `CrispStrobe <cze+github@mailbox.org>` (the global git author on this box is wrong).

### Next acceptance work

| Area | Evidence needed |
| --- | --- |
| LLVM-03 storage activation | Delivered across all four published families and mirrored live on GitHub Pages ([run 49877912493](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49877912493)): general [v0.6.2](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.2) (`ee5f8b34…`), [mos-v0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.1), [z80-v0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.1), and [xtensa-v0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.1). Editor adoption remains open. |
| LLVM-12 run lifecycle | General v0.6.1 includes WASI startup, message-transfer and output-callback cleanup from [#44](https://github.com/CrispStrobe/CrispLLVM/pull/44). [Release evidence](HISTORY.md#2026-12-13--v061-reliability-release-and-live-installation) binds the shipped runner; editor adoption of the new package remains open. |
| LLVM-10d | [Z80 0.1.0 published](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49015366654) and mirrored. A local Chromium install from Pages matched four native images offline; the [hosted post-deployment check](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49019731022/job/150790555258) also passed. Brickwright adoption remains separate. |
| LLVM-11 | [ESP32 0.1.0 published](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49075884248) and [installed from Pages offline](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49076684312/job/150964085855). Supplier release and live-install acceptance are complete for the classic ESP32 simulator. Brickwright adoption, hardware and SDK acceptance remain open. |
| LLVM-12 / LLVM-08b | [v0.6.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.0), its [fresh public install](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49095164444/job/151020384750) and [four verified consumer receipts](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49092578993/job/151015494707) complete the supplier release for buffered stdin and the WASI host corrections. Editor adoption remains open; consumers must check the manifest stdin capability. |
| LLVM-13 | Brickwright's [local published-v0.5.0 navigation replay](https://github.com/CrispStrobe/brickwright/blob/94f2dc3ce5d10bddd1f3cdb975ac73a7f642dedf/docs/LLVM-WASM-ROADMAP.md#published-navigation-replay) passed. The [hosted replay](https://github.com/CrispStrobe/brickwright/actions/runs/49083618738/job/150983959287) remains open after a package-download failure (`bits/socket.h: download failed: Failed to fetch`). Production compiler adoption remains separate. |
| LLVM-02 Worker failure recovery | General v0.6.1 includes pending-capability settlement, startup/message-transfer recovery and queue preservation from [#43](https://github.com/CrispStrobe/CrispLLVM/pull/43). [Release evidence](HISTORY.md#2026-12-13--v061-reliability-release-and-live-installation) covers the supplier package; installed consumers must adopt its new manifest pin. |
| LLVM-03 download resilience | Bounded transient retries (`#42`) and accurate retry-transfer accounting (`#45`) are now shipped across general [v0.6.2](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.2) and optional `0.1.1` releases (`mos-v0.1.1`, `z80-v0.1.1`, `xtensa-v0.1.1`). The earlier v0.6.0 public fetch failure's cause remains undetermined. |
| LLVM-03 | Collect named Safari, iOS and Android runs with the [manual harness](reports/README.md#llvm-03-device-runs) and check the pair with the [receipt verifier](reports/README.md#validate-a-receipt-pair). |

The [v0.6.1 reliability record](HISTORY.md#2026-12-13--v061-reliability-release-and-live-installation)
binds the general release to its source, qualification and installation receipts.
The earlier [development controls](HISTORY.md#2026-12-13--development-reliability-fixes-and-integration-controls)
remain historical source evidence. The [retry-transfer correction in #45](https://github.com/CrispStrobe/CrispLLVM/pull/45)
merged at `435a0ae7b1ff46e77bdc47ed2d0c1a99bb2a96ef` after general, Z80 and
ESP32 qualification. It awaits a later qualified package release and is
excluded from v0.6.1.
Optional-family releases and editor adoption have their own acceptance gates.

## Task status

| Task | Status | Notes |
| --- | --- | --- |
| **LLVM-00** inputs lock | done → HISTORY | |
| **LLVM-01** Clang + LLD for the browser | done → HISTORY | |
| **LLVM-02** worker API and lifecycle | done → HISTORY | [docs/WORKER-API.md](docs/WORKER-API.md) |
| **LLVM-03** offline package + measurements | done for Chromium, Firefox, WebKit (Playwright) → HISTORY | Native Safari and mobile hosts need their own named receipts. Harness moved to Playwright 1.65.1 after WebKit 18.2 (Playwright 1.49.1) trapped and corrupted JS state in ~1–2% of freshly started Workers; 150-sample stress on 1.65.1: WebKit 27.2 0 cold failures, Chromium 159 0/0, Firefox 0/0, every build byte-identical. Engine traps are retried once and reported (`engineRetries`). |
| LLVM-04 Brickwright route | [v0.4.0 integrated on main](https://github.com/CrispStrobe/brickwright/pull/2680) | [Assembled Chromium editor](https://github.com/CrispStrobe/brickwright/actions/runs/48938270641/job/150520445375) and [offline consumer checks](https://github.com/CrispStrobe/brickwright/actions/runs/48938270659). |
| **LLVM-05** RV32 console (supplier half) | released in v0.2.0 | RISCV backend in both builds; `riscv32-console` profile (rv32imac/ilp32, ELF32, `.text` 0x1000, stack 0x80000, ecall write/exit); target runtime built by the native reference Clang: `crt0.o`, `link.ld`, `bw_console.h`/`libbwconsole.a`, compiler-rt builtins (123 GENERIC + RV32 helpers). Fixture runs on bw-board's RiscV32Machine (poisoned RAM): calls, signed arithmetic, 64-bit division helper, initialized data, zeroed .bss, console output, exit 42/48. Qualified with LLVM 23 in the v0.2.0 release. |
| **LLVM-06** ARM / STM32F103 (supplier half) | released in v0.3.0 | `stm32f103-console` profile: thumbv7m/cortex-m3, soft float; original vector table/reset/Default_Handler (`bw_fault`, IPSR\|0x100) and F103C8 link script (64 KiB flash at 0x08000000, 20 KiB SRAM, 2 KiB stack guard); USART1 on PA9 at 115200 from the 8 MHz reset clock, **enabling the RCC clock gates first** (LabWired models them); exit code = r0 at `bw_halt`. Builtins: compiler-rt arm EABI lists from the pinned CMakeLists. The runner is LabWired itself (locked harness input: the bw-board release Brickwright pins, sha256-verified), with bw-board's F103 catalog chip. Validated locally (Clang 18 on LabWired): fixture 42/48 at -O0/-O2, 120 32-bit vectors, 64-bit + soft-float double vectors, HardFault halts in `bw_fault`, undefined-symbol diagnostics — 8/8. |
| **LLVM-07** AVR / Uno (supplier half) | released in v0.2.0 | `atmega328p-console` profile: integer freestanding C, vectors at 0, USART0 9600 baud, exit via GPIOR0 + `bw_halt`, result also carries Intel HEX. **Runtime gate resolved in original code:** compiler-rt 23.1.7's generic `__divmodsi4`/`__udivmodsi4` have the C convention while Clang's AVR backend calls libgcc's register convention — linking them succeeded and silently computed wrong values (and clobbered caller registers; reproduced on avr8js). `bw_avr_arith.S` implements `__mulsi3`, `__udivmodsi4`, `__divmodsi4` in that convention, preserving all other registers; the generic C versions are excluded from the AVR archive. Validated locally (Clang 18, avr8js via HEX): fixture -O0/-Os/-O2 exit 42/48 with correct USART output, 120/120 32-bit multiply/divide/modulo vectors. Floating point is not qualified on AVR. |
| LLVM-09 MOS | Released separately as [mos-v0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.0) | [Package contract](packs/mos/README.md) and [release verification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48938595856). |
| LLVM-10 Z80 | Released separately as [z80-v0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.0) | [Archive checksums](docs/BUILD.md#published-archives) and [manifest pins](README.md#downloads-and-offline-installation). Bench ROMs and CP/M commands passed the [native and three-browser comparison](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48969927323). Brickwright adoption remains open. |
| LLVM-11 Xtensa | Released separately as [xtensa-v0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.0); [live mirror verified](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49076684312/job/150964085855) | [Classic ESP32 compiler](README.md#classic-esp32-with-llvm-xtensa-010). Two independent tool builds and six native comparisons in each of three browsers passed [stable qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49029999497). Chromium installed the release and booted six images offline. Editor, hardware and SDK acceptance remain separate. |
| **LLVM-12** runtimes (slice 1: WASI console C) | slice 1 released in v0.2.0; slice 2 in v0.3.0, slice 3 in v0.4.0; buffered input and host corrections in v0.6.0 | `wasm32-wasi-console` profile: wasi-libc wasi-sdk-34 built from its locked commit (new Git input kind: commit + tree verified) by the native reference Clang, dlmalloc, static, given our compiler-rt wasm32 builtins (no download); linked as the Clang driver links wasm32-wasip1. `packages/runner/wasi-console.mjs` (also in the adapter bundle): argv/environ, stdout/stderr, buffered stdin from v0.6.0 (empty through v0.5.0), proc_exit, clocks, random; no filesystem; refuses undeclared imports. Fixture: stdio/printf %f/%lld, malloc, qsort, snprintf, sqrt, stderr, exit 42/48. Validated locally (Clang 18, 7/7). setjmp/longjmp over Wasm exception handling (`-mllvm -wasm-enable-sjlj -mexception-handling`, `libsetjmp`), needed by CrispBASIC's error trapping; Clang 18's older sjlj lowering cannot use wasi-libc 34's `libsetjmp`, LLVM ≥ 19 can. **Slice 2, C++ on the WASI console**: `.cpp`/`.cc` units on `wasm32-wasi-console` compile as C++20 with `-fno-exceptions -fno-rtti -fno-threadsafe-statics` and link CrispLLVM's original `libcxxrt-lite.a` (2 KB: operator new/delete over malloc, exhaustion aborts; pure/deleted virtual traps); global constructors/destructors run via crt1-command/`__cxa_atexit`. `tests/wasi-cxx-cases.mjs`: a multi-file fixture (virtual dispatch, templates, lambdas, constexpr, global and local statics, new[]/delete[], a C unit via `extern "C"`) matches the native x86-64 clang++ reference byte for byte, exit 42/48 at -O0/-O2; `throw`, `dynamic_cast`, `<typeinfo>`, `<vector>` are located refusals; a pure virtual call traps (WebAssembly's call_indirect signature check fires before `__cxa_pure_virtual`); colliding object names and C++ on a C-only profile are refused. Validated locally with the CI's LLVM 23 native toolchain and runtime: 11/11. See T5 for the separate libc++ profile. |
| LLVM-08a CrispLib | v0.6.1 supplier evidence and [tagged strict receipt](reports/crisplib-0.6.1-strict.json) | The [v0.6.1 tag qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49122988131) passed 56 strict C89 WASI programs, including fixed-point BMP280, and 284 shared vectors on WASI and RV32 before and after the header edit (exit 42/48), with located error controls. This receipt is separate from the 47-program default release report. |
| LLVM-08b CrispBASIC | v0.6.1 supplier evidence, including [INPUT](tests/consumers/README.md#crispbasic-input) | Historical comparison: 1,270 exact matches, one expected runtime refusal, 50 exporter refusals and one input skip. A separate required receipt covers that input fixture, edited input/source, early EOF and the exporter diagnostic. |
| LLVM-08c CrispLogo | v0.6.1 supplier evidence | 15/15 terminating cases matched the native route. The native loop timeout and graphical turtle callbacks remain outside this comparison. |
| **LLVM-13** language service (supplier half) | syntax and completion in v0.3.0, signature help in v0.4.0, navigation in v0.5.0 | No separate clangd pack: the request field `operation` (`check` = `-fsyntax-only` diagnostics; `complete` = Clang's own `-code-completion-at` with macros) runs the pack's Clang with the target's real flags, include directories and runtime headers; results carry the source-state digest so stale ones can be dropped. `tests/analyze-cases.mjs` (in node-qualify): struct members, header functions with signatures and parameters, header macros, `riscv32-console` offering its runtime's `bw_puts`/`bw_putc`, wasi-libc's `snprintf` versus a located missing `<stdio.h>` on the freestanding profile, located `check` errors and a clean check, the offered call building for real, a new digest after a header edit, an out-of-unit position refused — 10/10 on the v0.2.0 candidate's hosted compiler. Measured in Node (warm, median of 5, wasi with stdio/stdlib/string): complete 148 ms, check 112 ms, build 218 ms; peak Wasm memory 147 MiB in all three (the same Clang instance). Signature help includes the active parameter and range. See the navigation and consumer work above. |
| **LLVM-14** debug info (supplier half) | merged, STM32 in v0.3.0, RV32 in v0.4.0 | Request `debug: true` (only targets declaring `debugInfo`; others refuse): `-g -fdebug-compilation-dir=/src`. First target `stm32f103-console` at -O0, bound to LabWired's own DWARF debugger (`source_line_to_pc`, breakpoints, `frame_variables`, `step_source_line`). Qualification: `fixtures/stm32/debug.c` binds `debug.c:10`, stops per iteration with `total`/`i` 0/1, 1/2, 5/3, 14/4, steps into `square()` with `x = 4`; the native -g build (runtime/resource dirs mapped) must be byte-identical including DWARF. Validated locally (Clang 18 + LabWired) 14/14. The earlier single-frame observation did not reproduce with the locked tools. Read the callee after its prologue on line 4. The `square(i + 10)` control checks distinct values for callee `x = 14` and caller `i = 4`, `total = 434`. |

Earlier completed release details (v0.6.0 buffered input, v0.4.0 WASI libc++
measurements, adapter 0.6.0 qualification, and pre-release reference-build
evidence) are archived in [HISTORY.md](HISTORY.md).

## Decisions so far

- **LLVM 23.1.7** (`6532c215`), built unmodified. Fallback if it does not build
  for the Emscripten host: 20.1.2, the release browsercc builds; record the
  blocker in HISTORY.md first.
- **Build host:** `emscripten/emsdk:7.0.1-x64` by digest (gcc for native, Emscripten 7.0.1).
- **Invocation:** the Clang driver runs `-c` per unit in-process (integrated cc1),
  LLD runs as `wasm-ld` in its own instance. If the driver path fails in the
  browser host, fall back to `-###` → `-cc1` behind `ADAPTER_VERSION`.
- **Offline model:** adapter modules ship with the consuming app; the compiler
  pack is installed into Cache Storage (`llvm-install.mjs`) and re-verified on
  every load. No service worker is required by the supplier.
- **Memory:** `-sMAXIMUM_MEMORY=512MiB` per tool instance; one instance at a time.
- **Resource headers:** only the freestanding set in the allowlist ships; the
  manifest records how many built headers were omitted.

## Next wave: starter templates, expanded DWARF debug & flashing synergy

- **LLVM-TEMPLATES — Verified starter project templates per MCU target:** Ship minimal compile-and-run starter templates (GPIO blink, UART console, I2C sensor poll, PWM/timer) for each of the 13 general targets and the Xtensa ESP32 profiles.
  *Done when:* CI compiles and executes every template in its matching emulator (`avr8js`, `LabWired`, `RiscV32Machine`) with zero warnings.
- **LLVM-DWARF-EXT — Extend qualified `-g` DWARF source-debug checks to `esp32c3`, `rp2040`, and `atmega328p`:** Validate `.debug_line` / frame-variable extraction and stale-digest rejection on the remaining general MCU targets.
  *Done when:* each target passes the source-breakpoint and step-into qualification fixture in CI (`node-qualify` + emulator step check).
- **LLVM-FLASH-FMT — Direct binary/UF2/ESP-image output helpers for browser Web Serial flashing:** Ensure compiled outputs emit ready-to-flash images for `esptool` SLIP (ESP32/S3/C3), `stk500v1` Intel HEX (AVR), and RP2040 UF2 alongside ELF.
  *Done when:* browser-side Web Serial flasher tests verify valid image headers and checksums for each target family.

