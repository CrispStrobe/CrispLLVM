// Exercise the same tar layouts as the four release builders, without a network or token.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./build-pages.mjs', import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const get = path => JSON.parse(readFileSync(path));

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'llvm-pages-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const site = join(cwd, 'site');
  const releases = [{ tagName: 'v9.0.0', isDraft: true }, { tagName: 'z80-v9.0.0', isPrerelease: true },
    { tagName: 'xtensa-v9.0.0', isPrerelease: true }, { tagName: 'xtensa-v8.0.0', isDraft: true },
    { tagName: 'z80-v0.1.0-dev' }, { tagName: 'xtensa-v0.1.0-dev' }, { tagName: 'other-v1.0.0' }];
  // Only the three requested files are available under each tag.
  writeFileSync(join(cwd, 'gh'), `#!/bin/sh
set -eu
test "$1" = release
if test "$2" = list; then cat releases.json; exit 0; fi
test "$2" = download
tag="$3"
shift 3
while test "$#" -gt 0; do
  case "$1" in
    -R) ;;
    -D) dir="$2"; mkdir -p "$dir" ;;
    -p) cp "$tag/$2" "$dir" ;;
    *) exit 1 ;;
  esac
  shift 2
done
`, { mode: 0o755 });
  function add(family, change = () => {}, version = '0.1.0') {
    const tagName = (family ? family + '-' : '') + 'v' + version;
    const name = { '': 'crispllvm-wasm-minimal', mos: 'crispllvm-mos-eater', 'mos-nes': 'crispllvm-mos-nes',
      m68k: 'crispllvm-m68k', z80: 'crispllvm-z80', xtensa: 'crispllvm-xtensa-esp32' }[family];
    const nested = family === 'mos' || family === 'mos-nes' || family === 'm68k' || family === 'z80';
    const dir = join(cwd, tagName), tree = join(dir, 'tree'), pack = nested ? join(tree, 'pack') : tree;
    mkdirSync(pack, { recursive: true });
    if (nested) writeFileSync(join(tree, 'inventory.json'), 'for archive users only');
    const commit = 'a'.repeat(40);
    const targets = family === 'z80' ? { z80: { compiler: commit, profiles: ['bench', 'cpm'],
      images: { bench: { base: 0 }, cpm: { base: 256 } } } } : family === 'xtensa' ? {
      xtensa: { compiler: commit, cpu: 'esp32', triple: 'xtensa-esp-elf', abi: 'windowed',
        language: 'freestanding-c11', format: 'elf32', modes: ['-O0', '-Os', '-O2'] },
    } : family === 'mos-nes' ? {
      'mos-nes-nrom-2a03': { cpu: 'mos6502', format: 'ines2' },
    } : family === 'm68k' ? {
      'm68k-bare-68000': { cpu: 'M68000', endian: 'big' },
    } : { [family ? 'mos-eater-w65c02' : 'wasm32']: {} };
    const payload = Buffer.from(tagName);
    const manifest = { name, version, targets, inputs: { llvm: { commit, release: 'llvmorg-23.1.7' } },
      files: [{ path: 'clang.wasm', bytes: payload.length, sha256: hash(payload) }] };
    writeFileSync(join(pack, 'clang.wasm'), payload);
    change(manifest, pack);
    const bytes = JSON.stringify(manifest);
    writeFileSync(join(pack, 'manifest.json'), bytes);
    writeFileSync(join(dir, 'manifest.json'), bytes);
    const archive = name + '-' + version + '.tar.gz';
    writeFileSync(join(dir, name + '-' + version + '-evidence.tar.gz'), 'never mirrored');
    const paths = family === 'z80' ? ['inventory.json', ...readdirSync(pack).map(p => 'pack/' + p)] : ['.'];
    execFileSync('tar', ['-czf', join(dir, archive), '-C', tree, ...paths]);
    writeFileSync(join(dir, 'SHA256SUMS'), hash(bytes) + '  manifest.json\n' +
      hash(readFileSync(join(dir, archive))) + '  ' + archive + '\n');
    releases.push({ tagName, publishedAt: '2026-12-12T00:00:00Z' });
    return hash(bytes);
  }
  function build() {
    writeFileSync(join(cwd, 'releases.json'), JSON.stringify(releases));
    return spawnSync(process.execPath, [script, site], {
      cwd, encoding: 'utf8', env: { PATH: cwd + ':' + process.env.PATH },
    });
  }
  return { add, build, site };
}

test('same version in all families keeps distinct indexes, archive layouts and installs', t => {
  const { add, build, site } = fixture(t);
  const pins = new Map(['', 'mos', 'mos-nes', 'm68k', 'z80', 'xtensa'].map(f => [f, add(f)]));
  const result = build();
  assert.equal(result.status, 0, result.stderr);
  for (const [family, pin] of pins) {
    const index = get(join(site, 'packs', family, 'index.json'));
    assert.equal(index.schema, 'crispllvm-pack-index/1');
    assert.equal(index.packs.length, 1);
    const [pack] = index.packs;
    assert.equal(pack.family, family || undefined);
    assert.equal(pack.url, join('packs', family, '0.1.0/'));
    assert.equal(pack.manifestSha256, pin);
    assert.deepEqual(readdirSync(join(site, pack.url)).sort(), ['clang.wasm', 'manifest.json']);
    assert.equal(readFileSync(join(site, pack.url, 'clang.wasm'), 'utf8'), pack.tag);
  }
});

test('empty Z80, Xtensa, MOS NES and M68k indexes stay separate before publication', t => {
  const { add, build, site } = fixture(t);
  add('');
  const result = build();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(get(join(site, 'packs/z80/index.json')).packs, []);
  assert.deepEqual(get(join(site, 'packs/xtensa/index.json')).packs, []);
  assert.deepEqual(get(join(site, 'packs/mos-nes/index.json')).packs, []);
  assert.deepEqual(get(join(site, 'packs/m68k/index.json')).packs, []);
});

test('adding a new Xtensa version retains earlier versions and all other compiler families', t => {
  const { add, build, site } = fixture(t);
  for (const family of ['', 'mos', 'z80']) add(family);
  const previous = add('xtensa');
  const newest = add('xtensa', () => {}, '0.2.0');
  const result = build();
  assert.equal(result.status, 0, result.stderr);
  const { packs } = get(join(site, 'packs/xtensa/index.json'));
  assert.deepEqual(packs.map(p => [p.version, p.manifestSha256]), [['0.1.0', previous], ['0.2.0', newest]]);
  for (const { url, tag } of packs) assert.equal(readFileSync(join(site, url, 'clang.wasm'), 'utf8'), tag);
  for (const family of ['', 'mos', 'z80']) {
    const index = get(join(site, 'packs', family, 'index.json'));
    assert.deepEqual(index.packs.map(p => p.version), ['0.1.0']);
    assert.equal(readFileSync(join(site, index.packs[0].url, 'clang.wasm'), 'utf8'), index.packs[0].tag);
  }
});

for (const [name, change, message] of [
  ['wrong family', m => { m.name = 'crispllvm-mos-eater'; }, /identity differs/],
  ['wrong version', m => { m.version = '0.1.0-dev'; }, /identity differs/],
  ['missing CP/M', m => m.targets.z80.profiles.pop(), /wrong Z80/],
  ['invalid command origin', m => { m.targets.z80.images.cpm.base = 0; }, /wrong Z80/],
  ['tool revision', m => { m.targets.z80.compiler = 'b'.repeat(40); }, /wrong Z80/],
  ['damaged member', (m, dir) => writeFileSync(join(dir, 'clang.wasm'), 'changed'), /does not match its manifest/],
  ['unlisted member', (m, dir) => writeFileSync(join(dir, 'extra'), 'changed'), /unlisted files/],
]) test('reject Z80 distribution with ' + name, t => {
  const { add, build } = fixture(t);
  add('z80', change);
  const run = build();
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, message);
});

for (const [name, change, message] of [
  ['wrong family', m => { m.name = 'crispllvm-z80'; }, /identity differs/],
  ['development version', m => { m.version = '0.1.0-dev'; }, /identity differs/],
  ['another target', m => { m.targets.riscv32 = {}; }, /wrong classic ESP32/],
  ['missing Xtensa target', m => { m.targets = {}; }, /wrong classic ESP32/],
  ['another ESP32 CPU', m => { m.targets.xtensa.cpu = 'esp32s3'; }, /wrong classic ESP32/],
  ['another triple', m => { m.targets.xtensa.triple = 'xtensa-unknown-none'; }, /wrong classic ESP32/],
  ['another ABI', m => { m.targets.xtensa.abi = 'call0'; }, /wrong classic ESP32/],
  ['another language', m => { m.targets.xtensa.language = 'c++20'; }, /wrong classic ESP32/],
  ['another image format', m => { m.targets.xtensa.format = 'bin'; }, /wrong classic ESP32/],
  ['unqualified optimization mode', m => { m.targets.xtensa.modes.push('-O3'); }, /wrong classic ESP32/],
  ['tool revision mismatch', m => { m.targets.xtensa.compiler = 'b'.repeat(40); }, /wrong classic ESP32/],
  ['missing input revision', m => { delete m.inputs.llvm; }, /wrong classic ESP32/],
  ['damaged member', (m, dir) => writeFileSync(join(dir, 'clang.wasm'), 'changed'), /does not match its manifest/],
  ['unlisted member', (m, dir) => writeFileSync(join(dir, 'extra'), 'changed'), /unlisted files/],
]) test('reject Xtensa distribution with ' + name, t => {
  const { add, build } = fixture(t);
  add('xtensa', change);
  const run = build();
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, message);
});

test('reject MOS NES and M68k distributions with wrong target contract', t => {
  for (const [family, change, message] of [
    ['mos-nes', m => { m.targets['mos-nes-nrom-2a03'].cpu = 'mosw65c02'; }, /wrong MOS NES/],
    ['mos-nes', m => { m.targets['mos-eater-w65c02'] = {}; }, /wrong MOS NES/],
    ['m68k', m => { m.targets['m68k-bare-68000'].cpu = 'M68020'; }, /wrong M68k/],
    ['m68k', m => { m.targets['m68k-bare-68000'].endian = 'little'; }, /wrong M68k/],
  ]) {
    const { add, build } = fixture(t);
    add(family, change);
    const run = build();
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, message);
  }
});

test('MOS NES and M68k mirror cleanly with separate indexes alongside general and MOS Eater', t => {
  const { add, build, site } = fixture(t);
  const pins = new Map(['', 'mos', 'mos-nes', 'm68k', 'xtensa'].map(f => [f, add(f)]));
  const result = build();
  assert.equal(result.status, 0, result.stderr);
  for (const [family, pin] of pins) {
    const index = get(join(site, 'packs', family, 'index.json'));
    assert.equal(index.packs.length, 1);
    assert.equal(index.packs[0].manifestSha256, pin);
    assert.equal(readFileSync(join(site, index.packs[0].url, 'clang.wasm'), 'utf8'), index.packs[0].tag);
  }
});
