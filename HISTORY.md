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
