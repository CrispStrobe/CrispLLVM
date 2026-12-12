# LLVM-08 consumer evidence

The probes run the extracted pack's adapter, compiler, linker and console runner
in Node. The consumer sources stay in their own repositories. Results from CI
packages are preflight checks. Release evidence requires the downloaded release
archive, its manifest pin and a byte-identical Pages manifest.

## Install v0.4.0 from the live mirror

This browser test downloads the entire five-target pack, about
99 MiB before HTTP compression. Use a host with Playwright browser
dependencies. At the repository root run

```sh
npm ci --ignore-scripts
npx playwright install chromium
node tests/consumers/verify-pages.mjs --browser chromium --version 0.4.0
```

Choose `chromium`, `firefox` or `webkit` with `--browser`. Use `--executable`
for an explicit browser path or `--use-proxy` to opt into `HTTPS_PROXY`.
A fresh browser context verifies the manifest pin and single-file adapter,
installs from Pages via CORS and checks IndexedDB. The test closes its
loopback server and goes offline **before reloading**. A service worker
supplies only the empty HTML document. The new page verifies the saved
adapter again and starts a fresh compiler Worker. Any HTTP request outside
the shell navigation fails the test, including a blocked fetch.

The check requires two different libc++
builds printing sorted words and exiting with 42 and 54, the second active
parameter of a C call and an RV32 ELF with a DWARF line section.

The test prints a JSON receipt on success. It checks the deployed package
separately from the full browser reload suites and hardware-specific
debugger tests. Linux WebKit is a separate host from native Safari.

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

## Check the adapter 0.8.0 candidate offline

[Main run 48941474097](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48941474097)
built commit `48205f55395781db45ad6d8fa37dd7f240ba590b` twice. Both packs
contain 287 payload files totaling 104,096,725 bytes. The CI package version
is `0.0.0-ci.48205f553957`. Its pin and the projected v0.5.0 pin differ.

| Manifest | SHA-256 |
| --- | --- |
| Original CI build | `c2020bc8214b024583fd094916420ad68f8196709a62dd293a28aecea548f269` |
| Projection with only the version set to 0.5.0 | `fc261c0e8d072383a44f36f4546d7dc2ebad50509c8dcb08767c724a9d9d90ff` |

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

A local result has `source: "main-build"`. It cannot stand in for a Pages
result. After publication, omit `--candidate` and keep `--version 0.5.0`
to check the deployed compiler and its release digest. The default version
remains 0.4.0. The release workflow still follows the selected tag in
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
