# CrispLLVM history

Completed supplier work, newest first, each with its evidence (CI run, commit,
report).

## 2026-12-18 — v0.7.1 general release, 16/16 MCU & ESP32-S3 emulator execution, and AArch64/i386 Wasm

- Published [CrispLLVM v0.7.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.7.1)
  from `f2568cddc720dc07a9c93bf9215d8d857d452a28` ([main build 50238200370](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50238200370),
  [tag release 50238207493](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50238207493)),
  fixing `samd51-console` to target PyBadge/Metro M4 Feather UART `SERCOM1`
  (`0x40003400`, `MCLK.APBAMASK` bit 13, `GCLK.PCHCTRL[8]`, `DRE` exit wait)
  and wiring the permanent 16/16 real-emulator MCU guest execution suite
  ([tests/tier1-exec.mjs](tests/tier1-exec.mjs): `avr8js`, `LabWired`, `bw-board`
  `RiscV32Machine`) into `build.yml` (verified 48/48 across `-O0`/`-Os`/`-O2`).
  Candidate manifest SHA-256:
  `5557df238c4329383bf35b7cc3130ce0c5683fdc8e982b2ebe4dc28219b2ad26`; published
  `manifest.json` SHA-256:
  `24a986647aea1b23478042125acfe2c996b39ef12fb514dcf799f60f164a8f2c`;
  `crispllvm-wasm-minimal-0.7.1.tar.gz` SHA-256:
  `afb37873f790f9861b92d32f59bb3400db78b9b5b3e6c9cff4419cba1c23291d`.
  GitHub Pages mirror, live offline browser installation, consumer qualification,
  and report attachment all passed ([run 50242551987](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50242551987), 5/5).
- Added real **LabWired Xtensa-LX7** guest execution for `esp32s3` (`bw_halt`,
  `a10=42`) to [packs/xtensa/qualify-extensions.mjs](packs/xtensa/qualify-extensions.mjs)
  and [.github/workflows/retro-extensions.yml](.github/workflows/retro-extensions.yml)
  ([run 50178885305](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50178885305) PASSED).
- Published [CrispLLVM AArch64 + i386 0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/aarch64-i386-v0.1.0)
  ([release run 50252351912](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50252351912),
  following 3-browser offline qualification [run 50250958406](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50250958406)):
  `manifest.json` SHA-256
  `c7fca8f37bf045c3fdb3cab3abd4f8217733d9c32dbfbf1fbfc569379aa6718c`,
  `crispllvm-aarch64-i386-0.1.0.tar.gz` SHA-256
  `2f186f7d594ec632d99b516265f4658fa9de65c9f28210362c859c1c1bea1877`. Mirrored
  live on GitHub Pages ([run 50253284720](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50253284720),
  321 files, 113.0 MiB unpacked, live `manifest.json` SHA-256 verified bit-for-bit).
  Chromium `159.0.8154.6`, Firefox `159.0`, and WebKit `27.2` all passed **8/8
  byte-identical** offline from IndexedDB against native LLVM 23.1.7 with 0
  unexpected network requests across `aarch64-console` (Raspberry Pi 3/4/5) and
  `i386-console` (`-O0`/`-Os` × exit `42`/`48`).

## 2026-12-17 — v0.7.0 general release (13 targets)

- Published [CrispLLVM v0.7.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.7.0)
  from `75708d93306a8d4ea609b14f61cb7dca698fad30` ([main build 50006123155](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50006123155),
  [tag release 50073553589](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50073553589)),
  expanding the general browser pack from 5 to **13 targets** (`atmega2560-console`,
  `attiny85-console` with shift-and-add `__mulhi3`/`__mulsi3`, `rp2040-console`,
  `nrf51822-console`, `nrf52833-console`, `samd51-console`, `stm32f413-console`,
  and `esp32c3-console` alongside the original 5, ~100.5 MiB unpacked with zero
  new Wasm compiler binaries). Candidate manifest SHA-256:
  `fbfef3057034aaea768ab8a4ccbc8090e0119c361a407d307a6d69ce4b19d5f7`; published
  `manifest.json` SHA-256:
  `b053515d8124500581e3f23cafc5c886e5eca5ce1179b108bf980e0ec3c84ea3`;
  `crispllvm-wasm-minimal-0.7.0.tar.gz` SHA-256:
  `0e7e9ca400ef4ec57f69caf9ea9a608ef7602efcb441a82f5fd249b104a64f23`.
  GitHub Pages mirror, live offline browser installation, and consumer
  qualification all passed ([run 50145018826](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50145018826);
  consumer reports attached in [run 50140578329](https://github.com/CrispStrobe/CrispLLVM/actions/runs/50140578329)).

## 2026-12-16 — v0.6.2 general release and optional 0.1.1 maintenance releases

- Published [CrispLLVM v0.6.2](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.2)
  from `7f26e24e8d9531cb00bd3a92fadd194c66ab5224` ([main build 49731119617](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49731119617),
  [tag qualification 49808238748](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49808238748)),
  distributing atomic Cache Storage / IndexedDB activation (`#48`) and accurate
  retry-transfer accounting (`#45`). Candidate manifest SHA-256:
  `ad1034ff1f01c8560a0d5aa933bedc9f6e803795f6977b58e1859912a25550c3`; published
  `manifest.json` SHA-256:
  `ee5f8b34210a2b51d2ac4a3812f34c4cdf40fba01f467a401912913add3886e6`;
  `crispllvm-wasm-minimal-0.6.2.tar.gz` SHA-256:
  `980fde5968cf77b5ba859911a109a5b2e52f3baddabd1d923fcdceee95dbe5ae`.
- Qualified all three optional compiler families at `0.1.1` from `20746e6c6d2f776a5c64c6debe146b160961b7a1`
  across Chromium, Firefox, and WebKit offline with byte-identical native/browser
  outputs, registered their reviewed pins in [tests/consumers/optional-pages.mjs](tests/consumers/optional-pages.mjs)
  (`129fcc1`), and published:
  - [LLVM-MOS Eater 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.1)
    ([run 49818550510](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49818550510),
    `manifest.json` `c6f08f592ccad7195e88c31baf5f7583ca4c22f3887e7773520a6af02c927bae`).
  - [LLVM-Xtensa Classic ESP32 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.1)
    ([run 49818563880](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49818563880),
    `manifest.json` `b9a71ed635438d2fb0966c0f3462d26844090e30a62ddd19d2f3ae90720eec35`).
  - [LLVM-Z80 Bench and CP/M 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.1)
    ([run 49818557073](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49818557073),
    `manifest.json` `bba616b256ed51331108f0fc88f2e4aec15fb88acaf02c8f66d62e67ddfa03c4`).

## 2026-12-16 — NES-01a/b/c + RETRO-02 supplier qualification and NES-07 P2 scaffolding

- Extended the pinned `llvm-mos` (`a40207a3`) + `llvm-mos-sdk` (`327de902`)
  toolchain with a separate Ricoh 2A03 / NROM Mapper 0 target (`mos-nes-nrom-2a03`,
  proposed profile `nes-nrom`) under [packs/mos/nes/](packs/mos/nes/README.md),
  leaving the released Eater W65C02 pack (`mos-v0.1.0`) and its manifest
  completely untouched.
- Implemented strict iNES 2.0 + 150-opcode nondecimal Ricoh 2A03 NMOS validation
  ([image.mjs](packs/mos/nes/image.mjs), rejecting `SED` `0xF8`, all W65C02
  opcodes including `STP`/`WAI`/`BRA`/`STZ`, and illegal 6502X opcodes while
  validating symbol-bounded `__init_array`/`__fini_array` pointer tables),
  `EM_MOS` ELF32 + DWARF v2–v5 `.debug_line` real-filename decoding via
  `.debug_line_str`/`.debug_str` with digest-bound stale-map rejection and
  RETRO-02 query helpers ([debug.mjs](packs/mos/nes/debug.mjs)), in-process
  two-step `.S` preprocessing for Wasm Clang (`8c53354`), single-file adapter
  packaging ([package.mjs](packs/mos/nes/package.mjs)), release verification
  ([scripts/mos-nes-release.mjs](scripts/mos-nes-release.mjs)), Pages mirroring
  ([scripts/build-pages.mjs](scripts/build-pages.mjs)), and
  [docs/MOS-NES-RELEASE.md](docs/MOS-NES-RELEASE.md).
- **Native Linux x86-64 oracle passed** ([run 49731119540](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49731119540)):
  12/12 cases (`-O0`, `-Os`, `-Os -flto` × 16/32 KiB PRG-ROM × 42→48 original
  NMI/controller/tile fixture), direct `ld.lld` byte parity on `.nes` and
  `.nes.elf`, 4/4 `zp`/`ram`/`prg_rom`/`chr_rom` overflow refusals, Ricoh 2A03
  opcode validation, and DWARF v5 real-filename decoding.
- **Three-browser offline qualification passed** ([run 49720521042](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49720521042)):
  two independent `mos-wasm` tool builds (`a`/`b`, `diff -qr` identical),
  Chromium 12/12, Firefox 12/12, and WebKit 12/12 all compiled offline from
  IndexedDB byte-identical to native with zero unexpected network requests
  (`installedBytes: 71,085,132`). Live Node.js Wasm verification additionally
  confirmed mixed C + `.S` + `.inc` LTO compilation, `-O0 -g` DWARF v5
  `sourceLineToPc` (`main.c:25 -> 0x87fd`), and real Wasm `SED`/`STP` refusal.
- **NES-07 P2 scaffolding** landed in [packs/mos/nes/extensions.mjs](packs/mos/nes/extensions.mjs)
  (`nes-nrom-chrram`, `nes-mmc1`, `nes-mmc3`, PAL timing, bank-qualified source
  maps, explicit FDS refusal), all marked `unqualified-p2-gate`.
- **Remaining external gates:** `bw-board` NES-02 guest execution (enforced by
  `scripts/mos-nes-release.mjs prepare`) and Brickwright editor handoff.

## 2026-12-16 — AMIGA-06 M68k freestanding base-68000 pilot implementation

- Audited locked LLVM 23.1.7 (`6532c21545b74e8dbc62183785d397da73e2442e`) in
  [docs/M68K-AUDIT.md](docs/M68K-AUDIT.md): `M68k` is an experimental target
  (`-DLLVM_EXPERIMENTAL_TARGETS_TO_BUILD=M68k`) and `lld/ELF/Arch/M68k.cpp` is
  absent in LLVM 23.1.7.
- Implemented the freestanding base-MC68000 pilot under [packs/m68k/](packs/m68k/README.md):
  audited 27-file `compiler-rt` integer builtins lock ([inputs.json](packs/m68k/inputs.json)),
  big-endian `EM_68K` static linker with lazy transitive builtins resolution,
  `.debug_line` relocation, and `ET_EXEC` ELF32 emission ([linker.mjs](packs/m68k/linker.mjs)),
  base-68000 ISA validator ([isa.mjs](packs/m68k/isa.mjs)), digest-bound RETRO-02
  debug map ([debug.mjs](packs/m68k/debug.mjs)), compiler driver with explicit
  C++/HUNK/AmigaOS refusals ([compiler.mjs](packs/m68k/compiler.mjs)),
  LLVM 23.1.7-verified `.bss`-zeroing [crt0.S](packs/m68k/fixture/crt0.S),
  32/64-bit arithmetic & exact-width overflow fixture ([arith.c](packs/m68k/fixture/arith.c)),
  Clang-only Worker/adapter/package/browser harness, release verifier
  ([scripts/m68k-release.mjs](scripts/m68k-release.mjs)), Pages mirroring
  ([scripts/build-pages.mjs](scripts/build-pages.mjs)),
  [docs/M68K-RELEASE.md](docs/M68K-RELEASE.md), and manual CI workflows
  ([m68k.yml](.github/workflows/m68k.yml), [m68k-browser.yml](.github/workflows/m68k-browser.yml)).
- **Remaining gates:** native CI (`49815128547`) & two-slot browser CI
  (`m68k-browser.yml`), ACK Musashi/vAmiga guest execution, and RETRO-00 /
  ACK AMIGA-02 / AMIGA-03 freezes.

## 2026-12-13 — Development atomic storage activation

- Cache Storage previously deleted an active compiler before copying its
  replacement from staging. A failed copy or final record write could therefore
  erase a working installation. Current source writes a separate generation in
  the same cache and activates it with one record write. New readers accept the
  previous flat layout; a successful reinstall migrates it. Public installation
  records retain their existing fields.
- Failed staging or activation preserves the previous installation. Failures
  collecting retired data after activation keep the new installation active,
  with cleanup retried by the next writer. Rollback preserves the original
  error even when cleanup fails. IndexedDB now waits for request and transaction
  settlement and closes connections on failure paths. Reinstallation repairs
  damaged cache records without discarding unknown old data before activation;
  genuine storage read errors still propagate.
- The [Node storage controls](tests/consumers/install-storage.test.mjs) cover
  write failures, first-install rollback, cleanup failures, legacy migration,
  damaged-record recovery and cancellation during activation. The [browser controls](tests/browser/install-storage.mjs)
  inject native IndexedDB transaction failures and Cache Storage write failures
  against the generated adapter, verify exact retained member bytes, and check
  recovery and removal. Local Chromium passed both backends, including the
  existing [two-tab concurrency checks](tests/browser/concurrent-installs.mjs).
  The new storage suite is required by the general browser CI matrix.
- MOS qualification now follows its shared core, bundler, input lock, npm
  dependencies and notice files. This closes a trigger gap that previously
  skipped MOS when its embedded installer changed. Z80 and ESP32 already
  qualify shared core changes. All three optional browser workflows now also
  run on `main` when their compiler build inputs or workflow change, populating
  both independent cache slots for later PRs. Shared adapter-only changes keep
  their PR qualification without adding another main build. This addresses
  repeated cold builds caused by caches confined to earlier PR merge refs.
- These are source improvements awaiting a later qualified package release.
  General v0.6.1 and optional MOS/Z80/Xtensa 0.1.0 archives and manifest pins
  retain their original bytes.

## 2026-12-13 — v0.6.1 reliability release and live installation

- [Release request #46](https://github.com/CrispStrobe/CrispLLVM/pull/46)
  merged at `b24eb7894c6f839375475e428db086e9479abe9b`, selecting
  `3092ee5f34b8a6a2df91f9eff43df1aa3d7ce6c3` from the successful
  [main build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49119674804).
  The [tagging workflow](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49122636656)
  created `v0.6.1` at that exact qualified source revision.
  The [tag qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49122988131)
  passed after comparing both independent packages and running the
  Node/native and Chromium, Firefox and WebKit suites, then published
  [v0.6.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.1).
  All 16 downloaded qualification reports verified against the actual stable
  manifest pin. Adapter 0.8.0 remains the interface version, with the same
  five targets and buffered stdin.
- The general package now includes bounded transient manifest/member retries
  from [#42](https://github.com/CrispStrobe/CrispLLVM/pull/42), compiler Worker
  startup and queue recovery from [#43](https://github.com/CrispStrobe/CrispLLVM/pull/43),
  and WASI startup/output failure cleanup from [#44](https://github.com/CrispStrobe/CrispLLVM/pull/44).
  Retries preserve integrity checks, cancellation and staging rollback.
  The transfer-measurement correction in [#45](https://github.com/CrispStrobe/CrispLLVM/pull/45)
  merged separately and awaits a later qualified package release. v0.6.1 retains only the last Resource Timing
  entry per URL, so its transfer byte totals can omit earlier retry attempts.
  Its `downloadRetries` counter still records additional download attempts.
- The original CI manifest SHA-256 is `0f0ce83eefce924335e0bdbc4a823fed16fbd0759016c72dfaacc5a020475877`.
  Changing only its version projected the published manifest SHA-256
  `3165971c11cc11074bc7c68db43978ad981bf5d6e400a19de6e99c1dbb53da55`. The compiler archive SHA-256 is
  `67b42b0f7b1151ef65936c572721d9c8b9358fe3ef4592053cbe106125a03966`. Its 287 payload files total
  104,119,687 bytes installed, excluding the manifest.
- The [reviewed-candidate check](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49122379078/job/151106380506)
  installed all 287 files from the original main-build package in Chromium
  159.0.8154.6 and passed after offline reload with zero unexpected HTTP requests.
  The [candidate receipt](reports/general-0.6.1-candidate-chromium.json) records
  21 navigation and six buffered-stdin cases, libc++ exits 42/54, signature help
  and RV32 debug checks. It retains its CI version and candidate pin, separate
  from published-package evidence.
- The [public offline installation](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49124531260/job/151113624560)
  passed in Chromium 159.0.8154.6 after installing all 287 files from Pages
  and reloading offline with zero unexpected HTTP requests. The
  [original receipt](reports/pages-0.6.1-chromium.json) identifies source
  `pages`, version `0.6.1` and the stable manifest pin. It records 21 navigation
  and six buffered-stdin cases, libc++ exits 42/54, signature help and RV32
  debug checks. The directly fetched public manifest and index matched the
  stable pin; the separate optional-family public installations also passed.
- The [consumer qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49124531260/job/151113624861)
  passed for [CrispLib](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.1/crisplib.json),
  [CrispLogo](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.1/crisplogo.json),
  [CrispBASIC](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.1/crispbasic.json)
  and [CrispBASIC INPUT](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.1/crispbasic-input.json).
  The [attachment job](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49124531260/job/151115832692)
  completed successfully; all four verified reports are attached to the release.
  The [strict CrispLib receipt](reports/crisplib-0.6.1-strict.json) passed
  47 ordinary programs and nine enabled variants. WASI and RV32 each passed
  284 shared vectors before and after the header edit, returning 42 and 48.
  This strict receipt identifies source `3092ee5` and the stable manifest pin;
  it is retained separately from the ordinary 47-program release report.
  Historical receipts are preserved unchanged.
- These are general-package fixes. The independent MOS, Z80 and Xtensa 0.1.0
  archives retain their released adapters. Brickwright adoption and named
  native Safari, iOS and Android receipts remain separate acceptance work.

## 2026-12-13 — Development retry-transfer measurement correction

- [#45](https://github.com/CrispStrobe/CrispLLVM/pull/45) sums
  Resource Timing bytes across distinct download attempts while retaining
  the unique-URL `reportedFiles` count. Previously,
  a successful retry replaced the failed attempt's entry and understated
  transfer bytes. Duplicate callback/final-drain entries are counted once.
- [Three focused controls](https://github.com/CrispStrobe/CrispLLVM/blob/792e1215048beaad7b47ab57d76708e5990caacc/tests/consumers/install-download.test.mjs) cover
  retry totals, duplicate and pending entries, unrelated traffic, and unknown
  measurements when observation is empty or unsupported. All eight installer
  controls and the combined 68 installer/compiler/WASI lifecycle controls
  passed locally. The [full general qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49121653217),
  [Z80 qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49121653258)
  and [ESP32 qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49121653353)
  all passed at `792e1215048beaad7b47ab57d76708e5990caacc` before the merge at
  `435a0ae7b1ff46e77bdc47ed2d0c1a99bb2a96ef`. This merged source correction
  awaits a later qualified package release and is excluded from v0.6.1;
  existing package bytes and pins remain unchanged.

## 2026-12-13 — Development reliability fixes and integration controls

- [#44](https://github.com/CrispStrobe/CrispLLVM/pull/44) fixes WASI run startup,
  message-transfer and output-callback failures in the [run handle](packages/runner/wasi-worker.mjs).
  Each failure settles the result and releases the Worker, Blob URL and
  watchdog. [29 regressions](tests/consumers/wasi-lifecycle.test.mjs) cover the
  source host and generated adapter. [Full general qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49104972368)
  passed before the merge at `43923ce`.
- [#43](https://github.com/CrispStrobe/CrispLLVM/pull/43) fixes pending compiler
  capability and job promises when Worker startup, cancellation, disposal or
  request transfer fails. [The host](packages/worker/llvm-host.mjs) preserves
  queued jobs and newer Workers, including cancellation while formatting an
  unprintable exception. Its [31 regressions](tests/consumers/compiler-lifecycle.test.mjs)
  and [full general qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49106480438)
  passed at `53ea8b5`. See the [integration checks on #43](https://github.com/CrispStrobe/CrispLLVM/pull/43/checks)
  for qualification together with the installer and WASI fixes.
- [#42](https://github.com/CrispStrobe/CrispLLVM/pull/42) adds at most two retries
  for transient manifest/member download failures while preserving aborts,
  integrity checks and staged rollback. [Five installer controls](tests/consumers/install-download.test.mjs)
  exercise these paths. Its earlier [general](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49097754979)
  and [Z80](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49097755004)
  qualifications passed. The ESP32 native and browser checks passed, but the
  final installation harness compared the changed development manifest with
  the published pin. The [candidate verifier](tests/consumers/xtensa-candidate.mjs)
  now checks the current recipe, independent tool checksums, native report and
  all three browser reports, then retains the independent native oracle and
  six reviewed image digests. [Six controls](tests/consumers/xtensa-candidate.test.mjs)
  cover the new mode; published-package pin checks remain strict. Updated
  head `e079e1f` passed the [general build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49117718910),
  [ESP32 candidate acceptance](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49117718945),
  [Z80 qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49117718938)
  and [published consumer replay](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49117718983)
  before the merge at `70686b7`.
- All three changes together passed all 110 consumer controls,
  adapter unit and release controls, and [36 real-Wasm host checks](tests/wasi-host.mjs)
  locally. The [checks on #43](https://github.com/CrispStrobe/CrispLLVM/pull/43/checks)
  gate integration of the combined source with current main.
  These are development changes: no package was released, and existing
  manifests and release pins remain unchanged. New package qualification and
  publication, editor adoption and named Safari/mobile receipts remain open.

## 2026-12-13 — v0.6.0 buffered input, host corrections and live installation

- [Release request #38](https://github.com/CrispStrobe/CrispLLVM/pull/38) selected
  `a20c9ed0c9c9f893c6511cc543c2ba888ac7b634` from successful
  [main build 49077885188](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49077885188).
  The [tag build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49085649128) published [v0.6.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.0)
  after comparing both packages and qualifying Node/native and Chromium,
  Firefox and WebKit. Adapter 0.8.0 remains the interface version.
- The 287 payload files total 104,110,800 bytes installed, excluding the
  manifest. The original CI manifest SHA-256 is
  `0147722f74c19772ea1b8107b0fe9e586e61ef6c2907850ff0c4d30e7485c80e`.
  Changing only its version projected the published manifest SHA-256
  `1f177f6fc6a17a175308e976eaf1784f8906a3076bf5bc171ed5bb60437a5383`.
  The compiler archive SHA-256 is `3bdd0e4f8da836e354171ad95108c56ea6f8d2dbfbe1835f76d9184ded1594d9`.
- Buffered stdin accepts UTF-8 text or raw bytes up to 1 MiB per run. The
  six-case fixture covers text, binary input, empty/default input, invalid
  type and size limit. Its 20,009-byte Wasm has SHA-256
  `6e0cb095756b7622bb431b73bc102dfe2d2e791945379cbe7c8054d2d5df49cf`;
  the native reference and hosted Clang emit identical bytes, and all three
  browser bundles execute it offline. Source and bundled-host regressions
  also cover the shared output byte cap, memory bounds, strict import
  admission and large random-byte requests.
- The [tagged strict CrispLib receipt](reports/crisplib-0.6.0-strict.json),
  retained from the tag build's `llvm-01-qualification` artifact, passed
  47 ordinary strict C89 programs and nine enabled variants, including
  fixed-point BMP280. WASI and RV32 each passed 284 shared vectors before
  and after the header edit, returning 42 and 48. Both targets located the
  invalid edit; the strict language and unused-variable/parameter controls
  also passed. Its package version, manifest pin and source revision bind
  it to v0.6.0. This extended receipt is separate from the 47-program
  default CrispLib report attached to the release.
- The [reviewed-candidate check](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49084956746/job/150988156798)
  installed the unchanged main-build package in Chromium 159.0.8154.6,
  closed both servers and reloaded offline. All six input cases, 21 navigation
  cases, C++20 outputs 42/54, signature help and RV32 debug information passed
  with zero unexpected HTTP requests. The [original candidate receipt](reports/general-0.6.0-candidate-chromium.json)
  retains `source: "main-build"` and the candidate pin; it is distinct from
  published-release evidence.
- [#39](https://github.com/CrispStrobe/CrispLLVM/pull/39) made subsequent offline
  checks use the verified published archive, preserving the original main
  artifact path before publication. The [released-archive receipt](reports/general-0.6.0-archive-chromium.json)
  passed the same offline suite with the stable manifest pin. Later replay
  therefore does not depend on expiring Actions artifacts.
- The [first post-deployment general install](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49092578993/job/151015494483)
  failed while fetching the 449-byte `resource/include/__float_header_macro.h`.
  Its cause remains undetermined; the three optional-family installations
  passed. [#40](https://github.com/CrispStrobe/CrispLLVM/pull/40) added bounded
  browser-network and installation-progress diagnostics plus a fresh public
  check in consumer CI. It added no automatic retry and changed no package bytes.
- The separate [fresh public installation](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49095164444/job/151020384750)
  verified the pinned v0.6.0 manifest, installed all 287 files and repeated
  the offline journeys in Chromium 159.0.8154.6 with zero unexpected HTTP
  requests. The [original public receipt](reports/pages-0.6.0-chromium.json)
  records `source: "pages"` and the stable pin. This explicit-version replay
  is distinct from the original failed post-deployment job. The verifier
  derives inventory, worker identity and optional navigation/input checks
  from the exact reviewed manifest.
- The separate [consumer qualification job](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49092578993/job/151015494707)
  verified four reports, attached by the [publication job](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49092578993/job/151023313360):
  [CrispLib](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.0/crisplib.json)
  passed 47 programs; [CrispLogo](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.0/crisplogo.json)
  matched 15 terminating native programs; [CrispBASIC](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.0/crispbasic.json)
  retained 1,270 exact matches, one expected runtime refusal, 50 exporter
  refusals and one historical input skip. The separate required
  [CrispBASIC INPUT receipt](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.0/crispbasic-input.json)
  passed the interpreter transcript, changed input, early EOF, changed source
  and located exporter diagnostic. Complete and resumed uploads require all
  four reports bound to the verified release manifest.
- This completes the supplier release and public offline acceptance for
  LLVM-12 buffered input and the WASI host corrections, with LLVM-08b input
  evidence. Editor adoption and named native Safari, iOS and Android receipts
  remain separate. The independently released MOS, Z80 and ESP32 packages
  retain their own versions and acceptance scope.

## 2026-12-13 — Classic ESP32 0.1.0 publication and live installation

- [#34](https://github.com/CrispStrobe/CrispLLVM/pull/34) preserved the qualified source commit
  `6245a6076b4e19aa4e1231c4d106e4ee56185fb3` in main's ancestry.
  The separate [release request #37](https://github.com/CrispStrobe/CrispLLVM/pull/37) published
  [xtensa-v0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.0).
  The [publication workflow](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49075884248)
  verified the distribution, tagged the qualified commit, downloaded the four
  published assets and required byte-for-byte agreement.
- The compiler archive is 25,362,115 bytes, SHA-256
  `ec5898b6e1b1e94c274ffb95285d3a90fd6cc898b48e41e2c5acb0ead74ec677`.
  Its 15 payload files total 69,820,875 bytes installed; the manifest pin is
  `fb1e4d6aef30ab5901f531fc08f7f1c281e7807d44b9acbe9ac7c7ec167196ec`.
  The evidence archive SHA-256 is
  `69aa3b80ba52f582b6175f7bb86caaf5c000e0e77f2716c98522d06b6450da5a`.
  The verified five-report evidence digest remains
  `efc7622bbf85ccf09bf028268f8f34d1409df4e423db2405d57e3a4975a555b8`.
- [Hosted qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49029999497)
  matched two independent toolchains, then six native comparisons in each of
  Chromium 159.0.8154.6, Firefox 159.0 and WebKit 27.2. The separate Chromium
  candidate-install receipt matched all six complete hosted ELFs, native CPU
  observations and three located C-error recoveries. Every journey reloaded
  offline with zero unexpected HTTP requests.
- During integration, the pinned Espressif native archive and both LabWired
  files were downloaded and hash-verified. The unmodified native qualifier
  rebuilt and booted all six programs; its report matched the hosted
  `native.json` byte for byte, SHA-256
  `06e4f42e33c6f6961cdf939ef4d994d2aef1b67b6b10ebf7b58bf84bcba1788b`.
  The saved native ELF matched `ad03a95a88155608b3580801158d8647e6be85889d82dfd5e9a9c034fcbd707f`.
  No LLVM source build was needed. Local verification passed 42 ESP32 controls
  and a separate 78-check integration suite.
- The [Pages deployment and live check](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49076684312/job/150964085855)
  verified the independent Xtensa index and manifest, installed all 15 files
  in Chromium and reloaded offline. Six compiled images matched the reviewed
  hosted digests and native simulator observations; the three C-error/recovery
  checks passed with zero unexpected HTTP requests. Header edits changed
  UART0 output and the return value from 42 to 48 at `-O0`, `-Os` and `-O2`.
  The [original live receipt](reports/xtensa-0.1.0-pages-chromium.json) is
  retained alongside the source so this evidence survives artifact expiry.
- This completes supplier publication and live-install acceptance for the
  classic ESP32 simulator profile. Brickwright adoption, physical hardware,
  SDK support and named Safari/mobile runs remain separate. The merged WASI
  host fixes and buffered-input evidence still await a new general release.

## 2026-12-12 — Classic ESP32 0.1.0 candidate and deployment check

- The [stable recipe](packs/xtensa/package.mjs) embeds version `0.1.0` and
  includes the shared installer fixes. The 15 payload files total 69,820,875
  bytes, with manifest SHA-256
  `fb1e4d6aef30ab5901f531fc08f7f1c281e7807d44b9acbe9ac7c7ec167196ec`.
  The original independent hosted tool directories matched each other and
  their recorded checksums. No LLVM source build ran locally.
- [Local evidence](reports/xtensa-0.1.0-local.json) records six native-matched
  compiler results and six further consumer boots in each of Chromium
  158.0.8127.0, Firefox 159.0 and WebKit 27.2: 36 ESP32 boots in total.
  Every run reloaded offline with zero unexpected HTTP requests. All six
  complete hosted ELFs agree across both journeys and all three engines.
  The native fixture and reference are unchanged from
  [run 49008516394](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49008516394).
- The [consumer check](tests/consumers/README.md#classic-esp32-010-and-mirror)
  pins the native report independently of the compiler package. It compares
  full hosted ELF hashes and boots the images on verified LabWired, checking
  loaded memory, symbols, relocations, UART output, return values, signed
  products, execution steps and stack use. A located C error must leave the
  compiler usable for the next header edit at each optimization level.
- The browser workflow now retains a separate candidate-install receipt.
  Pages runs the same check after the first ESP32 publication; missing or
  unreviewed deployment data then fails. Local controls passed: 42 ESP32
  compiler/package/simulator tests, 17 consumer test entries, 35 release/mirror
  tests, the general unit suite, input-lock lint and actionlint. Chromium
  also repeated the two MOS and four Z80 image checks successfully.
- [Hosted stable qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49029999497)
  passed at `6245a6076b4e19aa4e1231c4d106e4ee56185fb3`: two reproducible
  tool builds, six native-matched boots in each browser and the Chromium
  candidate-install journey. Downloaded artifacts matched GitHub's ZIP
  digests and passed the exact-package verifier again during integration.
  The hosted five-report evidence digest is
  `efc7622bbf85ccf09bf028268f8f34d1409df4e423db2405d57e3a4975a555b8`.
  A request-only release PR, publication and the live Pages receipt remain
  open. These checks do not establish editor, hardware or SDK acceptance.

## 2026-12-12 — WASI console host boundaries

- Corrected three reproduced host defects: UTF-8 output was counted as
  JavaScript characters, inherited property names passed the import gate,
  and random requests above WebCrypto's per-call limit threw. Capture now
  preserves a bounded byte prefix across both output streams, the import
  gate requires declared functions, and random filling uses bounded chunks.
- Invalid `fd_write` and `random_get` memory ranges return WASI `FAULT`;
  invalid output limits reject. Final decoded text is also delivered to
  the output callback, including an incomplete UTF-8 prefix at termination.
- Thirty-six small real-Wasm regressions passed against the source host
  and freshly bundled general adapter. The general unit suite, input-lock
  lint and whitespace checks passed. The standalone ESP32 adapter's digest
  is unchanged by the patch. [Hosted qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49034970856)
  passed, including Node/native and all three browser engines. General
  release publication remains pending.

## 2026-12-12 — Buffered-input release evidence

- The LLVM-08 release workflow derives required receipts from the verified
  release manifest. A buffered-stdin package requires the real exported
  CrispBASIC INPUT fixture as a fourth companion report. Complete and resumed
  uploads validate its exact transcripts, source/exporter identity, artifact
  relationships, EOF failure and located diagnostic before attachment.
- Twelve compiler-free test groups cover receipt tampering, unsupported
  capabilities and incomplete uploads. The full consumer control suite and
  retained v0.3.0, v0.4.0 and v0.5.0 report cohorts passed. The general unit
  suite, input-lock lint, actionlint and whitespace checks passed locally.
- A fresh replay of the actual [PR #27 package](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48982226125)
  (`bc4d7749b3b4c5e09ab2856c192eddfa8769f0a49c79a62a0193cdfb7528f0c0`)
  with the pinned exporter passed four INPUT runs and the source diagnostic.
  Its receipt matched the retained report byte for byte. The memory-constrained
  local replay used Node 24.24.0 with `--liftoff-only`; compiler and package
  bytes were unchanged. [Hosted integration](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49034812886)
  and the [published-consumer replay](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49034812850)
  passed. General release publication remains pending.

## 2026-12-12 — Classic ESP32 release controls

- [The release verifier](scripts/xtensa-release.mjs) reconstructs the exact
  package recipe, checks its complete inventory and tool digests, and binds
  all six native results to Chromium, Firefox and WebKit. It rejects
  contradictory ELF hashes, changed execution, missing offline/lifecycle
  controls, altered payloads, links and source-recipe drift.
- The real artifacts from [run 49008516394](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49008516394)
  passed inspection in the source-matching `7afe4c2` checkout. The development
  manifest remained `f58eaecbe9817952e6fc533286c3eb47b416061179b6ae39cf2efd9dbe9153d6`;
  the five-report evidence digest is
  `29db5b1b72ed1a1c75f5a9fa07718aa374b9f8911da1c727edaa559d4248493a`.
  The current checkout correctly refused that older adapter after the
  shared installer changed. Both downloaded artifact ZIPs matched GitHub's
  recorded SHA-256 digests before this replay.
- [The publication workflow](.github/workflows/xtensa-release.yml) requires
  a separate request for a stable, source-matching candidate and a completed
  successful ESP32 browser run. It produces deterministic package and evidence
  archives, verifies published assets on retries and refreshes the independent
  Xtensa mirror index. The development package cannot be relabeled as stable.
- Local checks passed: 11 release-control tests, 24 mirror tests, the general
  unit suite, input-lock lint and workflow validation. Hosted checks are
  tracked on the implementation PR. [Stable qualification and live Pages
  installation](docs/XTENSA-RELEASE.md#publish-and-verify-the-mirror) remain
  open; no ESP32 version was published by this change.

## 2026-12-12 — Classic ESP32 browser compiler

- [#31](https://github.com/CrispStrobe/CrispLLVM/pull/31) merged the
  Espressif Clang/LLD WebAssembly build, standalone adapter and offline
  comparison. Both independent tool builds in [run 49008516394](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49008516394)
  matched. The 15-file development package at `7afe4c2` has manifest
  SHA-256 `f58eaecbe9817952e6fc533286c3eb47b416061179b6ae39cf2efd9dbe9153d6`.
- Hosted Chromium 159, Firefox 159 and WebKit 27.2 each reproduced six
  native results at three optimization levels, with zero unexpected
  offline requests. The browser ELFs agree across engines. Loaded
  IRAM and DRAM, exported symbols, relocations, UART0 output and
  execution matched the Linux oracle. The browser ELFs contain
  88 additional bytes of non-loaded metadata.
- A local repeat with the downloaded toolchains, package and reports
  reproduced the complete package, native report and all image and
  execution results. The combined source tree with the installer
  change from [#25](https://github.com/CrispStrobe/CrispLLVM/pull/25)
  passed again in all three browsers and carries a separate package
  pin. The [general PR build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49008516125)
  passed. The compiler remains a development profile pending a separate
  release and downstream admission.

## 2026-12-12 — Z80 0.1.0 publication and offline checks

- [#29](https://github.com/CrispStrobe/CrispLLVM/pull/29) published
  [z80-v0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.0)
  from `c05add21775c26c0e800cdce02c52b82086c824f`. The
  [publication run](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49015366654)
  passed. The tag and all five downloaded assets were independently
  checked against the reviewed request and distribution. The compiler
  archive is 25,285,426 bytes, SHA-256
  `2f688a7fc03e8edb8763f4ec2785760b075385118b52fbe63f67f4d77d815641`.
- The [Pages deployment](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49015830176)
  added the independent Z80 index. Its manifest matched the release
  byte for byte. A local Chromium 158 run of [#32](https://github.com/CrispStrobe/CrispLLVM/pull/32)
  installed all 18 files from Pages and reloaded offline. Four
  compiled images matched the native digests and ran on the bench
  and CP/M machines. Both header edits changed 42 to 48. The test
  observed zero unexpected HTTP requests.
  The merged [hosted post-deployment job](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49019731022/job/150790555258)
  subsequently passed the general, MOS and Z80 live installation checks.
- [#25](https://github.com/CrispStrobe/CrispLLVM/pull/25) serializes installs
  and removals across tabs and checks cancellation before activation.
  It merged after Z80 publication. The existing releases keep their
  original adapters. A combined local tree passed all 25 cross-tab
  scenarios on Chromium 158, Firefox 159 and WebKit 27.2, plus the full
  MOS and Z80 browser suites and the ESP32 development comparison.
- [#28](https://github.com/CrispStrobe/CrispLLVM/pull/28) added paired
  browser receipt validation with 44 controls. Its [full build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49007397083)
  passed. Native Safari, iOS and Android still require operator runs.
- [#30](https://github.com/CrispStrobe/CrispLLVM/pull/30) replayed the
  published v0.5.0 supplier reports and strict CrispLib tests. Both the
  [consumer checks](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49007678597)
  and [general build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49007678569) passed.

## 2026-12-12 — [v0.5.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.5.0) and optional targets

- [Main](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48941474097) and
  [tag qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48996433719)
  built `48205f5`. The tag build reproduced all 287 files. All 16 reports
  passed, including 21 navigation cases in Node and each browser.
  [Pages and LLVM-08](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49001589525)
  verified the release and attached all three supplier reports. The
  published manifest and Pages copy both hash to
  `fc261c0e8d072383a44f36f4546d7dc2ebad50509c8dcb08767c724a9d9d90ff`.
  The 287 payload files total 104,096,725 bytes installed. The compiler archive
  SHA-256 is `6ecc1013a1084575197f3b67cc7b0c275ed01470fda46c34c86386144e4497df`.
- The [Z80 comparison](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48969927323)
  at `c05add2` matched two tool builds and 42 browser outputs across
  Chromium, Firefox and WebKit. The independent [ESP32 native reference](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48974423351)
  booted six Xtensa images on LabWired and checked 146 retained relocations.
- [#26](https://github.com/CrispStrobe/CrispLLVM/pull/26) added strict C89 and shared
  WASI/RV32 checks. [#27](https://github.com/CrispStrobe/CrispLLVM/pull/27)
  added buffered input and exercised the skipped CrispBASIC fixture on
  the development runner. The v0.5.0 report keeps the historical skip.
  The [local strict CrispLib comparison](tests/consumers/README.md#local-comparison-on-2026-12-12)
  passed 56 WASI programs and 284 shared vectors on both WASI and RV32,
  before and after the header edit, with located failure diagnostics.

## 2026-12-12 — First standalone LLVM-MOS release

- [#10](https://github.com/CrispStrobe/CrispLLVM/pull/10) merged the browser compiler and project API.
  [#18](https://github.com/CrispStrobe/CrispLLVM/pull/18) published [mos-v0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.0)
  from `0a0f167`. The [publication run](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48938595856)
  checked two tool builds and the three browser reports.
- The [Pages deployment](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48939002925) preserved the v0.4.0
  manifest and added the [MOS mirror](https://crispstrobe.github.io/CrispLLVM/packs/mos/0.1.0/manifest.json).
  All 48 payloads matched the release. The archive is 25,888,012 bytes,
  SHA-256 `deb9d6ec0500054e4c8d62ab1601e9093571e20e3a75b45259fe646d8b056274`.
- [Brickwright #2680](https://github.com/CrispStrobe/brickwright/pull/2680) combines the general compiler
  and the source navigation changes. [#2684](https://github.com/CrispStrobe/brickwright/pull/2684) adds the separate W65C02
  pack. [The Chromium consumer](https://github.com/CrispStrobe/brickwright/actions/runs/48939993913)
  installed the published compiler and ran three builds offline. They
  printed `42`, `48` and `54` and restored both stacks. Each run stopped
  at a breakpoint, stepped an instruction and halted on STP.

## 2026-12-12 — Development adapter 0.8.0 and independent targets

- [#13](https://github.com/CrispStrobe/CrispLLVM/pull/13) adds type, declaration
  and definition queries. [#14](https://github.com/CrispStrobe/CrispLLVM/pull/14)
  propagates failed WebAssembly startup as a tool initialization diagnostic.
  [#15](https://github.com/CrispStrobe/CrispLLVM/pull/15) lets an operator open
  a browser on loopback. All three are on main at `d313b16`. The published
  v0.4.0 adapter remains 0.7.0.
- [LLVM-09c](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48935429115)
  reproduced the six Eater ROMs on Chromium 159, Firefox 159 and WebKit 27.2.
  Each also booted one-unit and three-unit programs with the single-file
  adapter. The separate candidate at `0a0f167` contains 48 payloads totaling
  70,966,457 bytes. Its manifest SHA-256 is
  `f8842385e87fbf3ed7e65cd7c33cf53e58a7a6b2cc2ce824bb704c912679d93c`.
- [LLVM-10](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48935592314)
  at `2e777f3` used LLVM-Z80 23.1.6-r1 on Linux. Six bench ROMs and six
  CP/M commands exercised three optimization levels. The command processor
  loaded and ran the COM files 24 times from disk, including error cases.

## 2026-12-11 — [v0.4.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.4.0)

- [#8](https://github.com/CrispStrobe/CrispLLVM/pull/8) and [#9](https://github.com/CrispStrobe/CrispLLVM/pull/9) merged at `f5de9d8` and `e0f6f4d`.
  The [main run](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48857514162) reproduced the manifest
  and all 286 members. [#11](https://github.com/CrispStrobe/CrispLLVM/pull/11) requested this exact revision.
  Its WebKit job passed on repeat after one warm LLD startup timed out.
- The [tag build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48861535264) passed 152 Node/native,
  67 Chromium, 67 Firefox and 52 WebKit checks. Both clean packages agreed.
  Docker Hub failed to supply the pinned image to one runner on the first attempt.
  The failed job was repeated at the same tag.
  The five targets use adapter 0.7.0, including signature help, RV32 debug
  builds and the opt-in WASI C++ standard library.
- Manifest SHA-256 `a923bbc6d0b2973dea97632080d31050e5ca03d1e05309c1741fc7869ec08987`.
  Pack archive SHA-256 `0a357e6bd6488ea2013c7b6df12808af6a89a50ecbf00e6fbe99ad51e72dbcd2`.
- Downloaded all 286 mirrored members with CORS and verified each length
  and SHA-256. The [post-deployment WebKit 27.2 receipt](reports/pages-0.4.0-webkit.json)
  comes from a separate local Linux run of [the browser test](tests/consumers/verify-pages.mjs)
  against the live site after the [Pages deployment](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48873154920).
  After a page reload, the compiler started offline, sorted two different lists
  with libc++, returned 42 and 54, selected `int factor` and produced an RV32
  line table with zero HTTP requests. Two local repeats lost their WebKit page
  before the successful run after freeing memory. Native Safari remains open.
  Cross-origin resource timing did not report transfer byte counts.
- [#12](https://github.com/CrispStrobe/CrispLLVM/pull/12) pins the [Pages and consumer run](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48873154920)
  to the selected release. The attached [CrispLib report](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.4.0/crisplib.json)
  passed 47 checks. [CrispLogo](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.4.0/crisplogo.json)
  matched 15 terminating programs. [CrispBASIC](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.4.0/crispbasic.json)
  matched 1,270 cases.
- The [native MOS run](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48857514253) verified six
  W65C02 ROMs. MOS stays independent of this release.

## 2026-12-10 — LLVM-00…03 qualified (CI run 48534236180, evidence recorded in 83f58ff)

Evidence: [run 48534236180](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48534236180),
artifacts `llvm-01-qualification` and `browser-{chromium,firefox,webkit}`.

- **LLVM-00:** every input resolves from an empty cache by digest; altered,
  truncated and missing inputs and a wrong lock digest are rejected (`selftest`);
  pinning lint over lock and workflows; per-file license allowlist with separate
  compiler / compiler-host / target-runtime inventories.
- **LLVM-01:** LLVM 23.1.7 (`6532c215`), unmodified, built natively (TableGen +
  reference Clang/LLD) and for `wasm32-unknown-emscripten` in the pinned
  `emscripten/emsdk:7.0.1-x64` container: `clang.wasm` 47.4 MB, `lld.wasm` 26.3 MB.
  Two clean builds in different directories are **bit-identical (49/49 files)**.
  The two-file fixture returns 42, 48 after the header edit, at -O0 and -O2;
  missing include, syntax error and undefined symbol are distinguished and carry
  no artifact — under Node and in a Chromium, Firefox and WebKit module Worker.
  The browser-hosted and native compilers emit **identical bytes** for all four
  fixture builds (now gated).
- **LLVM-02:** 100 alternating jobs isolated, Stop/timeout/crash recovery in a new
  Worker generation, all request limits, package-identity check, dispose — in all
  three engines.
- **LLVM-03:** IndexedDB (default) install with generation activation; interrupted
  install leaves nothing; offline reload; changed/truncated/missing members are
  named PackageErrors; reinstall repairs; remove — all three engines; Cache
  Storage backend in Chromium and Firefox. Budgets (CI runners, 4 vCPU):
  21.2 MiB brotli / 70.7 MiB installed; 139 MiB peak linear memory per tool;
  cached cold start + build p95 0.76 s (Chromium), 1.76 s (Firefox), ~1.3 s
  (WebKit); warm build p95 0.07–0.08 s; Stop immediate.
- Consumer bootstrap (`crispllvm-adapter.js` verified against a pinned manifest,
  imported from a Blob URL, consumer-named installation) passes in all three.

- 2026-12-10 — Repository created for LLVM-00/01 (not yet complete).

- 2026-12-10 — **v0.2.0 released** (tag run 48649645719, all jobs green; Pages
  `packs/0.2.0/`). Manifest `50b69d58694e0ccf34fcde072ac4ef4b1acdb563b2e4451dd6c9b55aecd4a669`, 276 files.
  - New targets: `riscv32-console` (LLVM-05), `atmega328p-console` (LLVM-07, with its own
    libgcc-convention 32-bit helpers) and `wasm32-wasi-console` (LLVM-12 slice 1).
  - Every node, native byte-identity and Chromium/Firefox/WebKit report PASS; reproducibility bit-identical.
  - Brickwright pins it on #2659. Its local browser journeys (LLVM-04/05/07/12/08b) PASS.
- 2026-12-11 — **PR #2 merged** (CI run 48670447485 green; release pending as v0.3.0).
  - `stm32f103-console` (LLVM-06) is qualified on LabWired.
  - `debug` builds (LLVM-14) are bound to LabWired's DWARF debugger.
  - `includeDirs`.
  - C++20 on the WASI console (LLVM-12 slice 2).
  - `operation: check|complete` (LLVM-13).
  - Adapter 0.5.0.
  - Supplier probes: CrispLib 47/47 (LLVM-08a) and CrispLogo 15/15 (LLVM-08c).

- 2026-12-11 — **v0.3.0 tagged** at `82cf6a6` by [run 48827919715](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48827919715).
  PR #4 checks a successful main build and ancestry before creating an annotated tag
  and dispatching the regular release pipeline. PR #5 adds LLVM-08 supplier probes
  against the published pack. Preflight on the original main CI package
  (`942457499664515833773fa2d3837c919a0b88fb24ea68550db2920f67e5b71b`)
  passed 47 CrispLib cases, 15 CrispLogo comparisons (GCC reference, one timeout)
  and 1,270 CrispBASIC anchors. The extra 33 BASIC matches come from selecting
  individual fixtures in arrays with mixed output formats.

- 2026-12-11 — [v0.3.0 released](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.3.0)
  from `82cf6a6` in [run 48828459498](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48828459498).
  - Manifest SHA-256 `527242d220700e02f58b95ba425cb378f1c2f15462532cc967e7326d32dddc4b`.
    Archive SHA-256 `3ab650630c264152d81c7bb1c9070872caea7ec045bee473a86a854658793aa5`.
  - 281 members, five targets, adapter 0.5.0. All 15 reports passed.
    The published archive matched the two clean builds, including the manifest.
- 2026-12-11 — [PR #6](https://github.com/CrispStrobe/CrispLLVM/pull/6) merged as `93eb86e`.
  - Adapter 0.6.0 adds RV32 DWARF at `-O0` and signature help. The STM32 test
    now verifies both frames after the callee prologue with distinct arguments.
  - [Run 48830021817](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48830021817)
    passed all 131 Node/native and 183 browser checks. Both build artifacts
    matched. The release gate now checks the bytes and report identities.

- 2026-12-11 — [PR #8](https://github.com/CrispStrobe/CrispLLVM/pull/8) adds
  the static libc++ and libc++abi profile for the WASI console to development
  adapter 0.7.0. The language-only default and the released pack are unchanged.
  [Run 48847066389](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48847066389)
  passed all 338 checks and reproduced all 286 package members. The 21 new
  Node checks include native Wasm identity and Linux libc++ execution.
  Each browser also ran the same program with the pack server offline.
  See [the WASI libc++ profile](PLAN.md#wasi-libc-profile-in-v040) for measurements.
