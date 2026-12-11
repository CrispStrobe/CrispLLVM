# LLVM-08 consumer evidence

The probes run the extracted pack's adapter, compiler, linker and console runner
in Node. The consumer sources stay in their own repositories. Results from CI
packages are preflight checks. Release evidence requires the downloaded release
archive, its manifest pin and a byte-identical Pages manifest.

## Repeat the v0.3.0 run

Use Linux x86-64 with Node 22.12 or newer, Clang and unzip. The
[workflow](../../.github/workflows/consumer-evidence.yml) pins the three consumer
commits and the hashes of the Logo compiler ZIP and executable. Its manifest
pin comes from the two clean builds in [run 48728361365](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48728361365)
with only the package version set to `0.3.0`. Any difference stops qualification.

Download the assets into `dl/`. Extract the pack into `pkg/` and the reports
archive into `dl/`. Use the workflow revisions in `consumers/` and extract the
verified Logo compiler as `./logoc`. From the CrispLLVM checkout run

```sh
export PACK_SHA256=527242d220700e02f58b95ba425cb378f1c2f15462532cc967e7326d32dddc4b
(cd dl && sha256sum -c SHA256SUMS)
cmp dl/manifest.json pkg/manifest.json
node tests/consumers/verify-release.mjs dl
mkdir -p evidence
node tests/consumers/crisplib-cases.mjs consumers/CrispLib pkg --manifest-sha256 "$PACK_SHA256" --report evidence/crisplib.json
node tests/consumers/crisplogo-cases.mjs consumers/CrispLogo ./logoc pkg --manifest-sha256 "$PACK_SHA256" --report evidence/crisplogo.json
node tests/consumers/crispbasic-cases.mjs consumers/crispbasic pkg --manifest-sha256 "$PACK_SHA256" --report evidence/crispbasic.json
node tests/consumers/check-evidence.mjs evidence "$PACK_SHA256" 0.3.0
```

- **CrispLib** requires all 47 C programs to exit successfully.
- **CrispLogo** compares stdout, stderr and exit status with 15 native programs.
  Only the nonterminating `occupied-loop.lgo` may time out on the native side.
- **CrispBASIC** checks 1,270 binary64 outputs and diagnostics, plus the exact
  compiled-route refusal of a dynamic entry into an ELSE tail. The exporter
  rejects 50 inputs before compilation. One fixture requires console input.
  The separate native compiler mode accepts a runtime directory and cannot
  produce a release report.

After a successful Pages deployment, the workflow checks the release, runs the
probes in a read-only job and attaches all three reports in a separate job.
It leaves existing reports intact. The individual consumer projects own final
admission of the compiler route.
