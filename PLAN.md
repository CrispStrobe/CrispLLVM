# CrispLLVM plan

Active supplier queue. Task IDs, scope and acceptance criteria come from the
[programme roadmap](https://github.com/CrispStrobe/brickwright/blob/07b88283bbc76ffdd3e9e2fe0c53dedc118d0047/docs/LLVM-WASM-ROADMAP.md);
this file tracks supplier status only and does not restate the criteria.
Finished tasks move to [HISTORY.md](HISTORY.md) with their evidence.

| Task | Status | Notes |
| --- | --- | --- |
| **LLVM-00** inputs lock | in progress | Lock, allowlist, `inputs.mjs fetch/verify/selftest/lint` and pinned CI exist. Open: a CI run that resolves everything from an empty cache. |
| **LLVM-01** Clang + LLD for the browser | in progress | Native generators + reference, Emscripten build of LLVM 23.1.7, two-file fixture, error cases and two clean builds are wired in CI. Open: first green run; reproducibility verdict. |
| LLVM-02 worker API and lifecycle | open | `buildProject` already gives every invocation a fresh instance and binds results to job IDs; cancel/dispose/limits and the 100-job soak remain. |
| LLVM-03 offline package + measurements | open | Manifest verification exists in the loader; install/offline/tamper journeys, Firefox/WebKit and the budgets remain. |
| LLVM-05…07 native targets (supplier half) | open | Waits for LLVM-04 in Brickwright. |
| LLVM-09…11 MOS / Z80 / Xtensa packs | open | Separate source pins and builds when started. |
| LLVM-12…14 runtimes, language service, debug info (supplier half) | open | |

## Decisions so far

- **LLVM 23.1.7** (`6532c215`), built unmodified. Fallback if it does not build
  for the Emscripten host: 20.1.2, the release browsercc builds; record the
  blocker in HISTORY.md first.
- **Build host:** `emscripten/emsdk:7.0.1-x64` by digest (gcc for native, Emscripten 7.0.1).
- **Invocation:** the Clang driver runs `-c` per unit in-process (integrated cc1),
  LLD runs as `wasm-ld` in its own instance. If the driver path fails in the
  browser host, fall back to `-###` → `-cc1` behind `ADAPTER_VERSION`.
- **Resource headers:** only the freestanding set in the allowlist ships; the
  manifest records how many built headers were omitted.
