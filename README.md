# CrispLLVM

Reproducible builds of Clang and LLD that run **inside a browser Worker**
(`wasm32-unknown-emscripten` compiler host), plus the worker API, packages and
qualification evidence that applications consume. Brickwright is the first
consumer; the programme roadmap lives in
[Brickwright `docs/LLVM-WASM-ROADMAP.md`](https://github.com/CrispStrobe/brickwright/blob/07b88283bbc76ffdd3e9e2fe0c53dedc118d0047/docs/LLVM-WASM-ROADMAP.md).
The active supplier queue is [PLAN.md](PLAN.md); finished work moves to
[HISTORY.md](HISTORY.md).

## [v0.4.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.4.0)

Adapter **0.7.0** adds Clang signature help, RV32 DWARF at `-O0` and
opt-in WASI libc++ and libc++abi. The five compiler targets are freestanding
Wasm, WASI, RV32, Arduino Uno and STM32F103. The [W65C02 work](packs/mos/README.md)
uses a separate LLVM fork.

Pin the [release manifest](https://crispstrobe.github.io/CrispLLVM/packs/0.4.0/manifest.json)
to SHA-256 `a923bbc6d0b2973dea97632080d31050e5ca03d1e05309c1741fc7869ec08987`.
The [pack archive](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.4.0/crispllvm-wasm-minimal-0.4.0.tar.gz)
contains 286 members totaling 99.2 MiB installed and 28.3 MiB
at Brotli quality 9, excluding the manifest. See [release qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48861535264),
[Pages and consumer evidence](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48873154920) and the
[repeat instructions](tests/consumers/README.md).
The [post-deployment check](tests/consumers/README.md#install-v040-from-the-live-mirror)
installs the package from Pages and runs two C++20 programs offline.

Use the [Worker API for v0.4.0](https://github.com/CrispStrobe/CrispLLVM/blob/v0.4.0/docs/WORKER-API.md#c-standard-library-on-wasi).
The C++20 language-only runtime is the default. Select `cxxLibrary: 'libc++'`
for the tested `<vector>`, `<string>` and `<algorithm>` profile.
Exceptions, RTTI, threads, filesystem access and iostreams are outside it.

## Layout

| Path | Contents |
| --- | --- |
| `lock/inputs.json` | Every build input with an immutable identity: LLVM release + commit + archive SHA-256, ninja, the build container by digest, harness versions, GitHub Actions by commit. |
| `lock/package-allowlist.json` | The exact file list of the minimal browser pack with per-file license, and the compiler / compiler-host / target-runtime inventories. |
| `scripts/inputs.mjs` | `fetch`, `verify`, `selftest` (altered inputs are rejected) and `lint` (no moving references, no undeclared downloads). |
| `scripts/build-native.sh` | Native TableGen generators and a native reference Clang/LLD from the same source. |
| `scripts/build-wasi-libcxx.sh` | Static libc++ and libc++abi built in two independent roots against the locked WASI sysroot. |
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
scripts/build-wasi-libcxx.sh .cache/inputs native-out .cache/libcxx-work
node scripts/assemble-package.mjs wasm-out pkg --native native-out
npm ci --ignore-scripts --no-audit --no-fund
node scripts/inputs.mjs harness .cache/harness
LABWIRED_WASM=.cache/harness/labwired-wasm node tests/node-qualify.mjs pkg --native native-out
npx playwright install chromium
node tests/browser/qualify.mjs pkg --browser chromium
```

Start with an empty libc++ work directory. A full build needs several GB of
disk and RAM and takes hours on four cores. For the Linux x86-64 execution
reference, set `LIBCXX_CXX` to a host clang++ with matching libc++ and
libc++abi development packages (CI uses version 18). The independent host
toolchain is a test dependency only.

## License

Apache-2.0 for this repository's code (see `LICENSE`, `NOTICE`). Built packages
carry LLVM (Apache-2.0 WITH LLVM-exception) and Emscripten runtime notices.
