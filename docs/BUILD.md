# Build and verify CrispLLVM

Most applications should install a published pack instead of building LLVM.
See the [README](../README.md#use-crispllvm-in-your-own-web-app) for the browser API example and the release pins.

## Build the general compiler from source

CI ([build.yml](../.github/workflows/build.yml)) is the reference build. Use the
Emscripten container pinned in [lock/inputs.json](../lock/inputs.json).
The lock and allowlist identify source archives, build inputs, tools, package
members and licenses. LLVM sources are fetched into a cache, not vendored.

Inside the pinned container, starting with empty work directories:

```sh
node scripts/inputs.mjs fetch .cache/inputs
scripts/build-native.sh .cache/inputs .cache/native-work native-out
scripts/build-wasm.sh .cache/inputs native-out .cache/wasm-work wasm-out
scripts/build-wasi-libcxx.sh .cache/inputs native-out .cache/libcxx-work
node scripts/assemble-package.mjs wasm-out pkg --native native-out
npm ci --ignore-scripts --no-audit --no-fund
node scripts/inputs.mjs harness .cache/harness
LABWIRED_WASM=.cache/harness/labwired-wasm node tests/node-qualify.mjs pkg --native native-out
npx playwright install chromium
node tests/browser/qualify.mjs pkg --browser chromium
```

A full build needs several GB of disk and RAM and can take hours. For the
independent Linux x86-64 C++ execution reference, use a host clang++ with matching
libc++ and libc++abi development packages (CI uses version 18); set `LIBCXX_CXX`
when needed. Run full independent builds and browser qualification in CI
rather than on a small VPS.

For source-only checks (Node 22.12 or newer):

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run lint
node tests/unit.mjs
node tests/browser/verify-manual.test.mjs
node --test tests/consumers/*.test.mjs
```

For browser checks, install the chosen Playwright browser. The
[device harness](../reports/README.md#llvm-03-device-runs) also works without
Playwright and with an extracted release pack.

Optional MOS, Z80 and Xtensa compiler workflows keep two independent toolchain
cache slots. They refresh caches on `main` when a compiler build input or the
family's browser workflow changes, so later PRs can reuse those tools while
rebuilding and qualifying the current adapter and runtime. Shared adapter-only
changes still run the full relevant PR qualification. A cache miss or eviction
rebuilds the affected toolchain; both slots must still compare identically and
pass the native and browser checks.

## Repository layout

| Path | Purpose |
| --- | --- |
| `lock/` | Immutable inputs and exact package/notice inventory |
| `scripts/` | Fetch, build, assemble, bundle and verify packages |
| `packages/core/` | Compiler driver, installation and manifest-verifying loader |
| `packages/worker/` | Main-thread handle and dedicated compiler Worker |
| `packages/runner/` | Separate freestanding and WASI execution hosts |
| `runtime/` | Freestanding and WASI target runtimes (WebAssembly, AVR, ARM Cortex-M, RISC-V, AArch64, i386) |
| `packs/` | Optional compiler families and target profiles (6502/MOS, Z80, Xtensa, Motorola 68000, and microcontroller/bare-metal registries) |
| `fixtures/`, `tests/` | Source, native-reference, browser and consumer checks |
| `reports/` | Selected release evidence and device receipt instructions |

## Published archives

Download the named archive from its release page. Compare its SHA-256 before
extracting (on Linux use `sha256sum`, on macOS `shasum -a 256`). Verify the
extracted manifest against the [reviewed manifest pins](../README.md#downloads-and-offline-installation).
The adapter verifies each payload member against that pinned manifest.

| Release / archive | SHA-256 |
| --- | --- |
| [General v0.7.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.7.1) · `crispllvm-wasm-minimal-0.7.1.tar.gz` | `afb37873f790f9861b92d32f59bb3400db78b9b5b3e6c9cff4419cba1c23291d` |
| [General v0.7.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.7.0) · `crispllvm-wasm-minimal-0.7.0.tar.gz` | `0e7e9ca400ef4ec57f69caf9ea9a608ef7602efcb441a82f5fd249b104a64f23` |
| [General v0.6.2](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.2) · `crispllvm-wasm-minimal-0.6.2.tar.gz` | `980fde5968cf77b5ba859911a109a5b2e52f3baddabd1d923fcdceee95dbe5ae` |
| [General v0.6.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.1) · `crispllvm-wasm-minimal-0.6.1.tar.gz` | `67b42b0f7b1151ef65936c572721d9c8b9358fe3ef4592053cbe106125a03966` |
| [General v0.6.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.0) · `crispllvm-wasm-minimal-0.6.0.tar.gz` | `3bdd0e4f8da836e354171ad95108c56ea6f8d2dbfbe1835f76d9184ded1594d9` |
| [MOS 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.1) · `crispllvm-mos-eater-0.1.1.tar.gz` | `5693bdc102dd86c618c444bea05292f7e415121ee8378769c0f942e0aff0caec` |
| [MOS 0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.0) · `crispllvm-mos-eater-0.1.0.tar.gz` | `deb9d6ec0500054e4c8d62ab1601e9093571e20e3a75b45259fe646d8b056274` |
| [Z80 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.1) · `crispllvm-z80-0.1.1.tar.gz` | `ae01e7b965df8d0b25eea02fa2b1337185618038c93aa6cec2b023ca57495f27` |
| [Z80 0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.0) · `crispllvm-z80-0.1.0.tar.gz` | `2f688a7fc03e8edb8763f4ec2785760b075385118b52fbe63f67f4d77d815641` |
| [Xtensa 0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.1) · `crispllvm-xtensa-esp32-0.1.1.tar.gz` | `568f6dd01dcbbabd60d8037ba10df1d59bf7de502f63b2b90125283e9f8ab44b` |
| [Xtensa 0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.0) · `crispllvm-xtensa-esp32-0.1.0.tar.gz` | `ec5898b6e1b1e94c274ffb95285d3a90fd6cc898b48e41e2c5acb0ead74ec677` |
| [AArch64 / i386 0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/aarch64-i386-v0.1.0) · `crispllvm-aarch64-i386-0.1.0.tar.gz` | `2f186f7d594ec632d99b516265f4658fa9de65c9f28210362c859c1c1bea1877` |

MOS and Z80 archives also provide per-member `SHA256SUMS`; after extracting
into their own directories, run `shasum -a 256 -c SHA256SUMS` from that
directory. See the [MOS](../packs/mos/README.md), [Z80](Z80-RELEASE.md)
and [Xtensa](XTENSA-RELEASE.md) guides for family-specific procedures.

For a reproducible installation and offline test against the published mirror,
see the [consumer qualification guide](../tests/consumers/README.md).
For the exact historical qualification evidence and source identities, see
[HISTORY.md](../HISTORY.md) and the corresponding release notes.
