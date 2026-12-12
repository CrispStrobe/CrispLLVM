# LLVM-08 consumer evidence

The probes run the extracted pack's adapter, compiler, linker and console runner
in Node. The consumer sources stay in their own repositories. Results from CI
packages are preflight checks. Release evidence requires the downloaded release
archive, its manifest pin and a byte-identical Pages manifest.

## CrispBASIC INPUT

The original probe skips one program that reads four lines. This separate
check runs the same fixture from [CrispBASIC at ea1bcb1](https://github.com/CrispStrobe/crispbasic/blob/ea1bcb14638a647c337194be4b7d02694b21e1df/tests/compiler-lowercase-cases.mjs).
Its expected output comes from BBCSDL. The probe exports the BASIC source
as binary64 C, compiles it with the verified pack, checks the `fd_read`
import and runs the Wasm in a Worker with a 20-second timeout.

Use a clean checkout at that commit and the unpacked development pack.
Take `PACK_SHA256` from the same build’s `reproducibility.json`.

```sh
node tests/consumers/crispbasic-input.mjs consumers/crispbasic pkg \
  --manifest-sha256 "$PACK_SHA256" --report crispbasic-input.json
```

The original program prints 600 for `6e2`. Changing only the input to
`8e2` prints 800. Editing the BASIC expression adds one and prints 601
with the original input. Early EOF must preserve the preceding prompts
and identify BASIC line 6. A missing parenthesis must stop the exporter
at `input.bas:7:13`. CI saves `crispbasic-input.json` alongside the pack in
`llvm-01-qualification`. Historical release reports retain their input skip.

## Install v0.4.0 from the live mirror

This optional browser test downloads the entire five-target pack, about
99 MiB before HTTP compression. Use a host with Playwright browser
dependencies. At the repository root run

```sh
npm ci --ignore-scripts
npx playwright install webkit
node tests/consumers/verify-pages.mjs --browser webkit
```

Choose `chromium`, `firefox` or `webkit` with `--browser`. Use `--executable`
for an explicit browser path or `--use-proxy` to opt into `HTTPS_PROXY`.
The only local page is an empty loopback document. A fresh browser context
verifies the manifest pin and single-file adapter, installs from Pages via
CORS, checks IndexedDB, reloads the empty page and goes offline **before**
reimporting the verified adapter and starting the compiler.
The check requires zero subsequent HTTP requests, two different libc++
builds printing sorted words and exiting with 42 and 54, the second active
parameter of a C call and an RV32 ELF with a DWARF line section.

The test prints a JSON receipt on success. It checks the deployed package
separately from the full browser reload suites and hardware-specific
debugger tests. Linux WebKit is a separate host from native Safari.

## Repeat a published release run

Use Linux x86-64 with Node 22.12 or newer, Clang and unzip. The
[workflow](../../.github/workflows/consumer-evidence.yml) pins the three consumer
commits and the hashes of the Logo compiler ZIP and executable. The
[release pins](releases.mjs) bind each version to the source revision and main
build that produced the candidate. Only the version changes in the manifest
when projecting the release hash from the main build.

| Version | Main build | Report checks |
| --- | --- | --- |
| v0.3.0 | [48728361365](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48728361365) | Original report format, including all three browser manifest pins |
| v0.4.0 | [48857514162](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48857514162) | All 16 reports pinned to the release, including native and offline libc++ results |

A registered candidate has no release evidence until the actual assets and
Pages mirror pass these checks.

Download the assets into `dl/`. Extract the pack into `pkg/` and the reports
archive into `dl/`. Use the workflow revisions in `consumers/` and extract the
verified Logo compiler as `./logoc`. From the CrispLLVM checkout run

```sh
PACK_VERSION=0.4.0  # use 0.3.0 to repeat the earlier release
PACK_SHA256=$(node tests/consumers/verify-release.mjs --select "$PACK_VERSION" | sed -n 's/^PACK_SHA256=//p')
export PACK_SHA256
(cd dl && sha256sum -c SHA256SUMS)
cmp dl/manifest.json pkg/manifest.json
node tests/consumers/verify-release.mjs dl "$PACK_VERSION"
mkdir -p evidence
node tests/consumers/crisplib-cases.mjs consumers/CrispLib pkg --manifest-sha256 "$PACK_SHA256" --report evidence/crisplib.json
node tests/consumers/crisplogo-cases.mjs consumers/CrispLogo ./logoc pkg --manifest-sha256 "$PACK_SHA256" --report evidence/crisplogo.json
node tests/consumers/crispbasic-cases.mjs consumers/crispbasic pkg --manifest-sha256 "$PACK_SHA256" --report evidence/crispbasic.json
node tests/consumers/check-evidence.mjs evidence "$PACK_SHA256" "$PACK_VERSION"
```

- **CrispLib** requires all 47 C programs to exit successfully.
- **CrispLogo** compares stdout, stderr and exit status with 15 native programs.
  Only the nonterminating `occupied-loop.lgo` may time out on the native side.
- **CrispBASIC** checks 1,270 binary64 outputs and diagnostics, plus the exact
  compiled-route refusal of a dynamic entry into an ELSE tail. The exporter
  rejects 50 inputs before compilation. One fixture requires console input.
  The separate native compiler mode accepts a runtime directory and cannot
  produce a release report.

After a successful Pages deployment, the workflow follows the tag, commit and
main run in [the release request](../../.github/release.json). A manual run
can also select a pinned version. Existing reports must pass the same cohort
checks. A complete set skips the probes. A partial set triggers a fresh
read-only run and a check of the combined reports. The separate attachment
job uploads only missing files. The individual consumer projects own final
admission of the compiler route.
