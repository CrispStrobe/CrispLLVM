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

Use a clean checkout at that commit and the unpacked v0.6.1 release.
Set `PACK_SHA256` to the [reviewed release pin](releases.mjs)
`3165971c11cc11074bc7c68db43978ad981bf5d6e400a19de6e99c1dbb53da55`.
For a development pack, use the same build's `reproducibility.json` pin instead.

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

For a release advertising `stdin: { mode: 'buffered', maxBytes: 1048576 }`,
the [release workflow](../../.github/workflows/consumer-evidence.yml) also
runs this probe on the downloaded release and attaches `crispbasic-input.json`.
The [v0.6.1 INPUT receipt](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.1/crispbasic-input.json)
is attached alongside the three historical reports. Those three alone cannot
complete this release's evidence. The [original v0.6.0 receipt](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.0/crispbasic-input.json)
remains available separately. The workflow
hash-verifies `manifest.json` before deciding which reports are mandatory;
unsupported advertised input modes fail verification.

The [receipt verifier](input-evidence.mjs) binds the four transcripts, input
hashes, original/edited BASIC and emitted C hashes, artifact relationships and
located diagnostic to the pinned exporter and verified compiler manifest.
It checks the package version, adapter and compiler source revision. Produced
Wasm sizes and digests can change with a newly qualified compiler, but the
source edit must produce a distinct artifact and each run must name the
correct one. A stale report, false EOF success or truncated output is rejected.

The fixture in `fixtures/crispbasic-input.json` is the actual report from
[PR #27's qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48982226125).
Run the compiler-free receipt and incomplete-upload checks with

```sh
node --test tests/consumers/input-evidence.test.mjs tests/consumers/check-evidence.test.mjs
```

## Install v0.6.1 from the live mirror

This browser test downloads the entire five-target pack, about
99 MiB before HTTP compression. Use a host with Playwright browser
dependencies. At the repository root run

```sh
npm ci --ignore-scripts
npx playwright install chromium
node tests/consumers/verify-pages.mjs --browser chromium --version 0.6.1 \
  --failure-report pages-failure.json > pages-chromium.json
```

Choose `chromium`, `firefox` or `webkit` with `--browser`. Use `--executable`
for an explicit browser path or `--use-proxy` to opt into `HTTPS_PROXY`.
`--failure-report` saves a separate failure JSON with the phase, selected
package identity, bounded browser errors, package responses/request failures
and last completed-member progress. The command still fails on the original
error. The harness does not rerun a failed installation. General v0.6.1
applies its bounded per-download retries and reports `downloadRetries`. Its
transfer byte totals have the [documented retry-accounting limitation](../../docs/WORKER-API.md#installation).
Earlier released adapters keep their original behavior. A successful later invocation
removes any stale failure file at that path.
A fresh browser context verifies the manifest pin and single-file adapter,
installs from Pages via CORS and checks IndexedDB. The test closes its
loopback server and goes offline **before reloading**. A service worker
supplies only the empty HTML document. The new page verifies the saved
adapter again and starts a fresh compiler Worker. Any HTTP request outside
the shell navigation fails the test, including a blocked fetch.

The check requires two libc++ builds printing sorted words and exiting
with 42 and 54, the second active parameter of a C call and an RV32 ELF
with a DWARF line section. The exact reviewed manifest supplies the expected
inventory, installed byte count, worker identity and optional capabilities.
For v0.6.1, all 21 hover/go-to-definition cases and all six buffered-stdin
cases run offline. The input fixture checks UTF-8, raw binary, empty/default
input, invalid type and the 1 MiB limit through the installed WASI Worker.
Use `--version 0.6.0` to replay the original input-capable release,
`--version 0.5.0` to repeat navigation without stdin, or omit `--version`
for the historical v0.4.0 check.

The test prints a JSON receipt on success. It checks the deployed package
separately from the full browser reload suites and hardware-specific
debugger tests. Linux WebKit is a separate host from native Safari.
The [v0.6.1 public check](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49124531260/job/151113624560)
passed with zero unexpected HTTP requests after offline reload; its [original receipt](../../reports/pages-0.6.1-chromium.json)
is retained with the source. It tests the published release and stable pin.

The [fresh v0.6.0 public check](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49095164444/job/151020384750) passed with zero unexpected HTTP
requests; its [original receipt](../../reports/pages-0.6.0-chromium.json)
is retained with the source. It follows an [earlier post-deployment fetch failure](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49092578993/job/151015494483)
whose cause remains undetermined. The successful receipt belongs to the
separate fresh check, using the same released package bytes.

### Pages deployment receipts

After each deployment the [Pages workflow](../../.github/workflows/pages.yml)
runs this check in Chromium, even when the supplier reports already exist.
The read-only `live-install` job checks the public general index against
the SHA-256 of the index built for this deployment. It selects the highest
published version and requires its reviewed manifest digest. A stale index,
unknown version or mismatched pin fails the check.

If the [release request](../../.github/release.json) still awaits publication,
the job warns and records both versions. The `pages-v<version>-chromium-<attempt>`
artifact identifies the version actually installed. Its JSON receipt covers
that release alone. Supplier report publication runs independently.

The [consumer CI workflow](../../.github/workflows/consumer-replay.yml) also
runs a fresh public installation when the selected release is available.
It first checks the permanent downloaded archive offline, then creates a
new context and downloads the same pinned version from Pages. The
`general-v<version>-public-pages-install` artifact retains that receipt;
failure diagnostics are retained separately. This explicit-version check
does not claim to verify a particular deployment index.

### Optional compilers after deployment

Run the same Chromium check for an optional compiler once its version
appears in the [MOS](https://crispstrobe.github.io/CrispLLVM/packs/mos/index.json)
or [Z80](https://crispstrobe.github.io/CrispLLVM/packs/z80/index.json) index.
Use the dependencies above and run from the repository root.

```sh
node tests/consumers/verify-pages.mjs --family mos --version 0.1.0
node tests/consumers/verify-pages.mjs --family z80 --version 0.1.0
```

To test before publication, add `--pack /path/to/extracted/pack` to either
command. Point it at the directory containing `manifest.json`. The harness
requires the same reviewed manifest digest and serves the package from
a separate loopback origin. It closes both servers before the offline
reload. The JSON receipt records `source: "local-pack"` for this run.

Each profile builds the original two-file C program at `-Os`, diagnoses
an undeclared identifier in `bad.c` and compiles a header edit on the
same Worker. Node checks each image against the native SHA-256 from
the corresponding [MOS](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48935429115)
or [Z80](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48969927323)
qualification run, then boots the image in the pinned simulator.

| Profile | Observations before and after the edit |
| --- | --- |
| Eater W65C02 with full LTO | Serial output and result change from 42 to 48. |
| Z80 bench | The output latch and result change from 42 to 48. |
| CP/M 2.2 | `PROBE 6` prints 42 then 48. `PROBE 7` prints 35 then 40. `PROBE 0` prints `?`. Each command returns to the prompt. |

The Pages job passes the SHA-256 of each staged family index to the
browser check. An empty Z80 or Xtensa index is allowed only before the first
release request. The `pages-optional-chromium-<attempt>` artifact contains
a separate JSON receipt for each successful installation. Run
`node --test tests/consumers/optional-pages.test.mjs` for the index,
inventory and output checks without a browser.

### Classic ESP32 0.1.0 and mirror

The published [LLVM-Xtensa 0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.0)
contains 15 payload files totaling 69,820,875 bytes, with manifest SHA-256
`fb1e4d6aef30ab5901f531fc08f7f1c281e7807d44b9acbe9ac7c7ec167196ec`.
[Stable qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49029999497)
and [publication](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49075884248) passed. The
[live Pages check](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49076684312/job/150964085855) installed this
release and verified all six simulator boots after an offline reload.

Use the dependencies above, fetch the two pinned simulator files and test the
public [Xtensa mirror](https://crispstrobe.github.io/CrispLLVM/packs/xtensa/index.json):

```sh
node scripts/inputs.mjs harness
node tests/consumers/verify-pages.mjs --family xtensa --version 0.1.0
```

Select another installed engine with `--browser firefox` or `--browser webkit`.
Add `--pack /path/to/extracted/pack` to check a downloaded archive, including
its own adapter, against the same reviewed manifest pin. A local receipt
identifies `source: "local-pack"`; a public installation identifies
`source: "pages"`. The publication and browser-qualified package have identical
bytes, so either path must reproduce the same images.

After the servers close and the page reloads offline, the packaged compiler
builds the original project and a header edit at `-O0`, `-Os` and `-O2`.
Every edited build follows a located `bad.c` diagnostic in the same Worker.
All six complete ELF digests must match the reviewed hosted images. A Node
Worker then loads the verified LabWired engine and compares the CPU-visible
bytes, symbols, relocations, UART output, return value, signed products,
execution steps and stack use against [the pinned native report](xtensa-0.1.0-native.json).
This report comes from the unchanged native fixture in
[run 49008516394](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49008516394) and was reproduced
byte for byte during stable qualification and local integration. The receipt's
`referenceRun` identifies that oracle; stable browser qualification is
[run 49029999497](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49029999497).
Native and hosted full ELF hashes differ because of non-loaded compiler
metadata; loaded memory and execution must agree.

The ESP32 browser workflow retains its separate `xtensa-candidate-install`
receipt. A development adapter changes the package digest even when its compiler
and version are unchanged. Test that package using its complete qualification
evidence from the same checkout:

```sh
node tests/consumers/verify-pages.mjs --family xtensa \
  --candidate .cache/xtensa-development --evidence .cache/xtensa-reports
```

This mode requires a clean tracked checkout. It runs the existing release
verifier against every package member, the independent tool checksums, native
report and all three browser reports before opening a browser. The independent
committed native oracle and six reviewed hosted image digests still apply.
The receipt identifies `source: "development-candidate"`, the current source
revision, and the verified manifest and evidence digests under `qualification`.
This is development acceptance; it does not change the published version or
relax the public and `--pack` manifest pins. The general compiler's `--candidate`
mode retains its separate reviewed main-build contract.

Each Pages deployment fetches the simulator and runs the same public check,
passing the staged Xtensa index digest. The live receipt is stored in
`pages-optional-chromium-<attempt>` as `pages-xtensa-chromium.json`. Missing
releases, unknown pins, altered native evidence and incomplete or changed
compiler outputs fail verification. Run the controls with
`node --test tests/consumers/optional-pages.test.mjs tests/consumers/xtensa-pages.test.mjs`.

The [first public installation receipt](../../reports/xtensa-0.1.0-pages-chromium.json)
is retained byte for byte from the successful Pages artifact.

This journey qualifies the RAM-loaded classic ESP32 simulator profile.
Brickwright editor adoption, physical hardware and SDK acceptance remain
separate. See the [release procedure](../../docs/XTENSA-RELEASE.md) for the
artifact and source checks used before publication.

## Check the reliability v0.6.1 candidate offline

The selected main build is [49119674804](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49119674804)
at `3092ee5f34b8a6a2df91f9eff43df1aa3d7ce6c3`. Use its unmodified `llvm-01-qualification`
artifact to reproduce the pre-publication check. Do not rewrite an installed
candidate manifest to give it the release version.

| Package identity | Manifest SHA-256 |
| --- | --- |
| Original main build | `0f0ce83eefce924335e0bdbc4a823fed16fbd0759016c72dfaacc5a020475877` |
| [Published v0.6.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.1), matching the version-only projection | `3165971c11cc11074bc7c68db43978ad981bf5d6e400a19de6e99c1dbb53da55` |

```sh
node tests/consumers/verify-pages.mjs --version 0.6.1 \
  --candidate /path/to/qualification/crispllvm-wasm-minimal \
  --failure-report candidate-failure.json > candidate-chromium.json
```

The [reviewed-candidate check](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49122379078/job/151106380506)
passed with zero unexpected HTTP requests after offline reload. Its [receipt](../../reports/general-0.6.1-candidate-chromium.json)
identifies the CI package and pin. After publication, use the permanent release
archive with `--version 0.6.1 --pack /path/to/extracted/pack`, or the live
Pages command above. Each receipt records the bytes actually tested.

## Check the buffered-input v0.6.0 candidate offline

[Main run 49077885188](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49077885188)
qualified commit `a20c9ed0c9c9f893c6511cc543c2ba888ac7b634` in Node/native
and Chromium, Firefox and WebKit. Its 287 payload files total 104,110,800
bytes installed. The original CI version is `0.0.0-ci.a20c9ed0c9c9`.

| Manifest | SHA-256 |
| --- | --- |
| Original main build | `0147722f74c19772ea1b8107b0fe9e586e61ef6c2907850ff0c4d30e7485c80e` |
| [Published v0.6.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.0), matching the projection | `1f177f6fc6a17a175308e976eaf1784f8906a3076bf5bc171ed5bb60437a5383` |

Download `llvm-01-qualification` from that run and unpack its
`crispllvm-wasm-minimal` directory without changing the manifest. Run

```sh
node tests/consumers/verify-pages.mjs --version 0.6.0 \
  --candidate /path/to/crispllvm-wasm-minimal
```

The test verifies the original candidate pin and the stable version projection,
then installs and executes the original bytes. After the servers close and
the page reloads offline, it retains the libc++, signature help, RV32 debug
and source-navigation checks and exercises all six buffered-stdin cases.
The receipt identifies `source: "main-build"`; it does not claim publication.
The [hosted candidate run](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49084956746/job/150988156798)
passed with zero unexpected HTTP requests. Its [original receipt](../../reports/general-0.6.0-candidate-chromium.json)
is retained independently of the [tag qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49085649128) and
[published Pages installation](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49095164444/job/151020384750).

CI checks the original main artifact before publication. Once the release
exists, it downloads and verifies the permanent release archive for this
offline check, so later runs do not depend on retained Actions artifacts.
To repeat against an extracted published archive locally, use
`--version 0.6.0 --pack /path/to/extracted/pack` instead of `--candidate`.
The receipt then identifies `source: "local-pack"` and the stable manifest pin,
as in the [retained released-archive receipt](../../reports/general-0.6.0-archive-chromium.json).

## Check the source-navigation v0.5.0 candidate offline

[Main run 48941474097](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48941474097)
built commit `48205f55395781db45ad6d8fa37dd7f240ba590b` twice. Both packs
contain 287 payload files totaling 104,096,725 bytes. The CI package version
is `0.0.0-ci.48205f553957`. Its pin and the projected v0.5.0 pin differ.

| Manifest | SHA-256 |
| --- | --- |
| Original CI build | `c2020bc8214b024583fd094916420ad68f8196709a62dd293a28aecea548f269` |
| [Published v0.5.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.5.0), matching the projection | `fc261c0e8d072383a44f36f4546d7dc2ebad50509c8dcb08767c724a9d9d90ff` |

With the [GitHub CLI](https://cli.github.com/), Node 22.12 or newer and
Playwright available, run from the repository root while the artifacts
are retained. Use a new output directory.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npx playwright install chromium
work=$(mktemp -d)
for slot in a b; do
  gh run download 48941474097 -R CrispStrobe/CrispLLVM -n "pkg-$slot" -D "$work/$slot"
  tar -xf "$work/$slot/pkg-$slot.tar" -C "$work/$slot" pkg
done
node scripts/compare-packages.mjs "$work/a/pkg" "$work/b/pkg"
node tests/consumers/verify-pages.mjs --browser chromium --version 0.5.0 --candidate "$work/a/pkg"
```

The verifier checks the original CI manifest, source revision and projected
release digest. It installs the unmodified CI build from a second loopback
origin. The package server closes before reload. After switching offline,
the browser runs all 21 [source navigation cases](../navigation-cases.mjs)
against the installed adapter. They cover cross-file calls, UTF-8 positions,
changes to the defining file, overloads, ambiguity and invalid source.
C++ execution, signature help and RV32 debug information must also pass.

A local result has `source: "main-build"`. To check the live deployment,
omit `--candidate` and keep `--version 0.5.0`. The release workflow
follows the selected tag in
[the release request](../../.github/release.json).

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
| v0.5.0 | [48941474097](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48941474097) | [Tag qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48996433719) adds navigation checks in Node and three offline browsers. [Pages](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49001589525) verified the manifest and attached all three supplier reports. |
| v0.6.0 | [49077885188](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49077885188) | [Tag qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49085649128) adds identical native/hosted stdin Wasm and six input cases in all three offline browsers. The [fresh public installation](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49095164444/job/151020384750) and separate [consumer qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49092578993/job/151015494707) passed; all four supplier reports, including CrispBASIC INPUT, are attached to the release. |
| v0.6.1 | [49119674804](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49119674804) | [Tag qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49122988131), [public installation](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49124531260/job/151113624560) and [consumer qualification](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49124531260/job/151113624861) passed for the reliability update. Four supplier reports identify the new manifest pin. |

A registered candidate has no release evidence until the actual assets and
Pages mirror pass these checks.

Download the assets into `dl/`. Extract the pack into `pkg/` and the reports
archive into `dl/`. Use the workflow revisions in `consumers/` and extract the
verified Logo compiler as `./logoc`. From the CrispLLVM checkout run

```sh
PACK_VERSION=0.6.1  # use 0.3.0, 0.4.0, 0.5.0 or 0.6.0 for an earlier release
PACK_SHA256=$(node tests/consumers/verify-release.mjs --select "$PACK_VERSION" | sed -n 's/^PACK_SHA256=//p')
export PACK_SHA256
(cd dl && sha256sum -c SHA256SUMS)
cmp dl/manifest.json pkg/manifest.json
node tests/consumers/verify-release.mjs dl "$PACK_VERSION"
mkdir -p evidence
node tests/consumers/crisplib-cases.mjs consumers/CrispLib pkg --manifest-sha256 "$PACK_SHA256" --report evidence/crisplib.json
node tests/consumers/crisplogo-cases.mjs consumers/CrispLogo ./logoc pkg --manifest-sha256 "$PACK_SHA256" --report evidence/crisplogo.json
node tests/consumers/crispbasic-cases.mjs consumers/crispbasic pkg --manifest-sha256 "$PACK_SHA256" --report evidence/crispbasic.json
node tests/consumers/check-evidence.mjs --required dl/manifest.json "$PACK_SHA256" "$PACK_VERSION" > required.txt
if grep -Fxq crispbasic-input required.txt; then
  node tests/consumers/crispbasic-input.mjs consumers/crispbasic pkg --manifest-sha256 "$PACK_SHA256" --report evidence/crispbasic-input.json
fi
node tests/consumers/check-evidence.mjs evidence "$PACK_SHA256" "$PACK_VERSION" dl/manifest.json
```

- **CrispLib** requires 47 successful programs with the reviewed file names,
  translation units and stdout.
- **CrispLogo** compares stdout, stderr and exit status with 15 native programs.
  Only the nonterminating `occupied-loop.lgo` may time out on the native side.
- **CrispBASIC** checks 1,270 binary64 outputs and diagnostics, plus the exact
  compiled-route refusal of a dynamic entry into an ELSE tail. The exporter
  rejects 50 inputs before compilation. Its historical cohort retains one
  skipped fixture requiring console input.
  The separate native compiler mode accepts a runtime directory and cannot
  produce a release report.
- **CrispBASIC INPUT** is required for v0.6.0 and any verified manifest with
  buffered stdin. Its four runs check the interpreter transcript, changed
  input, early EOF and changed source; a fifth check requires the located
  exporter diagnostic. This separate receipt covers the historical input skip.

After a successful Pages deployment, the workflow follows the tag, commit and
main run in [the release request](../../.github/release.json). A manual run
can also select a pinned version. Existing reports must pass the same cohort
checks. A complete set skips the probes only after every manifest-required
report passes. A partial set triggers a fresh read-only run and a check of
the combined reports. The separate attachment job verifies the transferred
manifest and reports again and checks any concurrently uploaded reports before
adding missing files. It does not replace existing release assets. Older
versions keep their three-report contract. New package versions require the
verified manifest even when checking saved receipts locally. The individual
consumer projects own final admission of the compiler route.

## Strict C89 and shared vectors

The [release replay](../../.github/workflows/consumer-replay.yml) checks
the three published reports for each of v0.3.0, v0.4.0 and v0.5.0.
It regenerates the ordinary v0.5.0 CrispLib report and compares it byte
for byte with the published file. The `crisplib-v0.5.0` Actions artifact
contains this report and the strict results. Release assets stay unchanged.

For a local repeat, use the extracted `pkg/` and `PACK_SHA256` above.
Use a clean [CrispLib checkout](https://github.com/CrispStrobe/CrispLib/tree/299575392106af5ddc13319bd00033cd95522065)
at the pinned revision. Run from the CrispLLVM repository root.

```sh
npm ci --ignore-scripts --no-audit --no-fund
node tests/consumers/crisplib-strict.mjs consumers/CrispLib pkg \
  --manifest-sha256 "$PACK_SHA256" --report strict.json
```

The probe passes `-std=c89 -pedantic-errors -Wall -Wextra -Werror`
directly to the packaged Clang in Node. The released Worker API stays
unchanged. Three failing compilations check strict syntax, unused variables
and unused parameters. Every successful test must exit as expected with
empty stderr and complete output.

- **WASI** runs the same 47 programs, then enables the eight `WITH_*`
  size fixtures and checks their actual output. The ninth variant defines
  `CRISP_BMP280_FIXED32` for the device test and its library sources.
  CrispLib's assertions check 10,065 daPa in the default build and
  10,066 daPa in the fixed-point build. Both expect 25.08 °C.
- **WASI and simulated RV32** link ten CrispLib modules to the same
  [C89 client](crisplib-vectors.c). It checks 284 known answers from
  eleven TSV files, including the calendar and GCD rows that an empty
  stdin cannot exercise. It checks the widths and signedness of the
  public C types. Both targets use ILP32. Plain `char` is signed on
  WASI and unsigned on RV32. Changing the BCD input in a header must
  change the exit code from 42 to 48. A bad edit must point to the
  header and leave no executable.

The [general build](../../.github/workflows/build.yml) also writes
`crisplib-strict.json` at the root of the `llvm-01-qualification`
artifact. Its package digest comes from the comparison of both build
roots. The report records the compiler, CrispLib and board revisions,
program hashes, target results and failure diagnostics.

### v0.6.1 tag qualification

The [v0.6.1 tag build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49122988131)
passed with the same strict C89 and shared-vector checks. The retained
[strict receipt](../../reports/crisplib-0.6.1-strict.json) identifies source
`3092ee5f34b8a6a2df91f9eff43df1aa3d7ce6c3`, package `0.6.1` and manifest
`3165971c11cc11074bc7c68db43978ad981bf5d6e400a19de6e99c1dbb53da55`. This is separate from the ordinary
[`crisplib.json`](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.1/crisplib.json)
attached to the release. The v0.6.0 evidence below retains its original identity.

### v0.6.0 tag qualification

The [v0.6.0 tag build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49085649128)
produced the retained [strict receipt](../../reports/crisplib-0.6.0-strict.json).
It identifies package `0.6.0`, source `a20c9ed0c9c9f893c6511cc543c2ba888ac7b634`
and the stable manifest pin. All 47 ordinary programs and nine enabled
variants passed under strict C89, for 56 WASI programs. The 284 shared
vectors passed on WASI and RV32 before and after the header edit, returning
42 and 48. Both targets diagnosed the invalid edit at `edit.h:1:2`, and
the three strict syntax/unused-variable/unused-parameter controls passed.

This extended receipt is distinct from the 47-program default
[`crisplib.json`](https://github.com/CrispStrobe/CrispLLVM/releases/download/v0.6.0/crisplib.json)
attached to the release. The retained strict receipt preserves the tagged
qualification evidence after the Actions artifact expires.

### Local comparison on 2026-12-12

Node 22.12.0 on Linux x86-64 ran the same probe against the
[v0.4.0 archive](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.4.0)
and the original `llvm-01-qualification` package from
[main run 48941474097](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48941474097).
The latter is a preflight of commit `48205f5`. The release version and
manifest were left unchanged.

| Input | SHA-256 of the strict JSON report |
| --- | --- |
| v0.4.0, adapter 0.7.0 | `531330446310d0faea9632d953b339d1d7947b167929b92ad89bb8759f5337ac` |
| 0.0.0-ci.48205f553957, adapter 0.8.0 | `0221d87a205e0ab59323dda18c473ac1ded96b58b68a890f3ca9e4c39fdbaf41` |

All 60 executable hashes matched between the two packages. These cover
47 original programs, nine additional builds and four vector runs.
Each vector run checked 284 answers. The two RV32 runs took 26,322
simulated instructions each. Both targets diagnosed the invalid edit
at line 1, column 2 of `edit.h`. The default v0.4.0 report matched
the published file byte for byte.

Node 24.24.0 on Linux x86-64 repeated both probes on the 287-file package
from the [v0.5.0 tag build](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48996433719)
using the published manifest pin. The default report matched the
[Pages run's CrispLib report](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49001589525)
byte for byte. The strict report SHA-256 was
`91fc7ef92cd5df566a77404d812407471cba5b4a522d66f83fd4c1eacf1e1f19`.
All 60 executable hashes matched the [v0.4.0 replay](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48980457614).

### Checking a saved set of reports

`check-evidence.mjs` checks the package and adapter identities, the Logo
compiler hash and the cases and outcomes in each report. The sorted
case digests agree across v0.3.0 through v0.6.0. Review them again when
changing the consumer revisions. Logo's native and Wasm results must
agree byte for byte before removing the checkout prefix from diagnostic
paths for comparison across machines.

Run `node tests/consumers/check-evidence.test.mjs` for synthetic controls.
Append directories containing the three published JSON files to repeat
the historical-cohort controls for v0.3.0–v0.5.0. For v0.6.0, use
`node tests/consumers/check-evidence.mjs evidence "$PACK_SHA256" "$PACK_VERSION" dl/manifest.json`
as shown above, with all four receipts and the exact verified manifest.
The controls cover reordered results, changed cases, duplicates, incorrect
outcomes, mismatched identities and missing or altered INPUT evidence.
