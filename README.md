# CrispLLVM

Reproducible builds of Clang and LLD that run **inside a browser Worker**
(`wasm32-unknown-emscripten` compiler host), plus the worker API, packages and
qualification evidence that applications consume. Brickwright is the first
consumer; the programme roadmap lives in
[Brickwright `docs/LLVM-WASM-ROADMAP.md`](https://github.com/CrispStrobe/brickwright/blob/07b88283bbc76ffdd3e9e2fe0c53dedc118d0047/docs/LLVM-WASM-ROADMAP.md).
The active supplier queue is [PLAN.md](PLAN.md); finished work moves to
[HISTORY.md](HISTORY.md).

**Status (2026-12-11)**

The [v0.3.0 release](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.3.0)
adds STM32F103 to the four existing targets, DWARF for STM32, C++20 on the
WASI console, header search paths, syntax checks and completion (adapter 0.5.0).
See the [release build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48828459498)
and [consumer qualification](tests/consumers/README.md). Published packs have
a CORS mirror at `https://crispstrobe.github.io/CrispLLVM/packs/<version>/`.

Pin the **v0.3.0 manifest** to
`527242d220700e02f58b95ba425cb378f1c2f15462532cc967e7326d32dddc4b`.
The archive carries adapter 0.5.0.

The next adapter (0.6.0) adds RV32 debug builds at `-O0` and Clang signature
help for active call parameters. See the [Worker API](docs/WORKER-API.md) and
[qualification status](PLAN.md).

## Layout

| Path | Contents |
| --- | --- |
| `lock/inputs.json` | Every build input with an immutable identity: LLVM release + commit + archive SHA-256, ninja, the build container by digest, harness versions, GitHub Actions by commit. |
| `lock/package-allowlist.json` | The exact file list of the minimal browser pack with per-file license, and the compiler / compiler-host / target-runtime inventories. |
| `scripts/inputs.mjs` | `fetch`, `verify`, `selftest` (altered inputs are rejected) and `lint` (no moving references, no undeclared downloads). |
| `scripts/build-native.sh` | Native TableGen generators and a native reference Clang/LLD from the same source. |
| `scripts/build-wasm.sh` | Emscripten cross-build of Clang and LLD using those generators. |
| `scripts/assemble-package.mjs` | Builds the pack from the allowlist and writes `manifest.json` (length + SHA-256 per file). |
| `packages/core` | Environment-neutral driver: fresh compiler instance per invocation, compile → link, structured diagnostics. Manifest-verifying loader. |
| `packages/worker` | Module Worker and main-thread handle. |
| `packages/runner` | Separate runner for freestanding modules; refuses missing artifacts and undeclared imports. |
| `fixtures/two-file` | Original two-unit + header C fixture: returns 42, 48 after the header edit. |
| `tests/` | Unit checks, the shared LLVM-01 cases, Node + native-reference harness, browser (Playwright) harness. |
| `patches/` | Ordered patch series against the pins (currently empty). |

LLVM sources are never committed; they are fetched by digest into a build cache.
Generated compiler payloads are CI artifacts and, later, release assets.

## Build

CI (`.github/workflows/build.yml`) is the reference build: it runs inside the
pinned `emscripten/emsdk` container. Locally, inside that container:

```sh
node scripts/inputs.mjs fetch .cache/inputs
scripts/build-native.sh .cache/inputs .cache/native-work native-out
scripts/build-wasm.sh   .cache/inputs native-out .cache/wasm-work wasm-out
node scripts/assemble-package.mjs wasm-out pkg --native native-out
npm ci --ignore-scripts --no-audit --no-fund
node scripts/inputs.mjs harness .cache/harness
LABWIRED_WASM=.cache/harness/labwired-wasm node tests/node-qualify.mjs pkg --native native-out
npx playwright install chromium
node tests/browser/qualify.mjs pkg --browser chromium
```

A full build needs several GB of disk and RAM and takes hours on four cores.

## License

Apache-2.0 for this repository's code (see `LICENSE`, `NOTICE`). Built packages
carry LLVM (Apache-2.0 WITH LLVM-exception) and Emscripten runtime notices.
