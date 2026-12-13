import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { optionalRelease } from './optional-pages.mjs';
import { sha256 } from './pack.mjs';
import { packageSource } from './xtensa-candidate.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const engines = ['chromium', 'firefox', 'webkit'];
const load = path => JSON.parse(readFileSync(path));
const save = (path, value) => writeFileSync(path, JSON.stringify(value) + '\n');

// Empty Wasm tools and synthetic browser observations exercise the verifier's
// provenance gates only. They are never executed or treated as qualification.
async function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'xtensa-candidate-test-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  for (const path of ['LICENSE', 'NOTICE', 'packages/core', 'packs/xtensa', 'lock',
    'scripts', 'tests/consumers', 'tests/navigation-cases.mjs', 'tests/wasi-input-cases.mjs',
    'package.json', 'package-lock.json']) {
    cpSync(join(root, path), join(cwd, path), { recursive: true });
  }
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'candidate fixture');
  symlinkSync(join(root, 'node_modules'), join(cwd, 'node_modules'), 'dir');
  const { stageEsp32 } = await import(pathToFileURL(join(cwd, 'packs/xtensa/package.mjs')));
  const { verifyXtensaCandidate } = await import(pathToFileURL(join(cwd, 'tests/consumers/xtensa-candidate.mjs')));
  const { compiler } = load(join(cwd, 'packs/xtensa/inputs.json'));
  const release = optionalRelease('xtensa');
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
    toolHashes.push(sha256(data) + '  ' + file + '\n');
    return data;
  });
  writeFileSync(join(evidence, 'tools.sha256'), toolHashes.join(''));
  const nativeBytes = readFileSync(new URL('./xtensa-0.1.0-native.json', import.meta.url));
  const native = JSON.parse(nativeBytes);
  writeFileSync(join(evidence, 'native.json'), nativeBytes);
  const { manifest, manifestSha256: pin } = pkg;
  const record = { cacheName: 'crispllvm-pack-' + pin, manifestSha256: pin, storage: 'indexeddb',
    name: manifest.name, version: manifest.version, files: manifest.files.length,
    installedBytes: manifest.files.reduce((sum, file) => sum + file.bytes, 0) };
  const reports = engines.map(engine => join(evidence, engine + '.json'));
  for (const [index, path] of reports.entries()) save(path, { schema: 'crispllvm-xtensa-browser/1',
    pass: true, engine: engines[index], browser: 'fixture', compiler: compiler.commit, board: native.board,
    simulator: native.engine, nativeSha256: sha256(nativeBytes), record, offlineReload: true, unexpected: 0,
    refusals: ["clang failed for main.o: main.c:1:10: fatal error: 'stdio.h' file not found",
      'lld failed for program.elf: ld.lld: error: undefined symbol: calc',
      "lld failed for program.elf: ld.lld: error: region 'DRAM': overflowed by 488 bytes",
      'ESP32 compiler busy', 'ESP32 compiler stopped'],
    cases: native.cases.map(({ bytes, sha256, ...image }, i) => ({ ...image,
      nativeBytes: bytes, nativeSha256: sha256, bytes: release.images.esp32[i].bytes,
      sha256: release.images.esp32[i].sha256,
      stats: ['clang', 'clang', 'clang', 'lld'].map(tool => ({ tool, runMs: 1, memoryBytes: 65536 })) })) });
  return { cwd, dir, evidence, reports, pkg, git, verify: () => verifyXtensaCandidate(dir, evidence) };
}

test('candidate mode is explicit and preserves public and general selection', () => {
  assert.equal(packageSource({}), 'pages');
  assert.equal(packageSource({ family: 'xtensa', pack: 'published' }), 'local-pack');
  assert.equal(packageSource({ candidate: 'general', version: '0.6.0' }), 'main-build');
  assert.equal(packageSource({ family: 'xtensa', candidate: 'candidate', evidence: 'reports' }), 'development-candidate');
  for (const options of [
    { family: 'xtensa', candidate: 'candidate' },
    { family: 'xtensa', candidate: 'candidate', evidence: '' },
    { family: 'xtensa', evidence: 'reports' },
    { family: 'xtensa', pack: 'published', evidence: 'reports' },
    { candidate: 'general', evidence: 'reports' },
    ...['mos', 'z80'].map(family => ({ family, candidate: 'candidate', evidence: 'reports' })),
    { family: 'xtensa', candidate: '', evidence: 'reports' },
    ...[{ pack: 'published' }, { version: '0.1.0' }, { 'index-sha256': '1'.repeat(64) },
      { 'use-proxy': true }].map(extra => ({ family: 'xtensa', candidate: 'candidate', evidence: 'reports', ...extra })),
  ]) assert.throws(() => packageSource(options), assert.AssertionError, JSON.stringify(options));
});

test('candidate verifies exact payload and evidence while retaining independent output pins', async t => {
  const f = await fixture(t), published = optionalRelease('xtensa');
  const before = structuredClone(published);
  const { release, qualification } = f.verify();
  assert.deepEqual(qualification, { schema: 'crispllvm-xtensa-candidate/1', sourceRevision: f.git('rev-parse', 'HEAD'),
    version: f.pkg.manifest.version, manifestSha256: f.pkg.manifestSha256,
    evidenceSha256: sha256(['chromium.json', 'firefox.json', 'native.json', 'tools.sha256', 'webkit.json']
      .map(path => sha256(readFileSync(join(f.evidence, path))) + '  ' + path + '\n').join('')) });
  assert.equal(release.commit, qualification.sourceRevision);
  assert.equal(release.pin, qualification.manifestSha256);
  assert.notEqual(release.pin, published.pin);
  assert.equal(release.files, f.pkg.manifest.files.length);
  assert.equal(release.bytes, f.pkg.manifest.files.reduce((sum, file) => sum + file.bytes, 0));
  for (const key of ['family', 'name', 'run', 'reference', 'images']) assert.deepEqual(release[key], published[key]);
  assert.deepEqual(optionalRelease('xtensa'), before, 'development verification mutated public release controls');
});

test('candidate rejects missing or mixed browser evidence and a substituted payload', async t => {
  const f = await fixture(t);
  const path = f.reports[2], original = readFileSync(path);
  rmSync(path);
  assert.throws(f.verify, /unexpected evidence members/);
  writeFileSync(path, original);
  for (const mutate of [r => r.record.manifestSha256 = 'f'.repeat(64), r => r.pass = false,
    r => r.nativeSha256 = 'f'.repeat(64), r => r.cases.pop(), r => r.engine = 'firefox']) {
    const report = JSON.parse(original);
    mutate(report);
    save(path, report);
    assert.throws(f.verify, /AssertionError/, String(mutate));
  }
  writeFileSync(path, original);
  const adapter = join(f.dir, 'crispllvm-adapter.js');
  writeFileSync(adapter, 'substituted adapter');
  assert.throws(f.verify, /changed member crispllvm-adapter.js/);
});

test('self-consistent candidate evidence cannot replace the independent native or hosted oracles', async t => {
  const f = await fixture(t);
  const originals = f.reports.map(path => readFileSync(path));
  for (const path of f.reports) {
    const report = load(path);
    report.cases[0].sha256 = 'f'.repeat(64);
    save(path, report);
  }
  assert.throws(f.verify, /differs from the reviewed ESP32 images/);
  f.reports.forEach((path, i) => writeFileSync(path, originals[i]));
  const nativePath = join(f.evidence, 'native.json'), native = load(nativePath);
  native.tools.bootSha256 = 'e'.repeat(64);
  save(nativePath, native);
  for (const path of f.reports) {
    const report = load(path);
    report.nativeSha256 = sha256(readFileSync(nativePath));
    save(path, report);
  }
  assert.throws(f.verify, /differs from the independent ESP32 native oracle/);
});

test('candidate records a committed checkout and ignores inherited publication options', async t => {
  const f = await fixture(t);
  const script = `import { verifyXtensaCandidate } from './tests/consumers/xtensa-candidate.mjs';
    console.log(JSON.stringify(verifyXtensaCandidate(process.env.CANDIDATE_DIR, process.env.EVIDENCE_DIR)));`;
  const result = execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: f.cwd, encoding: 'utf8',
    env: { ...process.env, CANDIDATE_DIR: f.dir, EVIDENCE_DIR: f.evidence,
      XTENSA_REQUEST: 'missing-request.json', XTENSA_RUN: 'missing-run.json', XTENSA_OUTPUT: 'must-not-publish' } });
  assert.equal(JSON.parse(result).qualification.sourceRevision, f.git('rev-parse', 'HEAD'));
  writeFileSync(join(f.cwd, 'packages/core/llvm-install.mjs'), '// uncommitted recipe change\n');
  assert.throws(f.verify, /commit tracked changes/);
});

test('public local-pack mode still rejects the candidate pin before starting a browser', async t => {
  const f = await fixture(t);
  const result = spawnSync(process.execPath, ['tests/consumers/verify-pages.mjs', '--family', 'xtensa', '--pack', f.dir],
    { cwd: f.cwd, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /local package differs from the reviewed pin/);
  const mixed = spawnSync(process.execPath, ['tests/consumers/verify-pages.mjs', '--family', 'xtensa',
    '--pack', f.dir, '--evidence', f.evidence], { cwd: f.cwd, encoding: 'utf8' });
  assert.notEqual(mixed.status, 0);
  assert.match(mixed.stderr, /--evidence requires an Xtensa --candidate/);
});
