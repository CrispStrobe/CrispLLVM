# CrispLLVM plan

Active supplier queue. Task IDs, scope and acceptance criteria come from the
[programme roadmap](https://github.com/CrispStrobe/brickwright/blob/07b88283bbc76ffdd3e9e2fe0c53dedc118d0047/docs/LLVM-WASM-ROADMAP.md);
this file tracks supplier status only and does not restate the criteria.
Finished tasks move to [HISTORY.md](HISTORY.md) with their evidence.

## Checkpoint 2026-12-11 — start here

**Branch audit.** The tips of `llvm-05-rv32`, `llvm-06-stm32` and
`checkpoint-2026-12-11` are ancestors of `82cf6a6` via PRs #1, #2 and #3.
PRs #4 and #5 added the release request and follow-up consumer verification.
Neither changes the compiler shipped by v0.3.0.

- **v0.1.0** (wasm32 freestanding C) and **v0.2.0** are released, each with a Pages mirror at `https://crispstrobe.github.io/CrispLLVM/packs/<version>/` (CORS).
  - v0.2.0 adds `riscv32-console`, `atmega328p-console` and `wasm32-wasi-console`. Manifest sha256 `50b69d58694e0ccf34fcde072ac4ef4b1acdb563b2e4451dd6c9b55aecd4a669`, 276 files, all reports PASS.
- **PR #2 merged** (CI green on its first full ARM build):
  - the `stm32f103-console` target (LabWired);
  - request fields `debug`, `includeDirs` and `operation` (`check`/`complete`);
  - `.cpp`/`.cc` units on `wasm32-wasi-console`;
  - adapter **0.5.0**;
  - consumer probes for CrispLib and CrispLogo.
- **v0.3.0** was released from `82cf6a67c9885cd13ddd1b2164d5f384c9c69dba`.
  The [main run](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48728361365)
  passed all 15 reports. Both complete packages matched (281 files and the manifest).
  Track [publication](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48828459498)
  and [consumer reports](https://github.com/CrispStrobe/CrispLLVM/actions/workflows/consumer-evidence.yml)
  separately. The verified release manifest SHA-256 is
  `527242d220700e02f58b95ba425cb378f1c2f15462532cc967e7326d32dddc4b`.
  The Pages workflow compares the mirror with this pin before attaching consumer reports.
- Adapter 0.6.0 adds T3 and T4. [PR #8](https://github.com/CrispStrobe/CrispLLVM/pull/8)
  adds opt-in libc++ in development adapter 0.7.0. Neither is in v0.3.0.
- **Brickwright** draft stack #2649 → #2659 → #2660 → #2661 → #2662 →
  [#2674](https://github.com/CrispStrobe/brickwright/pull/2674). The final
  draft pins v0.3.0. The [consumer run](https://github.com/CrispStrobe/brickwright/actions/runs/48848358478)
  covers syntax checks, Unicode error positions, completion and the STM32
  debugger through Chromium and LabWired. No 0.7.0 pack is pinned there.

**How to verify state:**
- `gh run list -R CrispStrobe/CrispLLVM --limit 5`
- `gh release list -R CrispStrobe/CrispLLVM`
- `curl -sI https://crispstrobe.github.io/CrispLLVM/packs/0.3.0/manifest.json`

**Working rules that cost time to learn:**
- **Never build LLVM on the VPS.** CI builds it (native ~1 h, each wasm build ~1 h; the queue is starved). For a local repeat, unpack both `native.tar` and `pkg-a.tar` in the same directory. The second adds the C++ sysroot under `native-out`. With host clang++ and libc++ available, run `node tests/node-qualify.mjs pkg --native native-out`.
- **Cache scope:** a tag run can read only `main`'s caches. Tag **after** a green `main` push run of the same commit, or the tag run rebuilds everything (v0.2.0 lost about 2 h this way).
- **Don't cancel duplicate runs** if one of them is the `main` push run: it is the one that saves the cache.
- **Run browser suites one at a time locally.** Concurrent runs produce fake timeouts. Browsers: `PLAYWRIGHT_BROWSERS_PATH=/mnt/volume1/tmp/claude-1000/pw-browsers`.
- **Git author:** use the repo-local `CrispStrobe <cze+github@mailbox.org>` (the global git author on this box is wrong).

### Next tasks (executable, in order)

| ID | Task | Definition of done |
| --- | --- | --- |
| **T1** | Published the [v0.3.0 release](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.3.0). Track [Pages](https://github.com/CrispStrobe/CrispLLVM/actions/workflows/pages.yml) separately. | Downloaded all five assets and verified their hashes. Five targets, passing reports and bit-identical builds. Require the Pages manifest to match the published bytes. |
| **T2** | Check the [three supplier reports](tests/consumers/README.md) attached after Pages deployment. | Run on the released adapter. CrispLib 47/47, CrispLogo 15/15 plus the known loop timeout, CrispBASIC 1,270 matches plus one expected runtime refusal, no compile, link, run or comparison failures. Consumer admission belongs in the respective repos. |
| **T3** | RV32 DWARF at `-O0` qualified in PR #6. | Local checks pass with four loop hits, a step into `square`, relocation, signed locals and native byte identity. The test reader handles one DWARF 4 unit with signed 32-bit frame slots. |
| **T4** | Clang signature help qualified in PR #6. | `complete` returns `signatures` with the active parameter and its display range. Node covers C and C++ overloads. The browser bundle checks `int scale(int v)` across the Worker boundary. |
| **T5** | LLVM-12 slice 3 qualified on [PR #8](https://github.com/CrispStrobe/CrispLLVM/pull/8). Release and downstream adoption remain open. | `<vector>`, `<string>` and `<algorithm>` programs match a native libc++ reference byte for byte, including a multi-file build. Malformed source and link failures are located. Size and memory growth are recorded in this file. The profile states exactly what it supports (exceptions, RTTI, threads, filesystem). |
| **T6** | Checked on LLVM 23.1.7 with the pinned LabWired engine. Both frames are present. | The suite now checks the caller location and variables inside the callee. No missing-frame report is warranted on this pair. |
| **T7** | LLVM-03 receipts for native Safari/iOS and a mobile Chromium host (manual). | A named receipt per host (`reports/` format) for llvm01 + offline (IndexedDB). |
| T8 | LLVM-09…11 (MOS, Z80, Xtensa): separate source pins and builds, one at a time. | As in the roadmap, per pack. |

## Task status

| Task | Status | Notes |
| --- | --- | --- |
| **LLVM-00** inputs lock | done → HISTORY | |
| **LLVM-01** Clang + LLD for the browser | done → HISTORY | |
| **LLVM-02** worker API and lifecycle | done → HISTORY | [docs/WORKER-API.md](docs/WORKER-API.md) |
| **LLVM-03** offline package + measurements | done for Chromium, Firefox, WebKit (Playwright) → HISTORY | Native Safari and mobile hosts need their own named receipts. Harness moved to Playwright 1.65.1 after WebKit 18.2 (Playwright 1.49.1) trapped and corrupted JS state in ~1–2% of freshly started Workers; 150-sample stress on 1.65.1: WebKit 27.2 0 cold failures, Chromium 159 0/0, Firefox 0/0, every build byte-identical. Engine traps are retried once and reported (`engineRetries`). |
| LLVM-04 Brickwright route | draft stack through Brickwright #2674 | Consumes the release manifest pin and `crispllvm-adapter.js`. |
| **LLVM-05** RV32 console (supplier half) | released in v0.2.0 | RISCV backend in both builds; `riscv32-console` profile (rv32imac/ilp32, ELF32, `.text` 0x1000, stack 0x80000, ecall write/exit); target runtime built by the native reference Clang: `crt0.o`, `link.ld`, `bw_console.h`/`libbwconsole.a`, compiler-rt builtins (123 GENERIC + RV32 helpers). Fixture runs on bw-board's RiscV32Machine (poisoned RAM): calls, signed arithmetic, 64-bit division helper, initialized data, zeroed .bss, console output, exit 42/48. Qualified with LLVM 23 in the v0.2.0 release. |
| **LLVM-06** ARM / STM32F103 (supplier half) | merged to main (PR #2, CI green); ships in v0.3.0 — tagged (T1) | `stm32f103-console` profile: thumbv7m/cortex-m3, soft float; original vector table/reset/Default_Handler (`bw_fault`, IPSR\|0x100) and F103C8 link script (64 KiB flash at 0x08000000, 20 KiB SRAM, 2 KiB stack guard); USART1 on PA9 at 115200 from the 8 MHz reset clock, **enabling the RCC clock gates first** (LabWired models them); exit code = r0 at `bw_halt`. Builtins: compiler-rt arm EABI lists from the pinned CMakeLists. The runner is LabWired itself (locked harness input: the bw-board release Brickwright pins, sha256-verified), with bw-board's F103 catalog chip. Validated locally (Clang 18 on LabWired): fixture 42/48 at -O0/-O2, 120 32-bit vectors, 64-bit + soft-float double vectors, HardFault halts in `bw_fault`, undefined-symbol diagnostics — 8/8. |
| **LLVM-07** AVR / Uno (supplier half) | released in v0.2.0 | `atmega328p-console` profile: integer freestanding C, vectors at 0, USART0 9600 baud, exit via GPIOR0 + `bw_halt`, result also carries Intel HEX. **Runtime gate resolved in original code:** compiler-rt 23.1.7's generic `__divmodsi4`/`__udivmodsi4` have the C convention while Clang's AVR backend calls libgcc's register convention — linking them succeeded and silently computed wrong values (and clobbered caller registers; reproduced on avr8js). `bw_avr_arith.S` implements `__mulsi3`, `__udivmodsi4`, `__divmodsi4` in that convention, preserving all other registers; the generic C versions are excluded from the AVR archive. Validated locally (Clang 18, avr8js via HEX): fixture -O0/-Os/-O2 exit 42/48 with correct USART output, 120/120 32-bit multiply/divide/modulo vectors. Floating point is not qualified on AVR. |
| LLVM-09 MOS | [PR #9](https://github.com/CrispStrobe/CrispLLVM/pull/9) native reference | [Six W65C02 boots](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48842923337) on the Eater simulator, including LTO, both stack checks and three overflow refusals. Next build the browser-hosted compiler from its separate source pin and repeat the fixture offline. |
| LLVM-10/11 Z80 / Xtensa packs | open | Separate source pins and builds when started. |
| **LLVM-12** runtimes (slice 1: WASI console C) | slice 1 released in v0.2.0; slice 2 in v0.3.0, slice 3 qualified in PR #8 | `wasm32-wasi-console` profile: wasi-libc wasi-sdk-34 built from its locked commit (new Git input kind: commit + tree verified) by the native reference Clang, dlmalloc, static, given our compiler-rt wasm32 builtins (no download); linked as the Clang driver links wasm32-wasip1. `packages/runner/wasi-console.mjs` (also in the adapter bundle): argv/environ, stdout/stderr, empty stdin, proc_exit, clocks, random; no filesystem; refuses undeclared imports. Fixture: stdio/printf %f/%lld, malloc, qsort, snprintf, sqrt, stderr, exit 42/48. Validated locally (Clang 18, 7/7). setjmp/longjmp over Wasm exception handling (`-mllvm -wasm-enable-sjlj -mexception-handling`, `libsetjmp`), needed by CrispBASIC's error trapping; Clang 18's older sjlj lowering cannot use wasi-libc 34's `libsetjmp`, LLVM ≥ 19 can. **Slice 2, C++ on the WASI console**: `.cpp`/`.cc` units on `wasm32-wasi-console` compile as C++20 with `-fno-exceptions -fno-rtti -fno-threadsafe-statics` and link CrispLLVM's original `libcxxrt-lite.a` (2 KB: operator new/delete over malloc, exhaustion aborts; pure/deleted virtual traps); global constructors/destructors run via crt1-command/`__cxa_atexit`. `tests/wasi-cxx-cases.mjs`: a multi-file fixture (virtual dispatch, templates, lambdas, constexpr, global and local statics, new[]/delete[], a C unit via `extern "C"`) matches the native x86-64 clang++ reference byte for byte, exit 42/48 at -O0/-O2; `throw`, `dynamic_cast`, `<typeinfo>`, `<vector>` are located refusals; a pure virtual call traps (WebAssembly's call_indirect signature check fires before `__cxa_pure_virtual`); colliding object names and C++ on a C-only profile are refused. Validated locally with the CI's LLVM 23 native toolchain and runtime: 11/11. See T5 for the separate libc++ profile. |
| LLVM-08a CrispLib (supplier evidence) | pre-qualified locally | `tests/consumers/crisplib-cases.mjs <CrispLib> <pkgDir>` builds every C check of CrispLib (`tests/*-c/*.c`) with its core sources at the library's own paths (vendored inih/jsmn included; cores linked as CrispLib's recipes do, following `<crisp/*.h>` includes transitively) through a pack's `wasm32-wasi-console` profile — the hosted compiler itself, loaded in Node — and runs it on `wasi-console.mjs`. Needed the new request field `includeDirs` (`-I`, digest-recorded). Against the v0.2.0 candidate package (CI run 48622504699) and CrispLib 299575392106: **47/47 exit 0**, including the full Q8.8 domain (4,294,967,296 pairs) and every `combined.c` composition. Not covered: CrispLib's `-std=c89 -pedantic-errors -Werror` dialect gate (profiles take no warning flags) and the `-DCRISP_BMP280_FIXED32` variant; the first native profile needs a stdio shim. The qualifying run is CrispLib's. |
| LLVM-08c CrispLogo (supplier evidence) | pre-qualified locally | `tests/consumers/crisplogo-cases.mjs <CrispLogo> <logoc> <pkgDir>`: each compiler fixture and portable/compiler example -> CrispLogo's published standalone `logoc` (receipt 2026-12-05, ZIP and ELF sha256 checked) -> C99 -> the pack's `wasm32-wasi-console` profile (hosted compiler in Node), run in a worker thread with a 20 s limit, compared byte for byte (stdout, stderr, exit code) with CrispLogo's qualified native route (the same C, host Clang `-std=c99 -O2 -lm`). Against the v0.2.0 candidate (run 48622504699) and CrispLogo dec2508e6e8c: **15/15 match**, 6 of them error paths that exit 1 with positioned diagnostics (e.g. turtle programs without a drawing host); `occupied-loop.lgo` is skipped because it does not terminate natively either. Turtle output through host callbacks is not covered (it needs a drawing host, as in CrispLogo's own browser worker). The qualifying run is CrispLogo's. |
| LLVM-08b CrispBASIC (supplier evidence) | pre-qualified locally | `tests/consumers/crispbasic-cases.mjs` runs CrispBASIC's own case files (binary64 anchors) through its exporter (`wasm32-wasi`) and this profile. With an LLVM 24 stand-in and our from-source wasi-libc: **1237 match**, 1 is CrispBASIC's deliberate compiled-route refusal (`elseTailOracleRefusals`), 44 refused by its exporter for this target, 0 compile/link/run failures. The qualifying run is CrispBASIC's, against a released pack. |
| **LLVM-13** language service (supplier half) | merged, ships in v0.3.0 (adapter 0.5.0) | No separate clangd pack: the request field `operation` (`check` = `-fsyntax-only` diagnostics; `complete` = Clang's own `-code-completion-at` with macros) runs the pack's Clang with the target's real flags, include directories and runtime headers; results carry the source-state digest so stale ones can be dropped. `tests/analyze-cases.mjs` (in node-qualify): struct members, header functions with signatures and parameters, header macros, `riscv32-console` offering its runtime's `bw_puts`/`bw_putc`, wasi-libc's `snprintf` versus a located missing `<stdio.h>` on the freestanding profile, located `check` errors and a clean check, the offered call building for real, a new digest after a header edit, an out-of-unit position refused — 10/10 on the v0.2.0 candidate's hosted compiler. Measured in Node (warm, median of 5, wasi with stdio/stdlib/string): complete 148 ms, check 112 ms, build 218 ms; peak Wasm memory 147 MiB in all three (the same Clang instance). Adapter 0.6.0 adds signature help (T4). Adapter 0.8.0 adds bounded [hover and definition](docs/WORKER-API.md#source-navigation) with a 13-case shared Node and offline Worker suite. The Brickwright IDE-03 navigation binding remains open. |
| **LLVM-14** debug info (supplier half) | merged, STM32 in v0.3.0, RV32 in the next pack (T3) | Request `debug: true` (only targets declaring `debugInfo`; others refuse): `-g -fdebug-compilation-dir=/src`. First target `stm32f103-console` at -O0, bound to LabWired's own DWARF debugger (`source_line_to_pc`, breakpoints, `frame_variables`, `step_source_line`). Qualification: `fixtures/stm32/debug.c` binds `debug.c:10`, stops per iteration with `total`/`i` 0/1, 1/2, 5/3, 14/4, steps into `square()` with `x = 4`; the native -g build (runtime/resource dirs mapped) must be byte-identical including DWARF. Validated locally (Clang 18 + LabWired) 14/14. The earlier single-frame observation did not reproduce with the locked tools. Read the callee after its prologue on line 4. The `square(i + 10)` control checks distinct values for callee `x = 14` and caller `i = 4`, `total = 434`. |

## T5 — WASI libc++ development profile

[PR #8](https://github.com/CrispStrobe/CrispLLVM/pull/8) builds libc++ and
libc++abi against the existing WASI sysroot independently in both pack roots.
No new compiler source or binary download is required. Select
[`cxxLibrary: 'libc++'`](docs/WORKER-API.md#c-standard-library-on-wasi)
to use C++20 vectors, strings and algorithms. Exceptions, RTTI, threads,
filesystem, localization and iostreams are outside this profile.

The acceptance suite sorts and deduplicates strings across `.cpp` and `.cc`
units. A header edit changes the exit code from 42 to 48. At both `-O0` and
`-O2`, native Clang and hosted Clang must emit identical Wasm. A separate
Linux x86-64 executable using libc++ must agree on stdout, stderr and exit
status. The browser bundle test stops the pack server before creating the
Worker from IndexedDB. The release gate requires matching program digests
in all three browser reports.

[Run 48847066389](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48847066389)
passed 152 Node/native, 67 Chromium, 67 Firefox and 52 WebKit checks at
`f7cb172`. Both 286-member packs and manifests matched. The development
manifest SHA-256 is `0ac2869becd80978a799981518e1d0ce7319fdb793ceef8028c6618b67218bd2`.
This hash identifies that CI build only.

| Measurement | Bytes |
| --- | ---: |
| Five new members, Brotli quality 9 | 1,872,182 |
| Five new members, installed | 2,435,611 |
| Whole payload increase over [adapter 0.6.0](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48830021817), Brotli / installed | 1,874,769 / 2,448,061 |
| Complete payload, Brotli / installed | 29,688,567 / 104,056,555 |
| 1,689 headers after expansion / static archives | 12,726,126 / 713,246 |
| Peak tool linear memory for trivial C++ with either runtime and for the example at both optimization levels | 155,648,000 |
| Original example Wasm at `-O0` / `-O2` | 155,145 / 51,667 |

The payload totals exclude the manifest. See `size` in the offline reports
and `libcxx.measurements` in the Node report. Tool linear memory grew by
zero bytes in this test. The expanded headers, JavaScript heap and MEMFS
cost extra outside that measurement. All four builds imported only
`clock_time_get`, `fd_close`, `fd_fdstat_get`, `fd_seek`, `fd_write` and
`proc_exit` from `wasi_snapshot_preview1`. Consumer admission and publication
remain separate.

## Adapter 0.6.0 qualification

The compiled tools and runtimes from the green `82cf6a6` build were used to
assemble a local development pack with adapter 0.6.0. Node and native checks
passed 131/131, including the T6 frame controls. Chromium 158 passed 66/66 across the fixture, lifecycle, bundle
and both offline backends. One early IndexedDB run lost its renderer after
17 cold samples. The full repeat passed 20 cold and 20 warm samples on each
backend with identical output and zero compiler retries. The [PR #6 run](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48830021817)
passed 131 Node/native checks, 66 Chromium, 66 Firefox and 51 WebKit checks.
All 281 members and the manifests match across both clean builds.
The adapter changes are on main at `93eb86e`, after the v0.3.0 tag.

After v0.3.0, comparison fails on missing, extra, altered or different payloads
and manifest drift. Every required browser, Node and reproducibility report must
identify the same manifest before packaging a release.

## Reference-build evidence (not qualification)

Before our own build existed, the adapter and suites were run locally against the
published LLVM 20.1.2 build from `browsercc@0.1.1` (npm), assembled into an
ad-hoc package. This validates the adapter and the tests, not our compiler.

| Suite | Chromium 131 | Firefox 132 | WebKit 18.2 |
| --- | --- | --- | --- |
| llvm01 (42 → 48, -O0/-O2, three error journeys) | pass | pass | pass |
| lifecycle (LLVM-02) | pass | pass | pass |
| offline (LLVM-03), IndexedDB (default) | pass | pass | pass |
| offline (LLVM-03), Cache Storage | pass | pass | fail (engine drops entries) |
| bundle (consumer bootstrap) | pass | not run | not run |

**WebKit offline:** Playwright's Linux WebKit 18.2 keeps Cache Storage *names*
across a navigation but drops their *entries* (minimal probe, 2026-12-10). The
installer therefore gained an IndexedDB backend, now the default; with it the
full offline suite passes in WebKit (reference build). Two WebKit fixes came out
of that: the Worker closes its database connection once members are loaded, and
the loader settles all reads before reporting a damaged member (abandoned reads
in a terminated Worker kept a connection open and blocked removal). Firefox
stalled intermittently loading from storage on this loaded VPS before passing;
start-up is now bounded (`init-timeout`).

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
