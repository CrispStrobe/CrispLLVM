#!/usr/bin/env node
// Rebuild the GitHub Pages mirror from every published release.
//   node scripts/build-pages.mjs <siteDir>      (needs GH_TOKEN and the gh CLI)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const site = process.argv[2];
const repo = process.env.GITHUB_REPOSITORY || 'CrispStrobe/CrispLLVM';
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8' });
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

rmSync(site, { recursive: true, force: true });
mkdirSync(join(site, 'packs'), { recursive: true });
writeFileSync(join(site, '.nojekyll'), '');
const releases = JSON.parse(gh('release', 'list', '-R', repo, '--limit', '200', '--json', 'tagName,isDraft,publishedAt'))
  .filter((r) => !r.isDraft && /^v\d/.test(r.tagName));
const index = [];
for (const r of releases) {
  const version = r.tagName.slice(1);
  const dl = join(site, '..', `dl-${version}`);
  rmSync(dl, { recursive: true, force: true });
  gh('release', 'download', r.tagName, '-R', repo, '-D', dl, '-p', 'SHA256SUMS', '-p', 'manifest.json', '-p', `crispllvm-wasm-minimal-${version}.tar.gz`);
  const sums = Object.fromEntries(readFileSync(join(dl, 'SHA256SUMS'), 'utf8').trim().split('\n').map((l) => l.split(/\s+/).reverse()));
  for (const f of readdirSync(dl).filter((x) => x !== 'SHA256SUMS')) {
    if (sums[f] !== sha(join(dl, f))) throw new Error(`${r.tagName}: ${f} does not match SHA256SUMS`);
  }
  const dir = join(site, 'packs', version);
  mkdirSync(dir, { recursive: true });
  execFileSync('tar', ['-xzf', join(dl, `crispllvm-wasm-minimal-${version}.tar.gz`), '-C', dir]);
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  if (sha(join(dir, 'manifest.json')) !== sha(join(dl, 'manifest.json'))) throw new Error(`${r.tagName}: archive manifest differs from release manifest`);
  const listed = new Set(['manifest.json', ...manifest.files.map((f) => f.path)]);
  for (const f of manifest.files) {
    const p = join(dir, f.path);
    if (statSync(p).size !== f.bytes || sha(p) !== f.sha256) throw new Error(`${r.tagName}: ${f.path} does not match its manifest`);
  }
  const extra = readdirSync(dir, { recursive: true }).filter((p) => statSync(join(dir, p)).isFile() && !listed.has(p));
  if (extra.length) throw new Error(`${r.tagName}: unlisted files ${extra.join(', ')}`);
  index.push({ version, tag: r.tagName, publishedAt: r.publishedAt, url: `packs/${version}/`,
    manifestSha256: sha(join(dir, 'manifest.json')), llvm: manifest.inputs.llvm.release, files: manifest.files.length,
    bytes: manifest.files.reduce((n, f) => n + f.bytes, 0) });
  rmSync(dl, { recursive: true, force: true });
  console.log(`packs/${version}: ${manifest.files.length} files verified`);
}
writeFileSync(join(site, 'packs', 'index.json'), `${JSON.stringify({ schema: 'crispllvm-pack-index/1', packs: index }, null, 2)}\n`);
const rows = index.map((p) => `<tr><td><a href="${p.url}manifest.json">${p.version}</a></td><td>${p.llvm}</td><td>${(p.bytes / 1048576).toFixed(1)} MiB</td><td><code>${p.manifestSha256}</code></td></tr>`).join('\n');
writeFileSync(join(site, 'index.html'), `<!doctype html><meta charset="utf-8"><title>CrispLLVM packs</title>
<style>body{font:15px system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem}td,th{padding:.3rem .6rem;text-align:left}code{font-size:12px}</style>
<h1>CrispLLVM packs</h1><p>WASM-hosted Clang/LLD packs, mirrored from <a href="https://github.com/${repo}/releases">releases</a>. Machine-readable list: <a href="packs/index.json">packs/index.json</a>.</p>
<table><tr><th>Version</th><th>LLVM</th><th>Installed</th><th>Manifest SHA-256</th></tr>
${rows}</table>
`);
console.log(`site: ${index.length} packs, ${relative('.', site)}`);
