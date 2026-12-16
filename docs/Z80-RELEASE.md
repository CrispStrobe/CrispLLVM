# Preparing an optional Z80 compiler release

[The Z80 browser workflow](../.github/workflows/z80-browser.yml) compares two
independent builds and tests the package in Chromium, Firefox and WebKit.
[The preparation script](../scripts/z80-release.mjs) checks the resulting
artifacts and can create local distribution files. It cannot publish, create
a tag, change Pages or update the general or MOS compiler.

## Published releases

| Release | Archive SHA-256 | Manifest SHA-256 | Qualification |
| --- | --- | --- | --- |
| [z80-v0.1.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.1) (`#45`/`#48` fixes) | `ae01e7b965df8d0b25eea02fa2b1337185618038c93aa6cec2b023ca57495f27` | `bba616b256ed51331108f0fc88f2e4aec15fb88acaf02c8f66d62e67ddfa03c4` | [run 49818557073](https://github.com/CrispStrobe/CrispLLVM/actions/runs/49818557073) |
| [z80-v0.1.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/z80-v0.1.0) | `2f688a7fc03e8edb8763f4ec2785760b075385118b52fbe63f67f4d77d815641` | `02857d28a596c517e6e66002db1cb8cf6504e15ec009b39ae2db1effb3c53408` | [run 48969927323](https://github.com/CrispStrobe/CrispLLVM/actions/runs/48969927323) |

Brickwright retro Z80 profiles (`cpc6128`, `cpc6128-rom`, `zx48-rom`, `zx48-tap`, `zx128-tap`)
reuse the pinned `z80-v0.1.1` Wasm binary via [packs/z80/extensions.mjs](../packs/z80/extensions.mjs)
and [packs/z80/qualify-retro.mjs](../packs/z80/qualify-retro.mjs).

## Inspect the candidate

Use Linux with Node 22.12+, Git, GNU tar and gzip. Run from the repository
root with the same Z80 sources and pinned inputs as the qualification run.
Set `RUN` to the successful **Z80 browser** run ID and use fresh directories.

```sh
repo=CrispStrobe/CrispLLVM
gh api "repos/$repo/actions/runs/$RUN" > run.json
gh run download "$RUN" --repo "$repo" -n z80-development -D candidate
gh run download "$RUN" --repo "$repo" -n z80-browser-comparison -D evidence
node scripts/z80-release.mjs candidate evidence
```

This read-only check reconstructs the allowlisted package from the checkout
and the downloaded compiler and runtime. It verifies the tool checksums,
runtime hashes, notices, manifest, inventory, client, Worker and package
checksum list. It compares the three browsers' 36 project results and six
single-file adapter results with the native ROM and COM runs. Each engine must
report an IndexedDB installation, zero unexpected requests and recovery to 54.

The output gives the version and three SHA-256 values. `manifestSha256`
identifies the installed compiler. `checksumsSha256` covers the full package's
`SHA256SUMS`. `evidenceSha256` covers a SHA-256 list of the five reports,
sorted by file name, with two spaces and a final LF on each line. The two
input directories alone cannot establish GitHub provenance. Review the
successful run and its inventory before pinning these values.

## Prepare a stable distribution

Version `0.1.0` in [package.json](../packs/z80/package.json) identifies the
first release candidate. It does not indicate publication. The artifact keeps
the workflow name `z80-development` throughout qualification. The client and
Worker embed the version, so an earlier `0.1.0-dev` run can only be inspected.
Changing a version requires a fresh browser qualification and inspection.

Record the reviewed digest values in `request.json` with `tag` set to
`z80-v<version>`, `commit` set to the 40-character run head SHA and `run`
set to the numeric run ID. Use the GitHub API response fetched above for
`run.json`. The commit must be in this checkout's history. The script also
checks the workflow path, repository, successful conclusion and source diff.

```sh
node scripts/z80-release.mjs candidate evidence request.json run.json release
(cd release && sha256sum -c SHA256SUMS)
```

The script creates a new directory with the compiler and evidence in separate
reproducible `.tar.gz` archives, plus `manifest.json`, `inventory.json` and
`SHA256SUMS`. Extract the compiler archive in an empty directory and run
`sha256sum -c SHA256SUMS` there to check its individual members.
[The client example](../packs/z80/README.md#try-a-development-build) uses that
directory layout.

Run `node --test scripts/z80-release.test.mjs` for the packaging controls.
Their temporary fixtures exercise rejection and reproducibility without
compiling Z80 code. Only the browser workflow supplies compiler qualification.

## Publish a reviewed request

After the browser candidate has merged, propose the reviewed `request.json`
as the only change in a PR to `main`, at `.github/z80-release.json`.
The [release workflow](../.github/workflows/z80-release.yml) fetches the
run metadata directly from GitHub and verifies both artifacts on the PR.
Changes to the workflow, release scripts or mirror alone run the local controls.

Only a push that changes the request alone on `main` can publish. The workflow
repeats verification, tags the qualified compiler commit, compares all five
downloaded assets with the verified distribution and then refreshes Pages.
Retries stop on any tag or file mismatch. Existing assets stay unchanged.

## Check the public mirror

After deployment, compare the release manifest to the same version under
`packs/z80/`. The [Z80 index](https://crispstrobe.github.io/CrispLLVM/packs/z80/index.json)
lists only published Z80 versions. Each version directory contains the
contents of `pack/` from the distribution. Use the release archive for
the modular client, its embedded pin and the inventory.

```sh
version=$(jq -er .version release/manifest.json)
curl -fsS "https://crispstrobe.github.io/CrispLLVM/packs/z80/$version/manifest.json" -o mirror.json
cmp release/manifest.json mirror.json
```
