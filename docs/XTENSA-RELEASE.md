# Preparing an optional classic ESP32 compiler release

The [ESP32 browser workflow](../.github/workflows/xtensa-browser.yml) builds
two independent Clang/LLD toolchains and compares their output. Its offline
job compiles and boots six programs in each of Chromium, Firefox and WebKit,
comparing their loaded memory and execution with a separate Linux reference.
The [release verifier](../scripts/xtensa-release.mjs) checks those artifacts
and prepares a distribution from the exact qualified package.

The first hosted qualified package was **0.1.0-dev**, from
[run 49008516394](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49008516394)
at `7afe4c2ebdd9e440ecd520896a75b6e73877b43d`. The current recipe is a
**0.1.0 candidate**, including the later shared installer. Fresh local runs
of Chromium 158, Firefox 159 and WebKit 27.2 each reproduced all six native
results with no unexpected offline requests. The candidate contains 15
payload files totaling 69,820,875 bytes, with manifest SHA-256
`fb1e4d6aef30ab5901f531fc08f7f1c281e7807d44b9acbe9ac7c7ec167196ec`.

These local checks reuse the byte-verified hosted toolchains and unchanged
native reference. A fresh successful hosted run of the stable recipe is still
required for publication. The verifier can inspect development packages but
cannot relabel their version. No ESP32 release request has been made.
The profile is freestanding C11 for the RAM-loaded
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

The [package recipe](../packs/xtensa/package.mjs) now embeds `0.1.0` in the
adapter and manifest. Complete fresh hosted qualification of those exact
bytes. Finish all package, fixture and workflow changes before that run;
publication compares the entire `packs/xtensa/` directory, including its
README. Preserve the qualified commit in main's ancestry with a merge commit,
or qualify the resulting main commit again after a squash or rebase.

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

The [consumer suite](../tests/consumers/README.md#classic-esp32-candidate-and-mirror)
contains the reviewed 0.1.0 candidate pin, complete native reference and six
hosted ELF digests. The ESP32 browser job repeats the Pages journey against
its newly assembled candidate before storing `xtensa-candidate-install`.
The deployment job repeats it against the public mirror once a release exists.
An empty Xtensa index is skipped only while no release has been requested;
after that, a missing or unreviewed deployment fails.

The check installs the package from a separate origin, closes the test servers,
reloads offline and builds at `-O0`, `-Os` and `-O2`. Each header edit changes
42 to 48, and a located C error must leave the same Worker usable. Full hosted
ELF hashes must match the reviewed images. The separate LabWired check compares
loaded IRAM and DRAM, exported symbols, relocations, UART output, return values,
stack use and all nine calls with the pinned native reference. The native ELF's
non-loaded compiler metadata may differ.

**First-publication acceptance remains open:** the implementation and local
candidate checks do not replace fresh hosted qualification, the separate
request, verified publication or a live Pages receipt. Downstream editor and
hardware acceptance remain separate.
