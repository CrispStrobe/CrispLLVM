# CrispLLVM plan

Active supplier queue. Task IDs, scope and acceptance criteria come from the
[programme roadmap](https://github.com/CrispStrobe/brickwright/blob/b9dd9489a833d533db9f73be9894827d4a64917c/docs/LLVM-WASM-ROADMAP.md);
this file tracks supplier status only and does not restate the criteria.
Finished tasks move to [HISTORY.md](HISTORY.md) with their evidence.

## Current releases

[v0.5.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.5.0) ships adapter 0.8.0 from
`48205f55395781db45ad6d8fa37dd7f240ba590b`. The [combined main build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48941474097)
and [tag build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48996433719) both passed. The public
[manifest](https://crispstrobe.github.io/CrispLLVM/packs/0.5.0/manifest.json)
SHA-256 is `fc261c0e8d072383a44f36f4546d7dc2ebad50509c8dcb08767c724a9d9d90ff`.
Use the release hash for installations. CI manifests carry a different version.
The [Pages run](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49001589525) checks the published bytes and
[three consumer reports](tests/consumers/README.md).

[LLVM-MOS 0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.0) has its own
[manifest](https://crispstrobe.github.io/CrispLLVM/packs/mos/0.1.0/manifest.json), install location and
[archive verification instructions](README.md#eater-w65c02-with-llvm-mos-010).
The Eater simulator uses a fixed memory map. [Brickwright #2684](https://github.com/CrispStrobe/brickwright/pull/2684)
covers installation, compilation and the ROM handoff to the debugger.

[LLVM-Xtensa 0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.0)
ships the separate classic ESP32 simulator compiler from
`6245a6076b4e19aa4e1231c4d106e4ee56185fb3`. Its [stable qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49029999497),
[publication](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49075884248) and
[live Pages installation](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49076684312/job/150964085855) passed.
The [manifest](https://crispstrobe.github.io/CrispLLVM/packs/xtensa/0.1.0/manifest.json)
SHA-256 is `fb1e4d6aef30ab5901f531fc08f7f1c281e7807d44b9acbe9ac7c7ec167196ec`.
See the [download and installation guide](README.md#classic-esp32-with-llvm-xtensa-010).
Editor adoption, hardware and SDK acceptance remain separate.

Brickwright [#2680](https://github.com/CrispStrobe/brickwright/pull/2680)
[merged](https://github.com/CrispStrobe/brickwright/commit/b9dd9489a833d533db9f73be9894827d4a64917c) the general and MOS compilers, offline C++,
parameter help and RV32 and STM32 debugging. [#2681](https://github.com/CrispStrobe/brickwright/pull/2681)
binds source navigation behind the adapter version check. Run and save use
the active document. The companion files used by symbol queries are temporary.

**How to verify state**

- `gh run list -R CrispStrobe/CrispLLVM --limit 5`
- `gh release list -R CrispStrobe/CrispLLVM`
- `curl -sI https://crispstrobe.github.io/CrispLLVM/packs/0.5.0/manifest.json`

**Build and test notes**

- **Never build LLVM on the VPS.** CI builds it (native ~1 h, each wasm build ~1 h; the queue is starved). For a local repeat, unpack both `native.tar` and `pkg-a.tar` in the same directory. The second adds the C++ sysroot under `native-out`. With host clang++ and libc++ available, run `node tests/node-qualify.mjs pkg --native native-out`.
- **Cache scope:** a tag run can read only `main`'s caches. Tag **after** a green `main` push run of the same commit, or the tag run rebuilds everything (v0.2.0 lost about 2 h this way).
- **Don't cancel duplicate runs** if one of them is the `main` push run: it is the one that saves the cache.
- **Run browser suites one at a time locally.** Concurrent runs produce fake timeouts. Browsers: `PLAYWRIGHT_BROWSERS_PATH=/mnt/volume1/tmp/claude-1000/pw-browsers`.
- **Git author:** use the repo-local `CrispStrobe <cze+github@mailbox.org>` (the global git author on this box is wrong).

### Next acceptance work

| Area | Evidence needed |
| --- | --- |
| LLVM-10d | [Z80 0.1.0 published](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49015366654) and mirrored. A local Chromium install from Pages matched four native images offline; the [hosted post-deployment check](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49019731022/job/150790555258) also passed. Brickwright adoption remains separate. |
| LLVM-11 | [ESP32 0.1.0 published](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49075884248) and [installed from Pages offline](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49076684312/job/150964085855). Supplier release and live-install acceptance are complete for the classic ESP32 simulator. Brickwright adoption, hardware and SDK acceptance remain open. |
| LLVM-12 / LLVM-08b | Qualify and publish a new general package for buffered stdin and the merged WASI host corrections. The released package must pass the capability-selected CrispBASIC INPUT evidence; editor adoption remains separate. |
| LLVM-13 | Track [Brickwright’s published navigation check](https://github.com/CrispStrobe/brickwright/pull/2693) independently of its production compiler selection. |
| LLVM-03 | Collect named Safari, iOS and Android runs with the [manual harness](reports/README.md#llvm-03-device-runs) and check the pair with the [receipt verifier](reports/README.md#validate-a-receipt-pair). |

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
| LLVM-10 Z80 | Released separately as [z80-v0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.0) | [Archive and manifest pins](README.md#z80-bench-and-cpm-with-llvm-z80-010). Bench ROMs and CP/M commands passed the [native and three-browser comparison](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48969927323). Brickwright adoption remains open. |
| LLVM-11 Xtensa | Released separately as [xtensa-v0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.0); [live mirror verified](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49076684312/job/150964085855) | [Classic ESP32 compiler](README.md#classic-esp32-with-llvm-xtensa-010). Two independent tool builds and six native comparisons in each of three browsers passed [stable qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49029999497). Chromium installed the release and booted six images offline. Editor, hardware and SDK acceptance remain separate. |
| **LLVM-12** runtimes (slice 1: WASI console C) | slice 1 released in v0.2.0; slice 2 in v0.3.0, slice 3 in v0.4.0 | `wasm32-wasi-console` profile: wasi-libc wasi-sdk-34 built from its locked commit (new Git input kind: commit + tree verified) by the native reference Clang, dlmalloc, static, given our compiler-rt wasm32 builtins (no download); linked as the Clang driver links wasm32-wasip1. `packages/runner/wasi-console.mjs` (also in the adapter bundle): argv/environ, stdout/stderr, empty stdin through v0.5.0, proc_exit, clocks, random; no filesystem; refuses undeclared imports. Fixture: stdio/printf %f/%lld, malloc, qsort, snprintf, sqrt, stderr, exit 42/48. Validated locally (Clang 18, 7/7). setjmp/longjmp over Wasm exception handling (`-mllvm -wasm-enable-sjlj -mexception-handling`, `libsetjmp`), needed by CrispBASIC's error trapping; Clang 18's older sjlj lowering cannot use wasi-libc 34's `libsetjmp`, LLVM ≥ 19 can. **Slice 2, C++ on the WASI console**: `.cpp`/`.cc` units on `wasm32-wasi-console` compile as C++20 with `-fno-exceptions -fno-rtti -fno-threadsafe-statics` and link CrispLLVM's original `libcxxrt-lite.a` (2 KB: operator new/delete over malloc, exhaustion aborts; pure/deleted virtual traps); global constructors/destructors run via crt1-command/`__cxa_atexit`. `tests/wasi-cxx-cases.mjs`: a multi-file fixture (virtual dispatch, templates, lambdas, constexpr, global and local statics, new[]/delete[], a C unit via `extern "C"`) matches the native x86-64 clang++ reference byte for byte, exit 42/48 at -O0/-O2; `throw`, `dynamic_cast`, `<typeinfo>`, `<vector>` are located refusals; a pure virtual call traps (WebAssembly's call_indirect signature check fires before `__cxa_pure_virtual`); colliding object names and C++ on a C-only profile are refused. Validated locally with the CI's LLVM 23 native toolchain and runtime: 11/11. See T5 for the separate libc++ profile. |
| LLVM-08a CrispLib | v0.5.0 supplier evidence and [strict checks](tests/consumers/README.md#strict-c89-and-shared-vectors) | All 56 strict WASI programs passed on v0.5.0 locally, including fixed-point BMP280. WASI and RV32 each passed 284 vectors before and after the edit. [Hosted v0.4.0 replay](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48980457614). |
| LLVM-08b CrispBASIC | v0.5.0 supplier evidence | 1,270 exact matches, one expected runtime refusal, 50 exporter refusals and one input skip. |
| LLVM-08c CrispLogo | v0.5.0 supplier evidence | 15/15 terminating cases matched the native route. The native loop timeout and graphical turtle callbacks remain outside this comparison. |
| **LLVM-13** language service (supplier half) | syntax and completion in v0.3.0, signature help in v0.4.0, navigation in v0.5.0 | No separate clangd pack: the request field `operation` (`check` = `-fsyntax-only` diagnostics; `complete` = Clang's own `-code-completion-at` with macros) runs the pack's Clang with the target's real flags, include directories and runtime headers; results carry the source-state digest so stale ones can be dropped. `tests/analyze-cases.mjs` (in node-qualify): struct members, header functions with signatures and parameters, header macros, `riscv32-console` offering its runtime's `bw_puts`/`bw_putc`, wasi-libc's `snprintf` versus a located missing `<stdio.h>` on the freestanding profile, located `check` errors and a clean check, the offered call building for real, a new digest after a header edit, an out-of-unit position refused — 10/10 on the v0.2.0 candidate's hosted compiler. Measured in Node (warm, median of 5, wasi with stdio/stdlib/string): complete 148 ms, check 112 ms, build 218 ms; peak Wasm memory 147 MiB in all three (the same Clang instance). Signature help includes the active parameter and range. See the navigation and consumer work above. |
| **LLVM-14** debug info (supplier half) | merged, STM32 in v0.3.0, RV32 in v0.4.0 | Request `debug: true` (only targets declaring `debugInfo`; others refuse): `-g -fdebug-compilation-dir=/src`. First target `stm32f103-console` at -O0, bound to LabWired's own DWARF debugger (`source_line_to_pc`, breakpoints, `frame_variables`, `step_source_line`). Qualification: `fixtures/stm32/debug.c` binds `debug.c:10`, stops per iteration with `total`/`i` 0/1, 1/2, 5/3, 14/4, steps into `square()` with `x = 4`; the native -g build (runtime/resource dirs mapped) must be byte-identical including DWARF. Validated locally (Clang 18 + LabWired) 14/14. The earlier single-frame observation did not reproduce with the locked tools. Read the callee after its prologue on line 4. The `square(i + 10)` control checks distinct values for callee `x = 14` and caller `i = 4`, `total = 434`. |

## LLVM-12 and LLVM-08b · Buffered input in development

The v0.6.0 release request selects `a20c9ed0c9c9f893c6511cc543c2ba888ac7b634`
and [successful main build 49077885188](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49077885188).
Its downloaded two-build, native and three-browser reports pass the release
verifier; the actual CrispBASIC INPUT receipt passes its four-journey verifier.
The candidate manifest SHA-256 is
`0147722f74c19772ea1b8107b0fe9e586e61ef6c2907850ff0c4d30e7485c80e`.
Changing only its package version projects the v0.6.0 manifest SHA-256
`1f177f6fc6a17a175308e976eaf1784f8906a3076bf5bc171ed5bb60437a5383`.
The tag build, publication, live mirror check and four attached release
consumer receipts must pass before this release is complete.

The [WASI runner](docs/WORKER-API.md#buffered-standard-input) can read a
fixed buffer per run. The previous release results above still describe
empty stdin. Check the verified pack’s `stdin` capability before using
this option. The compiler protocol and the shared MOS and Z80 sources are
unchanged. Live terminal input and filesystem access remain outside scope.

[PR qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48982226125) covers a [vectored read program](tests/wasi-input-cases.mjs)
in Node and the bundled Chromium, Firefox and WebKit Workers. The
[CrispBASIC probe](tests/consumers/README.md#crispbasic-input) covers the
previously skipped program, edited input, edited source, premature EOF
and an exporter diagnostic. Release qualification requires identical
native and hosted Wasm plus all three browser reports for any package
advertising this capability. Publication and editor adoption are pending.

The development WASI host now counts captured output in guest bytes across
both streams, validates write/random memory ranges, chunks large random
requests and refuses inherited or non-function imports. The
[console contract](docs/WORKER-API.md#console-output-limits) and
[36 real-Wasm regressions](tests/wasi-host.mjs) cover these corrections in
the source host and generated general adapter. [Hosted package qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49034970856)
passed in Node/native and all three browser engines. General release
publication remains pending; the standalone ESP32 adapter is unchanged.

The [release evidence workflow](.github/workflows/consumer-evidence.yml) now
uses the verified manifest to require `crispbasic-input.json` alongside the
three historical consumer reports. It validates the four recorded input
journeys, exporter diagnostic and package/source identities before completion
or attachment, including resumed uploads. Local validation replayed the actual
INPUT package and all three historical release cohorts. [Hosted integration](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49034812886)
and the [published-consumer replay](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49034812850)
passed. The next general release remains a separate acceptance step.

## WASI libc++ profile in v0.4.0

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
`proc_exit` from `wasi_snapshot_preview1`. Each consumer retains its own adoption decision.

## Adapter 0.6.0 qualification

The compiled tools and runtimes from the green `82cf6a6` build were used to
assemble a local development pack with adapter 0.6.0. Node and native checks
passed 131/131, including the two-frame STM32 controls. Chromium 158 passed 66/66 across the fixture, lifecycle, bundle
and both offline backends. One early IndexedDB run lost its renderer after
17 cold samples. The full repeat passed 20 cold and 20 warm samples on each
backend with identical output and zero compiler retries. The [PR #6 run](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48830021817)
passed 131 Node/native checks, 66 Chromium, 66 Firefox and 51 WebKit checks.
All 281 members and the manifests match across both clean builds.
The adapter changes at `93eb86e` are included in v0.4.0.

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
