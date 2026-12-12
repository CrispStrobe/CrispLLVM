# Preparing an optional classic ESP32 compiler release

The [ESP32 browser workflow](../.github/workflows/xtensa-browser.yml) builds
two independent Clang/LLD toolchains and compares their output. Its offline
job compiles and boots six programs in each of Chromium, Firefox and WebKit,
comparing their loaded memory and execution with a separate Linux reference.
The [release verifier](../scripts/xtensa-release.mjs) checks those artifacts
and prepares a distribution from the exact qualified package.

The current qualified package is **0.1.0-dev**, from
[run 49008516394](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49008516394)
at `7afe4c2ebdd9e440ecd520896a75b6e73877b43d`. The verifier can inspect
development packages, but publication requires a stable version qualified
with the same version embedded in its manifest and adapter. No ESP32 release
request has been made. Its profile is freestanding C11 for the RAM-loaded
classic ESP32 simulator; editor integration, hardware, ESP-IDF, Arduino,
ESP8266 and ESP32-S3 acceptance remain separate.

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

First set a stable version in the [package recipe](../packs/xtensa/package.mjs)
and complete fresh qualification. Changing `0.1.0-dev` to `0.1.0` changes
the adapter and manifest; a release must use the newly qualified bytes.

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
profile. The index remains empty until a stable ESP32 release exists.
The general, MOS and Z80 version indexes remain independent.

**First-publication acceptance remains open:** add the reviewed Xtensa
release pin and a live Pages install/offline-reload/compile/boot check to the
consumer suite. The existing Pages job exercises the general, MOS and Z80
packages. A successful mirror deployment alone does not establish a live
ESP32 installation or downstream editor acceptance.
