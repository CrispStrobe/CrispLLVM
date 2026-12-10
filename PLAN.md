# CrispLLVM plan

Active supplier queue. Task IDs, scope and acceptance criteria come from the
[programme roadmap](https://github.com/CrispStrobe/brickwright/blob/07b88283bbc76ffdd3e9e2fe0c53dedc118d0047/docs/LLVM-WASM-ROADMAP.md);
this file tracks supplier status only and does not restate the criteria.
Finished tasks move to [HISTORY.md](HISTORY.md) with their evidence.

| Task | Status | Notes |
| --- | --- | --- |
| **LLVM-00** inputs lock | in progress | Lock, allowlist, `inputs.mjs fetch/verify/selftest/lint` and pinned CI exist. Open: a CI run that resolves everything from an empty cache. |
| **LLVM-01** Clang + LLD for the browser | in progress | Native generators + reference, Emscripten build of LLVM 23.1.7, two-file fixture, error cases and two clean builds are wired in CI. Open: first green run; reproducibility verdict. |
| LLVM-02 worker API and lifecycle | implemented, awaiting our build | [docs/WORKER-API.md](docs/WORKER-API.md). `tests/lifecycle.mjs` passes against the reference build (below); needs the same result on the CrispLLVM pack in CI. |
| LLVM-03 offline package + measurements | implemented, awaiting our build | Cache Storage install with staged verification, offline load, damage/reinstall, budgets in `scripts/summarize.mjs`. Passes against the reference build; CI runs Chromium, Firefox and WebKit. Measured numbers count only from our pack. |
| LLVM-05…07 native targets (supplier half) | open | Waits for LLVM-04 in Brickwright. |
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
