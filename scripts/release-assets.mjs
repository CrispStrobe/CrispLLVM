#!/usr/bin/env node
// Turn a CI run's artifacts into release assets: the pack archive, its manifest
// (identical to the one inside the archive), SHA256SUMS and the qualification
// reports. GitHub Pages mirrors every release as packs/<version>/ (pages.yml).
//   node scripts/release-assets.mjs <downloadDir> <tag> <outDir>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifyReports } from './verify-reports.mjs';

const [dl, tag, out] = process.argv.slice(2);
if (!/^v\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(tag)) throw new Error(`tag ${tag} is not v<semver>`);
const version = tag.slice(1);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const work = join(out, '..', 'release-work');
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
execFileSync('tar', ['-xf', join(dl, 'pkg-a', 'pkg-a.tar'), '-C', work]);
const pkg = join(work, 'pkg');
const manifest = JSON.parse(readFileSync(join(pkg, 'manifest.json'), 'utf8'));
// CI assembles with version 0.0.0-ci.<sha>; the release build must carry the tag's version.
if (manifest.version !== version) throw new Error(`package version ${manifest.version} does not match tag ${tag}`);

cpSync(join(pkg, 'manifest.json'), join(out, 'manifest.json'));
const archive = `crispllvm-wasm-minimal-${version}.tar.gz`;
execFileSync('tar', ['--sort=name', '--owner=0', '--group=0', '--numeric-owner', '--mtime=@0', '-czf', join(out, archive), '-C', pkg, '.']);

const reports = join(out, 'reports');
mkdirSync(reports);
for (const d of readdirSync(dl)) {
  const r = join(dl, d, 'reports');
  if (existsSync(r)) for (const f of readdirSync(r)) cpSync(join(r, f), join(reports, f));
}
const manifestSha256 = createHash('sha256').update(readFileSync(join(out, 'manifest.json'))).digest('hex');
verifyReports(reports, manifest, manifestSha256);
execFileSync('tar', ['-czf', join(out, `qualification-reports-${version}.tar.gz`), '-C', out, 'reports']);
const summary = execFileSync('node', [join(import.meta.dirname, 'summarize.mjs'), reports], { encoding: 'utf8' });
rmSync(reports, { recursive: true });

const sums = readdirSync(out).sort().map((f) => `${createHash('sha256').update(readFileSync(join(out, f))).digest('hex')}  ${f}`);
writeFileSync(join(out, 'SHA256SUMS'), `${sums.join('\n')}\n`);
writeFileSync(join(out, 'NOTES.md'), [
  `Browser pack: Clang + LLD ${manifest.inputs.llvm.release} (${manifest.inputs.llvm.commit.slice(0, 12)}), targets:`,
  ...Object.entries(manifest.targets || {}).map(([id, t]) => `- \`${id}\` (${t.profile}${t.machine ? `; ${t.machine}` : ''})`),
  '',
  `built in ${manifest.inputs.buildContainer} from ${process.env.GITHUB_SHA || 'unknown commit'}.`,
  '',
  `Manifest SHA-256: \`${manifestSha256}\`. Install from https://crispstrobe.github.io/CrispLLVM/packs/${version}/ (CORS-enabled mirror of this release).`,
  '',
  summary,
].join('\n'));
rmSync(work, { recursive: true, force: true });
console.log(`release assets in ${out}: ${readdirSync(out).length} files`);
