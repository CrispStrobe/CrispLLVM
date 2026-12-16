# Preparing an optional classic ESP32 compiler release

The [ESP32 browser workflow](../.github/workflows/xtensa-browser.yml) builds
two independent Clang/LLD toolchains and compares their output. Its offline
job compiles and boots six programs in each of Chromium, Firefox and WebKit,
comparing their loaded memory and execution with a separate Linux reference.
The [release verifier](../scripts/xtensa-release.mjs) checks those artifacts
and prepares a distribution from the exact qualified package.

## Published 0.1.1

[xtensa-v0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.1)
ships the `#45` retry-transfer and `#48` atomic storage activation fixes from
`20746e6c6d2f776a5c64c6debe146b160961b7a1` (browser qualification
[run 49818563880](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49818563880)).

| Published item | SHA-256 |
| --- | --- |
| `crispllvm-xtensa-esp32-0.1.1.tar.gz` | `568f6dd01dcbbabd60d8037ba10df1d59bf7de502f63b2b90125283e9f8ab44b` |
| `crispllvm-xtensa-esp32-0.1.1-evidence.tar.gz` | `8fd3eb9cef768958027b14f9c2ff027fb49bee54cc59b1f404707bf0e48a90b5` |
| `manifest.json` | `b9a71ed635438d2fb0966c0f3462d26844090e30a62ddd19d2f3ae90720eec35` |

Tier 2 Xtensa extension profiles (`esp32s2`, `esp32s3` `windowed`, and `esp8266` `call0`)
reuse this exact `xtensa-v0.1.1` Wasm binary via [packs/xtensa/extensions.mjs](../packs/xtensa/extensions.mjs)
and [packs/xtensa/qualify-extensions.mjs](../packs/xtensa/qualify-extensions.mjs).

## Published 0.1.0

[xtensa-v0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/xtensa-v0.1.0)
ships the stable package from `6245a6076b4e19aa4e1231c4d106e4ee56185fb3`.
[Run 49029999497](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49029999497)
qualified its two independent toolchains and six native comparisons in each
of Chromium 159.0.8154.6, Firefox 159.0 and WebKit 27.2. The
[publication workflow](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49075884248)
verified the four published assets, and the [Pages live check](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49076684312/job/150964085855)
installed the release, reloaded offline and booted all six images in Chromium.

| Published item | SHA-256 |
| --- | --- |
| `crispllvm-xtensa-esp32-0.1.0.tar.gz` (25,362,115 bytes) | `ec5898b6e1b1e94c274ffb95285d3a90fd6cc898b48e41e2c5acb0ead74ec677` |
| `crispllvm-xtensa-esp32-0.1.0-evidence.tar.gz` | `69aa3b80ba52f582b6175f7bb86caaf5c000e0e77f2716c98522d06b6450da5a` |
| `manifest.json` | `fb1e4d6aef30ab5901f531fc08f7f1c281e7807d44b9acbe9ac7c7ec167196ec` |
| Five-report checksum-list digest (`evidenceSha256`) | `efc7622bbf85ccf09bf028268f8f34d1409df4e423db2405d57e3a4975a555b8` |

The manifest describes 15 payload files totaling 69,820,875 installed bytes.
The evidence checksum-list digest is distinct from the compressed evidence
archive's digest. See the [download and installation guide](../packs/xtensa/README.md#using-the-published-package)
and [published release request](../.github/xtensa-release.json).

The profile is freestanding C11 for the RAM-loaded classic ESP32 simulator.
Editor integration, hardware, ESP-IDF, Arduino, ESP8266 and ESP32-S3 acceptance
remain separate. The following procedure applies to future qualified stable
versions as well; an older development package cannot be relabeled as stable.

## Inspect a candidate

Use Linux, Node 22.12 or newer, Git, GNU tar and gzip. Install the locked
JavaScript dependencies with `npm ci --ignore-scripts --no-audit --no-fund`.
The verifier reads the pinned board identity through the test harness; it
does not download the simulator, run LLVM or execute code from the candidate.

Use a checkout with the same package recipe as the browser run. Later shared
adapter changes alter the package, even when the compiler binaries match.
An old candidate must fail verification against a different recipe. The
original development artifact therefore needs its source-matching checkout,
with the release verifier available there for inspection.

Set `RUN` to the successful **ESP32 browser** run ID and download both
artifacts into fresh directories:

```sh
repo=CrispStrobe/CrispLLVM
gh api "repos/$repo/actions/runs/$RUN" > run.json
gh run download "$RUN" --repo "$repo" -n xtensa-development -D candidate
gh run download "$RUN" --repo "$repo" -n xtensa-browser-comparison -D evidence
XTENSA_CANDIDATE=candidate XTENSA_EVIDENCE=evidence \
  node scripts/xtensa-release.mjs
```

JavaScript callers can import
`prepare(candidateDirectory, evidenceDirectory)` from the verifier instead.

The check reconstructs the allowlisted package from the checkout and the
downloaded compiler files. It compares the manifest, bundled adapter,
original startup and linker script, notices and every payload byte. Missing,
extra or non-file members fail verification. The tool checksum report must
describe the same compiler files and pinned Espressif revision.

The evidence directory must contain exactly `native.json`, `tools.sha256`,
`chromium.json`, `firefox.json` and `webkit.json`. Every browser report must
identify this manifest, the same native report, an offline IndexedDB reload,
zero unexpected requests, the refusal checks and all six native comparisons.
Loaded IRAM and DRAM, symbols, relocations and observed execution must agree
with the reference. Full ELF hashes must also agree across the three
browsers. Native and browser ELF hashes may differ because their non-loaded
compiler metadata differs.

The output contains the version, `manifestSha256` and `evidenceSha256`.
The evidence digest covers a SHA-256 list of the five report files sorted by
name, using two spaces before each file name and a final LF on every line.
These local checks establish package consistency. Publication additionally
binds the digests to GitHub's successful run and the reviewed source history.

## Prepare a stable distribution

Set the stable version in the [package recipe](../packs/xtensa/package.mjs)
so the adapter and manifest carry the same version, then complete fresh hosted
qualification of those exact bytes. Finish all package, fixture and workflow
changes before that run; publication compares the entire `packs/xtensa/`
directory, including its README. Preserve the qualified commit in main's
ancestry with a merge commit, or qualify the resulting main commit again
after a squash or rebase. To reproduce the 0.1.0 publication gate, use its
qualified source checkout; later documentation edits are outside that
historical source snapshot.

Record the inspected values in `request.json`:

| Field | Required value |
| --- | --- |
| `tag` | `xtensa-v` followed by the qualified stable package version |
| `commit` | The run's full 40-character `head_sha` |
| `run` | The numeric GitHub run ID |
| `manifestSha256` | The inspected package manifest digest |
| `evidenceSha256` | The inspected evidence digest |

The verifier checks both repository identities, the exact ESP32 browser
workflow, successful completion and the source commit. The commit must be
an ancestor of the checkout, and the package/build inputs must still match
that revision.

```sh
XTENSA_CANDIDATE=candidate XTENSA_EVIDENCE=evidence \
  XTENSA_REQUEST=request.json XTENSA_RUN=run.json XTENSA_OUTPUT=release \
  node scripts/xtensa-release.mjs
(cd release && sha256sum -c SHA256SUMS)
```

The new output directory contains four files: a reproducible
`crispllvm-xtensa-esp32-<version>.tar.gz`, a separate evidence archive,
`manifest.json` and `SHA256SUMS`. The package archive contains the browser
payload directly at its root, including its manifest. Verify the archive
against the distribution's checksum list before extracting it into an empty
directory. The installer then checks each member against the pinned manifest.
An existing output directory is refused.

Run the local controls without compiler binaries:

```sh
node --test scripts/xtensa-release.test.mjs scripts/build-pages.test.mjs
```

They exercise package and evidence mutations, publication provenance and
archive reproducibility. Compiler qualification comes from the browser run.

## Publish and verify the mirror

After the stable candidate has merged, submit the reviewed request as the
only change in a PR to `main`, at `.github/xtensa-release.json`.
The [publication workflow](../.github/workflows/xtensa-release.yml) fetches
the run metadata directly from GitHub and verifies both original artifacts.
Changes to release controls alone run their tests and never replay an old
request.

Only a main-branch push changing the request alone can publish. It repeats
verification, tags the qualified commit, publishes the four assets, downloads
them again and requires byte-for-byte agreement before refreshing Pages.
Retries refuse an existing tag or asset mismatch.

The [mirror builder](../scripts/build-pages.mjs) keeps this optional family
under `packs/xtensa/<version>/`, with its own `packs/xtensa/index.json`.
It checks the release checksums, manifest, complete payload and classic ESP32
profile. The [Xtensa index](https://crispstrobe.github.io/CrispLLVM/packs/xtensa/index.json)
now includes 0.1.0. The general, MOS and Z80 version indexes remain independent.

The [consumer suite](../tests/consumers/README.md#classic-esp32-010-and-mirror)
contains the reviewed 0.1.0 release pin, complete native reference and six
hosted ELF digests. The ESP32 browser job repeats the Pages journey against
its newly assembled candidate before storing `xtensa-candidate-install`.
The deployment job repeats it against the public mirror after deployment.
An empty Xtensa index is skipped only while no release has been requested;
after that, a missing or unreviewed deployment fails.

The check installs the package from a separate origin, closes the test servers,
reloads offline and builds at `-O0`, `-Os` and `-O2`. Each header edit changes
42 to 48, and a located C error must leave the same Worker usable. Full hosted
ELF hashes must match the reviewed images. The separate LabWired check compares
loaded IRAM and DRAM, exported symbols, relocations, UART output, return values,
stack use and all nine calls with the pinned native reference. The native ELF's
non-loaded compiler metadata may differ.

**0.1.0 supplier publication and live-install acceptance are complete.** The
[publication](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49075884248) and
[live Pages receipt](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49076684312/job/150964085855) identify the
released package. Downstream editor and hardware acceptance remain separate.

To repeat the live installation check with the locked JavaScript dependencies
and Chromium installed, run from the repository root:

```sh
node scripts/inputs.mjs harness
node tests/consumers/verify-pages.mjs --family xtensa --version 0.1.0
```

Its JSON receipt must report `source: "pages"`, the reviewed manifest digest,
six successful cases, three located diagnostics and zero offline requests.
Add `--pack /path/to/extracted/pack` to repeat the same journey against an
archive; that receipt identifies `source: "local-pack"` instead.
