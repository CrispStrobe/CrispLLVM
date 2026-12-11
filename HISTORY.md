# CrispLLVM history

Completed supplier work, newest first, each with its evidence (CI run, commit,
report).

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
  See [T5](PLAN.md#t5--wasi-libc-development-profile) for measurements.
