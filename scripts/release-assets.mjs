#!/usr/bin/env node
// Turn a CI run's artifacts into release assets: the pack as one archive, its
// manifest, the members flat (so an application can install straight from the
// release URL), SHA256SUMS and the qualification reports.
//   node scripts/release-assets.mjs <downloadDir> <tag> <outDir>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dl, tag, out] = process.argv.slice(2);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const work = join(out, '..', 'release-work');
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
execFileSync('tar', ['-xf', join(dl, 'pkg-a', 'pkg-a.tar'), '-C', work]);
const pkg = join(work, 'pkg');
const manifest = JSON.parse(readFileSync(join(pkg, 'manifest.json'), 'utf8'));
const version = tag.replace(/^v/, '');
if (!manifest.version.startsWith('0.0.0-ci.')) throw new Error(`unexpected package version ${manifest.version}`);

// Release assets are a flat namespace: members keep their path with '/' -> '__'.
const flat = (p) => p.replaceAll('/', '__');
for (const f of manifest.files) cpSync(join(pkg, f.path), join(out, flat(f.path)));
const release = { ...manifest, releaseTag: tag, releaseVersion: version, assetName: Object.fromEntries(manifest.files.map((f) => [f.path, flat(f.path)])) };
writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(release, null, 2)}\n`);
const archive = `crispllvm-wasm-minimal-${version}.tar.gz`;
execFileSync('tar', ['--sort=name', '--owner=0', '--group=0', '--numeric-owner', '--mtime=@0', '-czf', join(out, archive), '-C', work, 'pkg']);

const reports = join(out, 'reports');
mkdirSync(reports);
for (const d of readdirSync(dl)) {
  const r = join(dl, d, 'reports');
  if (existsSync(r)) for (const f of readdirSync(r)) cpSync(join(r, f), join(reports, f));
}
execFileSync('tar', ['-czf', join(out, `qualification-reports-${version}.tar.gz`), '-C', out, 'reports']);
const summary = execFileSync('node', [join(import.meta.dirname, 'summarize.mjs'), reports], { encoding: 'utf8' });
rmSync(reports, { recursive: true });

const sums = readdirSync(out).sort().map((f) => `${createHash('sha256').update(readFileSync(join(out, f))).digest('hex')}  ${f}`);
writeFileSync(join(out, 'SHA256SUMS'), `${sums.join('\n')}\n`);
writeFileSync(join(out, 'NOTES.md'), [
  `Minimal browser pack: Clang + LLD ${manifest.inputs.llvm.release} (${manifest.inputs.llvm.commit.slice(0, 12)}) for wasm32-unknown-unknown freestanding C,`,
  `built in ${manifest.inputs.buildContainer} from ${process.env.GITHUB_SHA || 'unknown commit'}.`,
  '',
  'Install from this release by fetching `manifest.json` and each member by its `assetName`; every member is pinned by length and SHA-256 in the manifest.',
  '',
  summary,
].join('\n'));
rmSync(work, { recursive: true, force: true });
console.log(`release assets in ${out}: ${readdirSync(out).length} files`);
