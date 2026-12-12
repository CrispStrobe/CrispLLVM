import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync,
  symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { digest } from '../packs/z80/package.mjs';
import { modes, runtimeMembers } from '../packs/z80/compiler.mjs';

const read = file => JSON.parse(readFileSync(file));
const save = (file, value) => writeFileSync(file, JSON.stringify(value) + '\n');
const root = fileURLToPath(new URL('../', import.meta.url));
const engines = ['chromium', 'firefox', 'webkit'];

// This temporary checkout has a test-only license pin and tiny Wasm modules
// with a custom section. It cannot supply evidence for the actual compiler.
async function fixture(t, version = '0.1.0') {
  const cwd = mkdtempSync(join(tmpdir(), 'z80-release-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const path of ['LICENSE', 'NOTICE', 'packages/core', 'packs/z80', 'lock', 'scripts']) {
    cpSync(join(root, path), join(cwd, path), { recursive: true });
  }
  const pack = join(cwd, 'packs/z80');
  const config = read(join(pack, 'inputs.json'));
  const { compiler, builtins, oracle } = config;
  const license = Buffer.from('fixture license');
  builtins.files.LICENSE = { bytes: license.length, sha256: digest(license) };
  save(join(pack, 'inputs.json'), config);
  save(join(pack, 'package.json'), { ...read(join(pack, 'package.json')), version });
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'test');
  const { stageCandidate } = await import(pathToFileURL(join(pack, 'package.mjs')));
  const { prepare } = await import(pathToFileURL(join(cwd, 'scripts/z80-release.mjs')));
  const dir = join(cwd, 'candidate'), evidence = join(cwd, 'evidence');
  mkdirSync(evidence);
  const board = read(join(cwd, 'lock/inputs.json')).harness['bw-board'].commit;
  const runtime = Object.fromEntries(runtimeMembers.map(f =>
    [f, f.endsWith('.ld') ? readFileSync(join(pack, 'fixture', f)) : Buffer.from(f)]));
  const native = { schema: 'crispllvm-z80-native/2', pass: true, projectMatches: 12, version: compiler.commit,
    oracle: oracle.sha256, board, cpus: compiler.reportedCPUs, objects: ['divhi3.o', 'udivhi3.o', 'mulhi3.o'],
    runtimeHashes: Object.fromEntries(runtimeMembers.map(f => [f, digest(runtime[f])])),
    refusals: ['RAM', 'ROM', 'TPA'], cases: [], cpm: [] };
  const cases = [];
  for (const opt of modes) for (const factor of [7, 8]) {
    const bench = { opt, factor, bytes: 100, sha256: digest('rom' + opt + factor), vectors: 10, reads: 1,
      entries: { calc: 11, div: 11, udiv: 11, mul: 11 }, result: factor * 6, latch: factor * 6,
      cycles: 210, stackLow: 0xffd0, stackFinal: 0xfffe };
    const runs = [];
    let bssBefore = 0xa5;
    for (const arg of ['6', '7', '0', '1']) {
      const n = arg === '0' ? 0 : Math.floor(37 / Number(arg)) * factor;
      const result = arg === '0' ? 65535 : arg === '1' ? 65534 : n;
      const output = arg === '0' ? '?' : arg === '1' ? '!' : n + '\r\n';
      runs.push({ arg, calls: Number(arg !== '0'), bssBefore, bssAfter: n & 255, output, result,
        cycles: 124, stackLow: 0xe300, warmBoot: true });
      bssBefore = n & 255;
    }
    const cpm = { opt, factor, bytes: 80, sha256: digest('com' + opt + factor), runs };
    native.cases.push({ ...bench, symbols: { _start: 0 } });
    native.cpm.push({ ...cpm, symbols: { _start: 256 } });
    const stats = ['clang', 'clang', 'lld'].map(tool => ({ tool, runMs: 1, memoryBytes: 65536 }));
    cases.push({ ...bench, profile: 'bench', stats }, { ...cpm, profile: 'cpm', stats });
  }
  const ref = join(evidence, 'z80-reference.json');
  save(ref, native);
  const tools = [];
  const { sums, manifest, pin, inventory } = stageCandidate(dir, path => {
    if (path === '.cache/z80-reference.json') return readFileSync(ref);
    if (path.startsWith('.cache/z80-runtime/')) return runtime[path.split('/').at(-1)];
    const file = path.slice('z80-wasm/'.length);
    let data = Buffer.from(file);
    if (file === 'revision.txt') data = Buffer.from(compiler.commit + '\n');
    if (file === 'notices/Z80-BUILTINS-LICENSE') data = license;
    if (file.endsWith('.wasm')) {
      const meta = Buffer.from(compiler.repository + compiler.commit + file);
      data = Buffer.concat([Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 0, meta.length + 1, meta.length]), meta]);
    }
    tools.push(digest(data) + '  ' + file + '\n');
    return data;
  });
  writeFileSync(join(evidence, 'z80-tools.sha256'), tools.join(''));
  const record = { cacheName: 'crispllvm-pack-' + pin, storage: 'indexeddb', manifestSha256: pin, name: manifest.name,
    version, files: manifest.files.length, installedBytes: inventory.installedBytes };
  const reports = engines.map(engine => join(evidence, 'z80-browser-' + engine + '.json'));
  for (const [i, file] of reports.entries()) save(file, { schema: 'crispllvm-z80-browser/1', compiler: compiler.commit,
    engine: engines[i], browser: 'fixture', pass: true, board, unexpected: 0, recovered: 54, record,
    checksumsSha256: sums.get('SHA256SUMS'), inventorySha256: sums.get('inventory.json'), cases, bundled: cases.slice(4, 6) });
  const metadata = prepare(dir, evidence);
  assert.equal(metadata.version, version);
  const request = { ...metadata, tag: 'z80-v' + version, commit: git('rev-parse', 'HEAD'), run: 42 };
  const repository = { full_name: 'CrispStrobe/CrispLLVM' };
  const run = { repository, head_repository: repository, head_sha: request.commit, id: request.run,
    path: '.github/workflows/z80-browser.yml', conclusion: 'success' };
  return { cwd, dir, evidence, reports, ref, request, run, sums, verify: () => prepare(dir, evidence),
    release: output => prepare(dir, evidence, { output, request, run }) };
}

test('preflight permits development evidence but a stable archive requires new qualification', async t => {
  const { cwd, release, request } = await fixture(t, '0.1.0-dev');
  request.tag = 'z80-v0.1.0';
  assert.throws(() => release(join(cwd, 'release')), /stable package/);
});

test('release archives are reproducible, separate and independently verifiable after extraction', async t => {
  const { cwd, dir, evidence, request, run, release, sums } = await fixture(t);
  const output = join(cwd, 'release');
  release(output);
  assert.throws(() => release(output), /already exists/);
  for (const file of [join(dir, 'pack/clang.wasm'), join(evidence, 'z80-reference.json')]) {
    chmodSync(file, 0o755);
    utimesSync(file, 12345, 67890);
  }
  save(join(cwd, 'request.json'), request);
  save(join(cwd, 'run.json'), run);
  execFileSync(process.execPath, ['scripts/z80-release.mjs', dir, evidence, 'request.json', 'run.json', 'second'], { cwd });
  const stem = 'crispllvm-z80-0.1.0';
  const check = path => execFileSync('sha256sum', ['-c', 'SHA256SUMS'], { cwd: path });
  check(output);
  check(join(cwd, 'second'));
  assert.equal(readdirSync(output).length, 5);
  for (const file of readdirSync(output)) {
    assert.deepEqual(readFileSync(join(output, file)), readFileSync(join(cwd, 'second', file)));
  }
  const archivedFiles = suffix => execFileSync('tar', ['-tzf', join(output, stem + suffix + '.tar.gz')],
    { encoding: 'utf8' }).trim().split('\n');
  assert.deepEqual(archivedFiles(''), [...sums.keys()].sort());
  assert.deepEqual(archivedFiles('-evidence'), readdirSync(evidence).sort());
  const unpacked = join(cwd, 'unpacked');
  mkdirSync(unpacked);
  execFileSync('tar', ['-xzf', join(output, stem + '.tar.gz'), '-C', unpacked]);
  check(unpacked);
});

test('reject changed run identity, qualification status and reviewed digests', async t => {
  const { cwd, release, request, run } = await fixture(t);
  const output = join(cwd, 'release');
  for (const [obj, key, bad] of [[request, 'tag', 'mos-v0.1.0'], [request, 'run', 13], [run, 'head_sha', '1'.repeat(40)],
    [run, 'head_repository', { full_name: 'fork/compiler' }], [run, 'path', '.github/workflows/z80.yml'],
    [run, 'conclusion', 'failure'], ...['checksumsSha256', 'manifestSha256', 'evidenceSha256'].map(k => [request, k, '0'.repeat(64)])]) {
    const original = obj[key];
    obj[key] = bad;
    assert.throws(() => release(output), assert.AssertionError, key);
    assert.equal(existsSync(output), false);
    obj[key] = original;
  }
  writeFileSync(join(cwd, 'packs/z80/fixture/cpm.c'), 'changed fixture');
  assert.throws(() => release(output), /git diff/);
  assert.equal(existsSync(output), false);
});

test('reject altered native, browser, adapter, offline and tool results', async t => {
  const { evidence, verify, reports: [a, b, c], ref } = await fixture(t);
  for (const [file, mutate] of [[ref, n => n.refusals.pop()], [ref, n => n.cpm[3].runs[1].warmBoot = false],
    [ref, n => n.cases[0].latch++], [ref, n => n.runtimeHashes['helpers.a'] = 'bad'],
    [a, r => r.engine = 'webkit'], [b, r => r.checksumsSha256 = 'bad'], [c, r => r.record.manifestSha256 = 'bad'],
    [a, r => r.unexpected++], [b, r => r.recovered = 42], [c, r => r.bundled.pop()], [a, r => r.cases.pop()],
    [b, r => r.cases[3].runs[2].cycles++], [c, r => r.bundled[0].sha256 = 'f'.repeat(64)]]) {
    const original = read(file);
    const changed = structuredClone(original);
    mutate(changed);
    save(file, changed);
    assert.throws(verify, assert.AssertionError, String(mutate));
    save(file, original);
  }
  const tools = join(evidence, 'z80-tools.sha256');
  writeFileSync(tools, readFileSync(tools, 'utf8').replace('lld.wasm', 'clang.wasm'));
  assert.throws(verify, /different tool tree/);
});

test('reject changes to the download even after a checksum rewrite', async t => {
  const { dir, verify } = await fixture(t);
  const extra = join(dir, 'pack/cpm22-64k.bin');
  symlinkSync('clang.wasm', extra);
  assert.throws(verify, /non-file/);
  rmSync(extra);
  writeFileSync(extra, 'excluded');
  assert.throws(verify, /unexpected/);
  rmSync(extra);
  const wasm = join(dir, 'pack/clang.wasm');
  const original = readFileSync(wasm);
  writeFileSync(wasm, 'invalid');
  assert.throws(verify, /unversioned/);
  writeFileSync(wasm, original);
  const adapter = join(dir, 'pack/crispllvm-adapter.js');
  const sums = join(dir, 'SHA256SUMS');
  writeFileSync(sums, readFileSync(sums, 'utf8').replace(digest(readFileSync(adapter)), digest('substituted')));
  writeFileSync(adapter, 'substituted');
  assert.throws(verify, /changed member/);
});
