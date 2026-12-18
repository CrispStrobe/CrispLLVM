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
// MOS archives include ./pack, while Z80's sorted file list starts with pack/.
// Xtensa and the general compiler contain their payload at the archive root.
// Only the browser payload belongs on Pages. Each family has its own index.
const families = {
  mos: { name: 'crispllvm-mos-eater', label: 'MOS', extract: ['--strip-components=2', './pack'] },
  'mos-nes': { name: 'crispllvm-mos-nes', label: 'MOS NES', extract: ['--strip-components=2', './pack'] },
  m68k: { name: 'crispllvm-m68k', label: 'M68k', extract: ['--strip-components=2', './pack'] },
  z80: { name: 'crispllvm-z80', label: 'Z80', extract: ['--strip-components=1', '--wildcards', 'pack/*'] },
  xtensa: { name: 'crispllvm-xtensa-esp32', label: 'Xtensa', extract: [] },
  'aarch64-i386': { name: 'crispllvm-aarch64-i386', label: 'AArch64/i386', extract: [] },
};
const releases = JSON.parse(gh('release', 'list', '-R', repo, '--limit', '200', '--json', 'tagName,isDraft,isPrerelease,publishedAt'))
  .filter(r => !r.isDraft && !r.isPrerelease);
const index = [];
for (const r of releases) {
  const match = /^(?:(mos-nes|mos|m68k|z80|xtensa|aarch64-i386)-)?v(\d+\.\d+\.\d+)$/.exec(r.tagName);
  if (!match) continue;
  const [, family, version] = match;
  const spec = families[family];
  const key = family ? family + '/' + version : version;
  const name = spec?.name ?? 'crispllvm-wasm-minimal';
  const archive = name + '-' + version + '.tar.gz';
  const dl = join(site, '..', `dl-${r.tagName}`);
  rmSync(dl, { recursive: true, force: true });
  gh('release', 'download', r.tagName, '-R', repo, '-D', dl, '-p', 'SHA256SUMS', '-p', 'manifest.json', '-p', archive);
  const sums = Object.fromEntries(readFileSync(join(dl, 'SHA256SUMS'), 'utf8').trim().split('\n').map((l) => l.split(/\s+/).reverse()));
  for (const f of readdirSync(dl).filter((x) => x !== 'SHA256SUMS')) {
    if (sums[f] !== sha(join(dl, f))) throw new Error(`${r.tagName}: ${f} does not match SHA256SUMS`);
  }
  const dir = join(site, 'packs', key);
  mkdirSync(dir, { recursive: true });
  execFileSync('tar', ['-xzf', join(dl, archive), '-C', dir,
    ...(spec?.extract ?? [])]);
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  if (sha(join(dir, 'manifest.json')) !== sha(join(dl, 'manifest.json'))) throw new Error(`${r.tagName}: archive manifest differs from release manifest`);
  if (manifest.version !== version || manifest.name !== name) {
    throw new Error('package identity differs from tag ' + r.tagName);
  }
  if (family === 'mos' && !manifest.targets?.['mos-eater-w65c02']) throw new Error('wrong Eater manifest for ' + r.tagName);
  if (family === 'mos-nes') {
    const nes = manifest.targets?.['mos-nes-nrom-2a03'];
    if (!nes || Object.keys(manifest.targets).length !== 1 || nes.cpu !== 'mos6502' || nes.format !== 'ines2') {
      throw new Error('wrong MOS NES manifest for ' + r.tagName);
    }
  }
  if (family === 'm68k') {
    const m68k = manifest.targets?.['m68k-bare-68000'];
    if (!m68k || Object.keys(manifest.targets).length !== 1 || m68k.cpu !== 'M68000' || m68k.endian !== 'big') {
      throw new Error('wrong M68k manifest for ' + r.tagName);
    }
  }
  if (family === 'z80') {
    const z80 = manifest.targets?.z80;
    if (!z80 || Object.keys(manifest.targets).length !== 1 || z80.compiler !== manifest.inputs.llvm.commit ||
        z80.profiles?.length !== 2 || z80.profiles[0] !== 'bench' || z80.profiles[1] !== 'cpm' ||
        z80.images?.bench?.base !== 0 || z80.images?.cpm?.base !== 0x100) {
      throw new Error('wrong Z80 manifest for ' + r.tagName);
    }
  }
  if (family === 'xtensa') {
    const xtensa = manifest.targets?.xtensa;
    if (!xtensa || Object.keys(manifest.targets).length !== 1 ||
        !/^[0-9a-f]{40}$/.test(xtensa.compiler) || xtensa.compiler !== manifest.inputs?.llvm?.commit ||
        xtensa.cpu !== 'esp32' || xtensa.triple !== 'xtensa-esp-elf' || xtensa.abi !== 'windowed' ||
        xtensa.language !== 'freestanding-c11' || xtensa.format !== 'elf32' ||
        JSON.stringify(xtensa.modes) !== JSON.stringify(['-O0', '-Os', '-O2'])) {
      throw new Error('wrong classic ESP32 manifest for ' + r.tagName);
    }
  }
  if (family === 'aarch64-i386') {
    if (!manifest.targets?.['aarch64-console'] || !manifest.targets?.['i386-console'] || Object.keys(manifest.targets).length !== 2) {
      throw new Error('wrong AArch64/i386 manifest for ' + r.tagName);
    }
  }
  const listed = new Set(['manifest.json', ...manifest.files.map((f) => f.path)]);
  for (const f of manifest.files) {
    const p = join(dir, f.path);
    if (statSync(p).size !== f.bytes || sha(p) !== f.sha256) throw new Error(`${r.tagName}: ${f.path} does not match its manifest`);
  }
  const extra = readdirSync(dir, { recursive: true }).filter((p) => statSync(join(dir, p)).isFile() && !listed.has(p));
  if (extra.length) throw new Error(`${r.tagName}: unlisted files ${extra.join(', ')}`);
  index.push({ family, version, tag: r.tagName, publishedAt: r.publishedAt, url: `packs/${key}/`,
    manifestSha256: sha(join(dir, 'manifest.json')),
    llvm: spec ? `LLVM-${spec.label} ${manifest.inputs.llvm.commit.slice(0, 12)}` : manifest.inputs.llvm.release,
    files: manifest.files.length,
    bytes: manifest.files.reduce((n, f) => n + f.bytes, 0) });
  rmSync(dl, { recursive: true, force: true });
  console.log(`packs/${key}: ${manifest.files.length} files verified`);
}
for (const family of [undefined, ...Object.keys(families)]) {
  const dir = join(site, 'packs', family ?? '');
  mkdirSync(dir, { recursive: true });
  const packs = index.filter(p => p.family === family);
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ schema: 'crispllvm-pack-index/1', packs }, null, 2) + '\n');
}
const rows = index.map((p) => `<tr><td><a href="${p.url}manifest.json">${p.family ? families[p.family].label + ' ' : ''}${p.version}</a></td><td>${p.llvm}</td><td>${(p.bytes / 1048576).toFixed(1)} MiB</td><td><code>${p.manifestSha256}</code></td></tr>`).join('\n');
writeFileSync(join(site, 'index.html'), `<!doctype html><meta charset="utf-8"><title>CrispLLVM packs</title>
<style>body{font:15px system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem}td,th{padding:.3rem .6rem;text-align:left}code{font-size:12px}</style>
<h1>CrispLLVM packs</h1><p>WASM-hosted Clang/LLD packs, mirrored from <a href="https://github.com/${repo}/releases">releases</a>. See the <a href="packs/index.json">general index</a>, <a href="packs/mos/index.json">MOS index</a>, <a href="packs/mos-nes/index.json">MOS NES index</a>, <a href="packs/m68k/index.json">M68k index</a>, <a href="packs/z80/index.json">Z80 index</a>, <a href="packs/xtensa/index.json">Xtensa index</a> and <a href="packs/aarch64-i386/index.json">AArch64/i386 index</a>.</p>
<table><tr><th>Version</th><th>LLVM</th><th>Installed</th><th>Manifest SHA-256</th></tr>
${rows}</table>
`);
console.log(`site: ${index.length} packs, ${relative('.', site)}`);
