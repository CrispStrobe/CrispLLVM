import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { digest } from '../packs/xtensa/package.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const load = path => JSON.parse(readFileSync(path));
const save = (path, value) => writeFileSync(path, JSON.stringify(value) + '\n');
const engines = ['chromium', 'firefox', 'webkit'];

// Test-only empty Wasm modules and synthetic observations cannot qualify an
// actual compiler. A separate checkout lets the tests exercise stable release
// requests and Git ancestry without changing the development package version.
async function fixture(t, version = '0.1.0') {
  const cwd = mkdtempSync(join(tmpdir(), 'xtensa-release-test-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  for (const path of ['LICENSE', 'NOTICE', 'packages/core', 'packs/xtensa', 'lock', 'scripts', 'package-lock.json']) {
    cpSync(join(root, path), join(cwd, path), { recursive: true });
  }
  const recipe = join(cwd, 'packs/xtensa/package.mjs');
  const code = readFileSync(recipe, 'utf8');
  const versionAssignment = /\bversion\s*=\s*(['"])[^'"]+\1/g;
  assert.equal([...code.matchAll(versionAssignment)].length, 1, 'expected one literal package version');
  writeFileSync(recipe, code.replace(versionAssignment, 'version = ' + JSON.stringify(version)));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'test');
  symlinkSync(join(root, 'node_modules'), join(cwd, 'node_modules'), 'dir');
  const { compiler, oracle } = load(join(cwd, 'packs/xtensa/inputs.json'));
  const { harness } = load(join(cwd, 'lock/inputs.json'));
  const { stageEsp32 } = await import(pathToFileURL(recipe));
  const { prepare } = await import(pathToFileURL(join(cwd, 'scripts/xtensa-release.mjs')));
  const dir = join(cwd, 'candidate'), evidence = join(cwd, 'evidence');
  mkdirSync(evidence);
  const toolHashes = [];
  const pkg = stageEsp32(dir, path => {
    const file = path.slice('xtensa-wasm/'.length);
    let data = Buffer.from('fixture: ' + file);
    if (file === 'revision.txt') data = Buffer.from(compiler.commit + '\n');
    if (file.endsWith('.wasm')) {
      const note = Buffer.from(compiler.repository + ' ' + compiler.commit);
      assert.ok(note.length < 126);
      data = Buffer.concat([Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 0, note.length + 1, 0]), note]);
    }
    toolHashes.push(digest(data) + '  ' + file + '\n');
    return data;
  });
  writeFileSync(join(evidence, 'tools.sha256'), toolHashes.join(''));
  const cases = [];
  const iram = 0x40080000, dram = 0x3ffb0000;
  for (const [mode, opt] of ['-O0', '-Os', '-O2'].entries()) for (const factor of [7, 8]) {
    const dramBytes = mode === 2 ? 4 : 36;
    cases.push({ opt, factor, bytes: 9000 + mode * 4, sha256: digest('native ' + opt + factor),
      iramBytes: [288, 212, 328][mode], iramSha256: digest('code ' + opt), dramBytes,
      dramSha256: digest('data ' + dramBytes + factor),
      symbols: { _start: iram + 12, bw_halt: iram + 39, main: iram + 76, calc: iram + 128,
        scale: dram, __bss_start: dram + dramBytes, result: dram + dramBytes,
        products: dram + dramBytes + 4, __bss_end: dram + dramBytes + 36, __stack_top: 0x3ffe0000 },
      relocations: { R_XTENSA_32: 9, R_XTENSA_SLOT0_OP: 12, call8: 1, j: 1, l32r: 10 },
      result: factor * 6, uart: factor * 6 + '\n', calls: 9, steps: [326, 197, 170][mode],
      stackBytes: mode ? 64 : 96, products: [-32768, -257, -8, -1, 0, 1, 256, 32767].map(n => n * factor) });
  }
  const native = { pass: true, chip: 'esp32', abi: 'windowed', compiler, oracle,
    tools: { clang: 'Espressif clang version ' + compiler.tag, lld: 'Espressif LLD 22.1.4 fixture',
      bootSha256: digest('boot.o') }, board: harness['bw-board'].commit, engine: harness['labwired-wasm'].source,
    cases, errors: { missing: 'ld.lld: error: undefined symbol: calc',
      IRAM: "ld.lld: error: region 'IRAM': overflowed by 328 bytes",
      DRAM: "ld.lld: error: region 'DRAM': overflowed by 40 bytes",
      noSdk: "invalid.c:1:10: fatal error: 'stdio.h' file not found" } };
  const ref = join(evidence, 'native.json');
  save(ref, native);
  const { manifest, manifestSha256: pin } = pkg;
  const record = { cacheName: 'crispllvm-pack-' + pin, manifestSha256: pin, storage: 'indexeddb',
    name: manifest.name, version, files: manifest.files.length,
    installedBytes: manifest.files.reduce((sum, f) => sum + f.bytes, 0) };
  const reports = engines.map(e => join(evidence, e + '.json'));
  for (const [index, path] of reports.entries()) save(path, { schema: 'crispllvm-xtensa-browser/1',
    pass: true, engine: engines[index], browser: 'fixture', compiler: compiler.commit, board: native.board,
    simulator: native.engine, nativeSha256: digest(readFileSync(ref)), record, offlineReload: true, unexpected: 0,
    refusals: ["clang failed for main.o: main.c:1:10: fatal error: 'stdio.h' file not found",
      'lld failed for program.elf: ld.lld: error: undefined symbol: calc',
      "lld failed for program.elf: ld.lld: error: region 'DRAM': overflowed by 488 bytes",
      'ESP32 compiler busy', 'ESP32 compiler stopped'],
    cases: cases.map(({ bytes, sha256, ...image }) => ({ ...image, nativeBytes: bytes, nativeSha256: sha256,
      bytes: bytes + 88, sha256: digest('hosted ' + image.opt + image.factor),
      stats: ['clang', 'clang', 'clang', 'lld'].map(tool => ({ tool, runMs: 1, memoryBytes: 65536 })) })) });
  const metadata = prepare(dir, evidence);
  assert.equal(metadata.version, version);
  const request = { ...metadata, tag: 'xtensa-v' + version, commit: git('rev-parse', 'HEAD'), run: 42 };
  const repository = { full_name: 'CrispStrobe/CrispLLVM' };
  const run = { repository, head_repository: repository, head_sha: request.commit, id: request.run,
    path: '.github/workflows/xtensa-browser.yml', status: 'completed', conclusion: 'success' };
  const env = { ...process.env, XTENSA_CANDIDATE: dir, XTENSA_EVIDENCE: evidence };
  for (const name of ['XTENSA_REQUEST', 'XTENSA_RUN', 'XTENSA_OUTPUT']) delete env[name];
  return { cwd, dir, evidence, ref, reports, request, run, metadata, env, prepare,
    verify: () => prepare(dir, evidence), release: output => prepare(dir, evidence, { request, run, output }) };
}

test('preflight accepts a development candidate but refuses to relabel it as stable', async t => {
  const f = await fixture(t, '0.1.0-dev');
  f.request.tag = 'xtensa-v0.1.0';
  assert.throws(() => f.release(join(f.cwd, 'release')), /stable package/);
  assert.equal(existsSync(join(f.cwd, 'release')), false);
  const result = execFileSync(process.execPath, ['scripts/xtensa-release.mjs'], { cwd: f.cwd, env: f.env, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(result), f.metadata);
});

test('flat release archives are deterministic and preserve the package independently of its evidence', async t => {
  const f = await fixture(t);
  const output = join(f.cwd, 'release');
  f.release(output);
  assert.throws(() => f.release(output), /already exists/);
  for (const path of [join(f.dir, 'clang.wasm'), f.ref]) {
    chmodSync(path, 0o755);
    utimesSync(path, 12345, 67890);
  }
  const requestFile = join(f.cwd, 'request.json'), runFile = join(f.cwd, 'run.json');
  save(requestFile, f.request);
  save(runFile, f.run);
  const second = join(f.cwd, 'second');
  const env = { ...f.env, XTENSA_REQUEST: requestFile, XTENSA_RUN: runFile, XTENSA_OUTPUT: second };
  const result = execFileSync(process.execPath, ['scripts/xtensa-release.mjs'], { cwd: f.cwd, env, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(result), f.metadata);
  const check = cwd => execFileSync('sha256sum', ['-c', 'SHA256SUMS'], { cwd });
  check(output);
  check(second);
  const stem = 'crispllvm-xtensa-esp32-0.1.0';
  assert.deepEqual(readdirSync(output).sort(), ['SHA256SUMS', stem + '-evidence.tar.gz', stem + '.tar.gz', 'manifest.json'].sort());
  for (const path of readdirSync(output)) assert.deepEqual(readFileSync(join(output, path)), readFileSync(join(second, path)));
  const listed = suffix => execFileSync('tar', ['-tzf', join(output, stem + suffix + '.tar.gz')],
    { encoding: 'utf8' }).trim().split('\n');
  const manifest = load(join(output, 'manifest.json'));
  assert.deepEqual(listed(''), ['manifest.json', ...manifest.files.map(f => f.path)].sort());
  assert.deepEqual(listed('-evidence'), ['chromium.json', 'firefox.json', 'native.json', 'tools.sha256', 'webkit.json']);
  const unpacked = join(f.cwd, 'unpacked');
  mkdirSync(unpacked);
  execFileSync('tar', ['-xzf', join(output, stem + '.tar.gz'), '-C', unpacked]);
  assert.deepEqual(f.prepare(unpacked, f.evidence), f.metadata);
});

test('the environment CLI rejects missing paths and partially specified publication', async t => {
  const f = await fixture(t);
  for (const env of [{ ...f.env, XTENSA_CANDIDATE: '' }, { ...f.env, XTENSA_REQUEST: 'request.json' },
    { ...f.env, XTENSA_OUTPUT: '' }]) {
    const result = spawnSync(process.execPath, ['scripts/xtensa-release.mjs'], { cwd: f.cwd, env, encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /set XTENSA_/);
  }
});

test('publication binds stable version, successful run, repository, workflow and reviewed digests', async t => {
  const f = await fixture(t), output = join(f.cwd, 'release');
  for (const [object, key, bad] of [[f.request, 'tag', 'z80-v0.1.0'], [f.request, 'run', 13],
    [f.request, 'commit', 'bad'], [f.run, 'head_sha', '1'.repeat(40)], [f.run, 'status', 'in_progress'],
    [f.run, 'conclusion', 'failure'], [f.run, 'repository', { full_name: 'fork/compiler' }],
    [f.run, 'head_repository', { full_name: 'fork/compiler' }], [f.run, 'path', '.github/workflows/xtensa.yml'],
    ...['manifestSha256', 'evidenceSha256'].map(key => [f.request, key, '0'.repeat(64)])]) {
    const original = object[key];
    object[key] = bad;
    assert.throws(() => f.release(output), assert.AssertionError, key);
    assert.equal(existsSync(output), false);
    object[key] = original;
  }
  writeFileSync(join(f.cwd, 'packs/xtensa/fixture/calc.c'), 'changed after qualification');
  assert.throws(() => f.release(output), /git diff/);
  assert.equal(existsSync(output), false);
});

test('reject browser identity, stale native evidence, missing controls and changed execution', async t => {
  const f = await fixture(t);
  const [a, b, c] = f.reports;
  const mutations = [[a, r => r.engine = 'firefox'], [b, r => r.pass = false], [c, r => r.browser = ''],
    [a, r => r.board = 'wrong'], [b, r => r.compiler = 'wrong'], [c, r => r.simulator = 'wrong'],
    [a, r => r.nativeSha256 = 'f'.repeat(64)], [b, r => r.offlineReload = false], [c, r => r.unexpected++],
    [a, r => r.record.cacheName = 'wrong'], [b, r => r.record.manifestSha256 = 'f'.repeat(64)],
    [c, r => r.record.installedBytes++], [a, r => r.record.files--], [b, r => r.record.version = '0.2.0'],
    [c, r => r.record.storage = 'cache'], [a, r => r.refusals.pop()], [b, r => r.refusals[4] = 'ignored'],
    [c, r => r.cases.pop()], [a, r => r.cases[0].nativeSha256 = 'f'.repeat(64)],
    [b, r => r.cases[1].iramSha256 = 'f'.repeat(64)], [c, r => r.cases[2].products[0]++],
    [a, r => r.cases[3].stats.pop()], [b, r => r.cases[4].stats[0].runMs = -1],
    [c, r => r.cases[5].stats[0].memoryBytes = 536870913], [a, r => r.cases[0].sha256 = 'f'.repeat(64)]];
  for (const [path, mutate] of mutations) {
    const original = load(path), changed = structuredClone(original);
    mutate(changed);
    save(path, changed);
    assert.throws(f.verify, assert.AssertionError, String(mutate));
    save(path, original);
  }
});

test('reject native semantic contradictions even when every browser agrees', async t => {
  const f = await fixture(t);
  const native = load(f.ref), browsers = f.reports.map(load);
  for (const mutate of [n => n.errors.noSdk = 'ok', n => n.tools.bootSha256 = 'bad', n => n.tools.clang = 'wrong',
    n => n.cases[0].uart = 'wrong', n => n.cases[1].products[0]++, n => n.cases[2].calls = 0,
    n => n.cases[3].steps = 4097, n => n.cases[4].stackBytes = 4096, n => n.cases[5].symbols.__stack_top++,
    n => n.cases[0].relocations.call8 = 0, n => n.cases[1].sha256 = n.cases[0].sha256]) {
    const changed = structuredClone(native);
    mutate(changed);
    save(f.ref, changed);
    for (const [i, path] of f.reports.entries()) {
      const report = structuredClone(browsers[i]);
      report.nativeSha256 = digest(readFileSync(f.ref));
      report.cases = changed.cases.map(({ bytes, sha256, ...image }, index) => ({ ...report.cases[index],
        ...image, nativeBytes: bytes, nativeSha256: sha256 }));
      save(path, report);
    }
    assert.throws(f.verify, assert.AssertionError, String(mutate));
  }
});

test('all browsers cannot reuse one ELF digest for different results or lengths', async t => {
  const f = await fixture(t);
  for (const path of f.reports) {
    const report = load(path);
    report.cases[1].sha256 = report.cases[0].sha256;
    save(path, report);
  }
  assert.throws(f.verify, /contradictory ELF digest/);
});

test('one ELF digest cannot describe different native and browser file lengths', async t => {
  const f = await fixture(t);
  for (const path of f.reports) {
    const report = load(path);
    for (const entry of report.cases) entry.sha256 = entry.nativeSha256;
    save(path, report);
  }
  assert.throws(f.verify, /contradictory ELF digest/);
});

test('reject linked, missing and additional evidence and payload members', async t => {
  const f = await fixture(t);
  const extras = [join(f.dir, 'unlisted'), join(f.evidence, 'unlisted')];
  for (const path of extras) {
    symlinkSync(f.ref, path);
    assert.throws(f.verify, /non-file/);
    rmSync(path);
    mkdirSync(path);
    assert.throws(f.verify, /unexpected/);
    rmSync(path, { recursive: true });
    writeFileSync(path, 'unlisted');
    assert.throws(f.verify, /unexpected/);
    rmSync(path);
  }
  const report = readFileSync(f.reports[2]);
  rmSync(f.reports[2]);
  assert.throws(f.verify, /unexpected evidence/);
  writeFileSync(f.reports[2], report);
  rmSync(join(f.dir, 'lld.mjs'));
  assert.throws(f.verify, /ENOENT/);
});

test('reject a changed package recipe even with a rewritten manifest', async t => {
  const f = await fixture(t);
  const manifestPath = join(f.dir, 'manifest.json');
  const manifestText = readFileSync(manifestPath);
  for (const path of ['runtime/xtensa/boot.s', 'crispllvm-adapter.js', 'notices/NOTICE']) {
    const full = join(f.dir, path), original = readFileSync(full), changed = Buffer.from('substituted');
    const manifest = JSON.parse(manifestText);
    const entry = manifest.files.find(f => f.path === path);
    entry.bytes = changed.length;
    entry.sha256 = digest(changed);
    writeFileSync(full, changed);
    save(manifestPath, manifest);
    assert.throws(f.verify, /changed member/);
    writeFileSync(full, original);
    writeFileSync(manifestPath, manifestText);
  }
  writeFileSync(join(f.dir, 'clang.wasm'), 'invalid');
  assert.throws(f.verify, /unversioned/);
});

test('the independent tool digest list must cover the exact package tool tree once', async t => {
  const f = await fixture(t), path = join(f.evidence, 'tools.sha256');
  const original = readFileSync(path, 'utf8');
  for (const changed of [original.replace('lld.wasm', 'clang.wasm'), original + original.split('\n')[0] + '\n',
    original.replace(/^[a-f0-9]/, 'x'), original.split('\n').slice(1).join('\n')]) {
    writeFileSync(path, changed);
    assert.throws(f.verify, /different tool tree/);
  }
});
