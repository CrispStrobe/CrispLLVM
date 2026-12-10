# CrispLLVM plan

Active supplier queue. Task IDs, scope and acceptance criteria come from the
[programme roadmap](https://github.com/CrispStrobe/brickwright/blob/07b88283bbc76ffdd3e9e2fe0c53dedc118d0047/docs/LLVM-WASM-ROADMAP.md);
this file tracks supplier status only and does not restate the criteria.
Finished tasks move to [HISTORY.md](HISTORY.md) with their evidence.

| Task | Status | Notes |
| --- | --- | --- |
| **LLVM-00** inputs lock | done → HISTORY | |
| **LLVM-01** Clang + LLD for the browser | done → HISTORY | |
| **LLVM-02** worker API and lifecycle | done → HISTORY | [docs/WORKER-API.md](docs/WORKER-API.md) |
| **LLVM-03** offline package + measurements | done for Chromium, Firefox, WebKit (Playwright) → HISTORY | Native Safari and mobile hosts need their own named receipts. Harness moved to Playwright 1.65.1 after WebKit 18.2 (Playwright 1.49.1) trapped and corrupted JS state in ~1–2% of freshly started Workers; 150-sample stress on 1.65.1: WebKit 27.2 0 cold failures, Chromium 159 0/0, Firefox 0/0, every build byte-identical. Engine traps are retried once and reported (`engineRetries`). |
| LLVM-04 Brickwright route | in progress (Brickwright `feat/llvm-04-c-wasm-route`) | Consumes the release manifest pin and `crispllvm-adapter.js`. |
| **LLVM-05** RV32 console (supplier half) | in progress (branch `llvm-05-rv32`) | RISCV backend in both builds; `riscv32-console` profile (rv32imac/ilp32, ELF32, `.text` 0x1000, stack 0x80000, ecall write/exit); target runtime built by the native reference Clang: `crt0.o`, `link.ld`, `bw_console.h`/`libbwconsole.a`, compiler-rt builtins (123 GENERIC + RV32 helpers). Fixture runs on bw-board's RiscV32Machine (poisoned RAM): calls, signed arithmetic, 64-bit division helper, initialized data, zeroed .bss, console output, exit 42/48. Validated locally with system Clang 18; CI with LLVM 23 pending. |
| LLVM-06 ARM / STM32F103 (supplier half) | open — needs a runner | Brickwright has no local C→simulator path for the F103 today: C is built by the hosted service, and only a user-loaded ELF/UF2 runs on LabWired (Cortex-M3, flash 0x08000000/64 KB, RAM 0x20000000/20 KB, ELF only, USART1 at 0x40013800, **peripheral clock gates modelled** — start-up must enable RCC before USART1 TXE asserts). Plan: `stm32f103-console` profile (thumbv7m, soft-float), original vector table/reset/linker script, compiler-rt `armv7m_SOURCES`, qualification on LabWired in CI (its wasm is fetched by Brickwright's `sync:labwiredwasm`, not an npm package). |
| LLVM-07 AVR / Uno (supplier half) | **blocked gate (runtime)** | LLD 18+ links AVR ELF, avr8js (in bw-board) runs Intel HEX from word 0 with USART0 output. But compiler-rt 23.1.7 `avr_SOURCES` has only 8/16-bit `divmod`/`mul` helpers, while Clang's AVR backend calls libgcc's 32-bit `__divmodsi4`/`__udivmodsi4` (special register convention): any `long` division fails to link (reproduced with Clang 18). Bounded follow-up: original, tested AVR assembly for those helpers (and any other libgcc-ABI calls the fixture needs), plus vectors/start-up (.data copy via LPM, .bss zero) and ELF→HEX in the adapter. avr-libc/libgcc are not substitutes in the shipped pack. |
| LLVM-09…11 MOS / Z80 / Xtensa packs | open | Separate source pins and builds when started. |
| LLVM-12…14 runtimes, language service, debug info (supplier half) | open | |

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
