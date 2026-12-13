# CrispLLVM

CrispLLVM builds Clang and LLD as WebAssembly modules that run inside a
browser Worker. Applications install a verified compiler package once, then
compile and link locally. A separate Worker runs the resulting Wasm program.
Board targets use the consuming application's simulator.

## Which package do I need?

| Goal | Package and scope |
| --- | --- |
| Try C or C++ in Brickwright | The [Code walkthrough](https://github.com/CrispStrobe/brickwright/blob/b9dd9489a833d533db9f73be9894827d4a64917c/docs/COMPILER-WORKFLOWS.md#compile-c-in-the-browser-with-clang) covers the [pinned v0.4.0 package](https://github.com/CrispStrobe/brickwright/pull/2680). |
| Integrate the released compiler | [Adapter 0.8.0](docs/WORKER-API.md) covers freestanding Wasm, WASI, RV32, STM32F103 and ATmega328P. Install v0.6.0 from the [versioned mirror](https://crispstrobe.github.io/CrispLLVM/packs/0.6.0/manifest.json) with the digest below. |
| Supply input to a console program | [Buffered stdin](#supplying-input-to-a-wasi-program) in v0.6.0 accepts UTF-8 text or raw bytes for each WASI run, including exported CrispBASIC INPUT programs. |
| Inspect a symbol or find a definition | [Source navigation](#source-navigation), introduced in v0.5.0, supports hover and go-to-definition in C and C++ projects. |
| Compile C for the Eater W65C02 | [LLVM-MOS 0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/mos-v0.1.0) builds a 32 KiB ROM. See the [API and limits](packs/mos/README.md#using-the-package) and [Brickwright integration](https://github.com/CrispStrobe/brickwright/pull/2680). |
| Compile Z80 C or a CP/M 2.2 command | [LLVM-Z80 0.1.0](#z80-bench-and-cpm-with-llvm-z80-010) builds bench ROMs and COM files with a separate offline compiler. |
| Compile C for the classic ESP32 simulator | [LLVM-Xtensa 0.1.0](#classic-esp32-with-llvm-xtensa-010) installs independently and produces ELF images for the RAM-loaded Xtensa LX6 simulator. |

See the [programme roadmap](https://github.com/CrispStrobe/brickwright/blob/b9dd9489a833d533db9f73be9894827d4a64917c/docs/LLVM-WASM-ROADMAP.md),
[supplier plan](PLAN.md) and [qualification history](HISTORY.md).

## [v0.6.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.0)

This release adds buffered standard input and corrects the WASI console
host's output limits, import checks and random-byte handling. It keeps adapter
**0.8.0**, including source navigation and immediate compiler initialization
diagnostics. The five targets are freestanding Wasm, WASI, RV32, Arduino Uno
and STM32F103. The W65C02, Z80 and classic ESP32 use separate compilers.

Pin the [release manifest](https://crispstrobe.github.io/CrispLLVM/packs/0.6.0/manifest.json)
to SHA-256 `1f177f6fc6a17a175308e976eaf1784f8906a3076bf5bc171ed5bb60437a5383`.
The [pack archive](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.0/crispllvm-wasm-minimal-0.6.0.tar.gz)
contains 287 payload files totaling 104,110,800 bytes (99.3 MiB) installed,
excluding the manifest. See [release qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49085649128),
[public installation](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49095164444/job/151020384750),
[consumer qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49092578993/job/151015494707) and the
[repeat instructions](tests/consumers/README.md).
The [post-deployment check](tests/consumers/README.md#install-v060-from-the-live-mirror)
installs from Pages, reloads offline and checks buffered input, navigation,
two C++20 programs, signature help and RV32 debug information. All four
consumer reports, including the separate [CrispBASIC INPUT receipt](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.0/crispbasic-input.json),
are attached to the release.

Use the [Worker API](docs/WORKER-API.md#c-standard-library-on-wasi).
The C++20 language-only runtime is the default. Select `cxxLibrary: 'libc++'`
for the tested `<vector>`, `<string>` and `<algorithm>` profile.
Exceptions, RTTI, threads, filesystem access and iostreams are outside it.

## Source navigation

[Hover and go-to-definition](docs/WORKER-API.md#source-navigation), introduced
in v0.5.0, use the installed Clang and the files in the request. Check for `hover`
and `definition` in the compiler's advertised operations before enabling
the commands. Existing v0.4.0 installations keep adapter 0.7.0.

## Eater W65C02 with LLVM-MOS 0.1.0

This separate compiler installs independently of the general compiler. It supports
freestanding C with 16-bit integers and pointers. Supply 1–16 C files
plus headers. Choose `-O0`, `-Os` or `-Os` with full LTO. The result is a
32 KiB ROM mapped at `$8000` on the Eater W65C02.

For an app, pin the [MOS manifest](https://crispstrobe.github.io/CrispLLVM/packs/mos/0.1.0/manifest.json)
to SHA-256 `f8842385e87fbf3ed7e65cd7c33cf53e58a7a6b2cc2ce824bb704c912679d93c`.
The 48 files require 67.7 MiB installed. The [MOS index](https://crispstrobe.github.io/CrispLLVM/packs/mos/index.json)
lists this family separately from the [general compiler](https://crispstrobe.github.io/CrispLLVM/packs/index.json).

To use the [downloadable archive](https://github.com/CrispStrobe/CrispLLVM/releases/download/mos-v0.1.0/crispllvm-mos-eater-0.1.0.tar.gz),
save it in an empty directory. On macOS or Linux run

```sh
echo 'deb9d6ec0500054e4c8d62ab1601e9093571e20e3a75b45259fe646d8b056274  crispllvm-mos-eater-0.1.0.tar.gz' | shasum -a 256 -c -
mkdir eater
tar -xzf crispllvm-mos-eater-0.1.0.tar.gz -C eater
(cd eater && shasum -a 256 -c SHA256SUMS)
```

To run C in the editor, follow the [Brickwright walkthrough](https://github.com/CrispStrobe/brickwright/blob/b9dd9489a833d533db9f73be9894827d4a64917c/docs/COMPILER-WORKFLOWS.md#run-c-on-the-eater-w65c02).
For your own app, serve `eater/` on localhost or HTTPS. The [two-file example](packs/mos/README.md#modular-client)
uses the supplied client and a header. An app that loads the adapter on
demand only needs [the pinned pack](packs/mos/README.md#manifest-pinned-single-file-adapter).
Compare the [native and browser results](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48935429115)
and the [published evidence](https://github.com/CrispStrobe/CrispLLVM/releases/download/mos-v0.1.0/crispllvm-mos-eater-0.1.0-evidence.tar.gz).

To check an installation, [run the optional compiler tests](tests/consumers/README.md#optional-compilers-after-deployment).
They fetch the package from Pages, reload offline and run the compiled
images on the pinned simulators. You can also check an extracted archive.

## Z80 bench and CP/M with LLVM-Z80 0.1.0

The [Z80 project API](packs/z80/README.md#try-a-development-build) accepts
freestanding C11 source files and headers. Choose `bench` for a ROM that
reads and writes port 0 or `cpm` for a CP/M 2.2 command loaded at `$0100`.
The compiler returns the image bytes and exported symbol addresses.

[Two builds and three browsers](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48969927323)
qualified the [0.1.0 release](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.0). Chromium, Firefox and WebKit each matched
12 native images and two builds with the bundled adapter, with zero
unexpected offline requests. The [publication workflow](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49015366654)
verified all five release assets. Brickwright adoption is separate.

Download the [compiler archive](https://github.com/CrispStrobe/CrispLLVM/releases/download/z80-v0.1.0/crispllvm-z80-0.1.0.tar.gz)
into an empty directory and run

```sh
echo '2f688a7fc03e8edb8763f4ec2785760b075385118b52fbe63f67f4d77d815641  crispllvm-z80-0.1.0.tar.gz' | shasum -a 256 -c -
mkdir z80
tar -xzf crispllvm-z80-0.1.0.tar.gz -C z80
(cd z80 && shasum -a 256 -c SHA256SUMS)
```

The archive is 25,285,426 bytes. The browser payload contains 18 files
totaling 69,620,433 bytes. Pin its manifest to
`02857d28a596c517e6e66002db1cb8cf6504e15ec009b39ae2db1effb3c53408`.
Serve `z80/` over localhost or HTTPS and use the [client example](packs/z80/README.md#try-a-development-build)
with its embedded pin. The [Z80 mirror index](https://crispstrobe.github.io/CrispLLVM/packs/z80/index.json)
lists the independently installed pack. The [mirror manifest](https://crispstrobe.github.io/CrispLLVM/packs/z80/0.1.0/manifest.json)
matches the release digest above. Chromium installed all 18 files from
Pages, reloaded offline and reproduced four native images with zero
unexpected HTTP requests. See [the repeat instructions](tests/consumers/README.md#optional-compilers-after-deployment)
and [mirror verification](docs/Z80-RELEASE.md#check-the-public-mirror).

## Classic ESP32 with LLVM-Xtensa 0.1.0

The [0.1.0 release](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.0)
provides a separate offline compiler for freestanding C11 on the classic
ESP32 (Xtensa LX6). It accepts C source files and headers and returns an ELF
image for the RAM-loaded simulator. Choose `-O0`, `-Os` or `-O2`.
The [project API](packs/xtensa/README.md#using-the-published-package) documents
the file limits and verified adapter bootstrap. Brickwright editor adoption,
hardware boot, ESP-IDF, Arduino, ESP8266 and ESP32-S3 remain outside this release.

For browser integration, use the
[versioned manifest](https://crispstrobe.github.io/CrispLLVM/packs/xtensa/0.1.0/manifest.json)
with SHA-256 `fb1e4d6aef30ab5901f531fc08f7f1c281e7807d44b9acbe9ac7c7ec167196ec`.
The 15 payload files total 69,820,875 bytes installed, excluding the manifest.
The [Xtensa index](https://crispstrobe.github.io/CrispLLVM/packs/xtensa/index.json)
keeps this package separate from the general, MOS and Z80 compilers.

To use the [downloadable compiler archive](https://github.com/CrispStrobe/CrispLLVM/releases/download/xtensa-v0.1.0/crispllvm-xtensa-esp32-0.1.0.tar.gz),
save it in an empty directory. On macOS or Linux run

```sh
echo 'ec5898b6e1b1e94c274ffb95285d3a90fd6cc898b48e41e2c5acb0ead74ec677  crispllvm-xtensa-esp32-0.1.0.tar.gz' | shasum -a 256 -c -
mkdir esp32
tar -xzf crispllvm-xtensa-esp32-0.1.0.tar.gz -C esp32
echo 'fb1e4d6aef30ab5901f531fc08f7f1c281e7807d44b9acbe9ac7c7ec167196ec  esp32/manifest.json' | shasum -a 256 -c -
```

The archive is 25,362,115 bytes. Serve `esp32/` on localhost or HTTPS and use
the [installation example](packs/xtensa/README.md#using-the-published-package)
with the same manifest pin. The installer verifies every payload member.
The release also carries [native and browser evidence](https://github.com/CrispStrobe/CrispLLVM/releases/download/xtensa-v0.1.0/crispllvm-xtensa-esp32-0.1.0-evidence.tar.gz)
and the [distribution checksums](https://github.com/CrispStrobe/CrispLLVM/releases/download/xtensa-v0.1.0/SHA256SUMS).

[Stable qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49029999497)
compared two independent compiler builds. Chromium, Firefox and WebKit each
reloaded offline and compiled six programs whose loaded memory, symbols,
relocations and LabWired execution matched the Linux reference. A header edit
changed UART0 output and return values from 42 to 48 at all three optimization
levels. The [publication workflow](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49075884248)
verified the four published assets. The [live Pages check](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49076684312/job/150964085855)
installed all 15 files in Chromium, reloaded offline and reproduced six
boots matching the native reference and recovery after three C errors, with
zero unexpected HTTP requests. See the [repeat instructions](tests/consumers/README.md#classic-esp32-010-and-mirror)
and [release procedure](docs/XTENSA-RELEASE.md).

## Layout

| Path | Contents |
| --- | --- |
| `lock/inputs.json` | General compiler inputs with immutable identities, including LLVM release + commit + archive SHA-256, ninja, the build container by digest, harness versions, GitHub Actions by commit. |
| `lock/package-allowlist.json` | The exact file list of the minimal browser pack with per-file license, and the compiler / compiler-host / target-runtime inventories. |
| `scripts/inputs.mjs` | `fetch`, `verify`, `selftest` (altered inputs are rejected) and `lint` (no moving references, no undeclared downloads). |
| `scripts/build-native.sh` | Native TableGen generators and a native reference Clang/LLD from the same source. |
| `scripts/build-wasi-libcxx.sh` | Static libc++ and libc++abi built in two independent roots against the locked WASI sysroot. |
| `scripts/build-wasm.sh` | Emscripten cross-build of Clang and LLD using those generators. |
| `scripts/assemble-package.mjs` | Builds the general pack from the allowlist and writes `manifest.json` (length + SHA-256 per file). |
| `packages/core` | Environment-neutral driver: fresh compiler instance per invocation, compile → link, structured diagnostics. Manifest-verifying loader. |
| `packages/worker` | Module Worker and main-thread handle. |
| `packages/runner` | Separate runner for freestanding modules; refuses missing artifacts and undeclared imports. |
| `fixtures/two-file` | Original two-unit + header C fixture: returns 42, 48 after the header edit. |
| `tests/` | Unit checks, the shared LLVM-01 cases, Node + native-reference harness, browser (Playwright) harness. |
| `packs/` | Independent MOS, Z80 and Xtensa compilers, target runtimes and machine tests. |
| `patches/` | Ordered patch series against the pins (currently empty). |

LLVM sources are never committed; they are fetched by digest into a build cache.
Release assets carry the compiler payloads. CI artifacts hold development builds.

## Supplying input to a WASI program

The v0.6.0 runner accepts a UTF-8 string or raw bytes, up to 1 MiB after
encoding, at the start of a run. For example, pass `{ stdin: '7 6\n' }` to
`runWasiInWorker` for a C program that reads two integers. Omit the option
to start at EOF. Check the [buffered input capability](docs/WORKER-API.md#buffered-standard-input)
first; the adapter version alone does not distinguish it from v0.5.0.
Earlier packages start at EOF. The [CrispBASIC INPUT check](tests/consumers/README.md#crispbasic-input)
reproduces an interpreter transcript and checks changed input, changed source,
premature EOF and an exporter diagnostic. Its [v0.6.0 receipt](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.0/crispbasic-input.json)
is additional to the historical comparison, which retains its input skip.
Each run receives a fixed buffer. Live terminal input and filesystem access
remain outside this profile.

The v0.6.0 console host enforces a shared guest-byte limit for stdout and
stderr, rejects inherited or non-function imports, validates output and
random memory ranges, and fills large random requests in bounded chunks.
See [console output limits](docs/WORKER-API.md#console-output-limits) for
truncation and UTF-8 behavior.

## Check a download

Download the [v0.6.0 pack](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.0/crispllvm-wasm-minimal-0.6.0.tar.gz)
and run these commands in the download directory on macOS or Linux.

```sh
echo '3bdd0e4f8da836e354171ad95108c56ea6f8d2dbfbe1835f76d9184ded1594d9  crispllvm-wasm-minimal-0.6.0.tar.gz' | shasum -a 256 -c -
mkdir -p pkg
tar -xzf crispllvm-wasm-minimal-0.6.0.tar.gz -C pkg
echo '1f177f6fc6a17a175308e976eaf1784f8906a3076bf5bc171ed5bb60437a5383  pkg/manifest.json' | shasum -a 256 -c -
```

To try an installed browser, follow
the [manual browser instructions](reports/README.md#llvm-03-device-runs).
The harness checks a two-file program, an edit from 42 to 48, a reload
with the compiler server stopped, damage detection and recovery. Native
Safari, iOS and mobile Chromium still need device-specific reports. Use the
[receipt verifier](reports/README.md#validate-a-receipt-pair) to check a pair
against the reviewed release pin before comparing device measurements.

## Testing CrispLib on two targets

The [LLVM-08a supplier checks](tests/consumers/README.md#strict-c89-and-shared-vectors)
run CrispLib under strict C89 on WASI and compare 284 shared test vectors
on WASI and the RV32 simulator. The separate report covers the BMP280
fixed-point build, a header edit and a failed compilation. The published
[CrispLib report](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.0/crisplib.json)
covers the original 47 programs with the default compiler settings.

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
