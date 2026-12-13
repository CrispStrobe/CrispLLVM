// Compiler-free tests. Optionally replay the checks on downloaded release directories.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { evidenceComplete, evidenceManifest, evidenceNames, readEvidence, verifyCrispLib, verifyEvidence } from './check-evidence.mjs';
import { sha256 } from './pack.mjs';

const common = { package: '0.5.0', manifestSha256: 'a'.repeat(64), adapter: '0.8.0', pass: true };
const cases = (length, make) => Array.from({ length }, (_, i) => make(String(i).padStart(4, '0'), i));
const crisplib = { ...common, passed: 47, results: cases(47, name => ({
  case: name, units: [name], pass: true, exitCode: 0, stdout: '', error: null,
})) };
const crisplogo = { ...common, passed: 15, skipped: 1,
  logocSha256: '4b87a5900a4f62b1eec51a856ae4fac81742f0c95970941ba35a1bc9a74d3e6c',
  results: cases(15, program => {
    const native = { stdout: 'before\n', stderr: '/build/' + program + ':1:2: error\n', exitCode: 1 };
    return { program, native, wasm: { ...native }, pass: true, error: null };
  }) };
crisplogo.results.push({ program: 'tests/fixtures/compiler/occupied-loop.lgo',
  skipped: 'native run did not finish', detail: 'ETIMEDOUT' });
const crispbasic = { ...common, passed: 1270, host: 'wasm', target: 'wasm32-wasi-console',
  tally: { pass: 1270, expectedRefusal: 1, refusedByExporter: 50, skipped: 1, fail: 0, compile: 0, link: 0, run: 0 },
  results: cases(1322, (name, i) => {
    if (i < 1270) return { case: name, status: 'pass', exitCode: 0 };
    if (i < 1320) return { case: name, status: 'refusedByExporter', code: 'unsupported', message: name };
    if (i === 1320) return { case: name, status: 'expectedRefusal', exitCode: 1 };
    return { case: name, status: 'skipped' };
  }) };
const digest = rows => sha256(JSON.stringify(rows));
const fixturePins = {
  crisplib: digest(crisplib.results.map(r => [r.case, [r.case], 0, ''])),
  crisplogo: digest(crisplogo.results.map(r => r.skipped ? [r.program, r.skipped, r.detail] :
    [r.program, 1, 'before\n', r.program + ':1:2: error\n'])),
  crispbasic: digest(crispbasic.results.map(r => [r.case, r.status, r.exitCode, r.code, r.message])),
};

// Synthetic receipts cannot be mistaken for the reviewed cohorts.
assert.throws(() => verifyCrispLib(crisplib), /crisplib cohort/);
function check(reports, pins) {
  const verify = r => verifyEvidence(r, reports.crisplib.manifestSha256, reports.crisplib.package, pins);
  verify(reports);
  const moved = structuredClone(reports);
  for (const report of Object.values(moved)) report.results.reverse();
  for (const r of moved.crisplogo.results) {
    if (r.native?.stderr) {
      const diagnostic = r.native.stderr.slice(r.native.stderr.indexOf(r.program + ':'));
      r.native.stderr = r.wasm.stderr = '/other checkout/' + diagnostic;
    }
  }
  verify(moved);

  const reject = (edit, reason = assert.AssertionError) => {
    const copy = structuredClone(reports);
    edit(copy.crisplib, copy.crisplogo, copy.crispbasic);
    assert.throws(() => verify(copy), reason);
  };
  reject(lib => lib.package = '0.0.0');
  reject((lib, logo) => logo.manifestSha256 = '0'.repeat(64));
  reject((lib, logo, basic) => basic.adapter = '0.0.0');
  reject(lib => lib.passed--);
  reject(lib => lib.results[0].pass = 'true');
  reject(lib => lib.results[0].exitCode = 1);
  reject(lib => lib.results[0] = lib.results[1], /crisplib cohort/);
  reject(lib => lib.results[0].units.pop(), /crisplib cohort/);
  reject(lib => lib.results[0].stdout += 'x', /crisplib cohort/);
  reject((lib, logo) => logo.logocSha256 = '0'.repeat(64));
  reject((lib, logo) => logo.results.find(r => r.skipped).detail = 'SIGTERM');
  reject((lib, logo) => logo.results[0] = logo.results[1], /crisplogo cohort/);
  reject((lib, logo) => logo.results[0].wasm.stdout += 'x');
  reject((lib, logo) => logo.results[0].native.stderr += 'x');
  reject((lib, logo) => logo.results[0].native.exitCode++);
  reject((lib, logo) => logo.results[0].native.stdout = logo.results[0].wasm.stdout = 'x', /crisplogo cohort/);
  reject((lib, logo, basic) => basic.results.push({ status: 'unknown' }));
  reject((lib, logo, basic) => basic.host = 'native');
  reject((lib, logo, basic) => basic.target = 'other');
  reject((lib, logo, basic) => basic.results[0] = basic.results[1], /crispbasic cohort/);
  reject((lib, logo, basic) => basic.results.find(r => r.status === 'expectedRefusal').exitCode = 0, /crispbasic cohort/);
  reject((lib, logo, basic) => basic.results.find(r => r.status === 'refusedByExporter').code = 'other', /crispbasic cohort/);
  reject((lib, logo, basic) => {
    const a = basic.results.find(r => r.status === 'skipped');
    const b = basic.results.find(r => r.status === 'pass');
    [a.case, b.case] = [b.case, a.case];
  }, /crispbasic cohort/);
}

check({ crisplib, crisplogo, crispbasic }, fixturePins);
for (const dir of process.argv.slice(2)) check(readEvidence(dir));

const inputReceipt = JSON.parse(readFileSync(new URL('./fixtures/crispbasic-input.json', import.meta.url)));
function bufferedEvidence() {
  // Synthetic package identity around the recorded fixture; no release pin is
  // invented or registered by these compiler-free validation controls.
  const manifest = { version: '0.6.0', adapter: '0.9.0',
    inputs: { sourceRevision: 'b'.repeat(40) },
    targets: { 'wasm32-wasi-console': { stdin: { mode: 'buffered', maxBytes: 1 << 20 } } } };
  const bytes = JSON.stringify(manifest) + '\n', pin = sha256(bytes);
  const reports = structuredClone({ crisplib, crisplogo, crispbasic, 'crispbasic-input': inputReceipt });
  for (const report of Object.values(reports)) {
    report.package = manifest.version;
    report.adapter = manifest.adapter;
    report.manifestSha256 = pin;
  }
  reports['crispbasic-input'].sourceRevision = manifest.inputs.sourceRevision;
  return { manifest, bytes, pin, reports };
}

test('requires a verified manifest for new packages and selects INPUT from its capability', () => {
  const { manifest, bytes, pin, reports } = bufferedEvidence();
  assert.throws(() => verifyEvidence(reports, pin, manifest.version, fixturePins), /verified manifest is required/);
  assert.deepEqual(evidenceNames(evidenceManifest(bytes, pin, manifest.version)),
    ['crisplib', 'crisplogo', 'crispbasic', 'crispbasic-input']);
  verifyEvidence(reports, pin, manifest.version, fixturePins, bytes);
  delete reports['crispbasic-input'];
  assert.throws(() => verifyEvidence(reports, pin, manifest.version, fixturePins, bytes), /missing required/);
  delete manifest.targets['wasm32-wasi-console'].stdin;
  assert.throws(() => verifyEvidence(reports, pin, manifest.version, fixturePins, JSON.stringify(manifest)),
    /different evidence manifest/);
});

test('cannot suppress INPUT with a changed, unsupported or mismatched manifest', () => {
  const { manifest, bytes, pin } = bufferedEvidence();
  assert.throws(() => evidenceManifest(bytes, '0'.repeat(64), manifest.version), /different evidence manifest/);
  assert.throws(() => evidenceManifest(bytes, pin, '0.5.0'), /different evidence package/);
  for (const edit of [
    m => delete m.targets['wasm32-wasi-console'],
    m => m.targets['wasm32-wasi-console'].stdin = null,
    m => m.targets['wasm32-wasi-console'].stdin.mode = 'interactive',
    m => delete m.inputs.sourceRevision,
  ]) {
    const changed = structuredClone(manifest);
    edit(changed);
    const text = JSON.stringify(changed);
    assert.throws(() => evidenceManifest(text, sha256(text), changed.version));
  }
});

test('historical reports keep their three-report contract with a verified manifest', () => {
  const manifest = { version: common.package, adapter: common.adapter,
    inputs: { sourceRevision: 'b'.repeat(40) }, targets: { 'wasm32-wasi-console': {} } };
  const bytes = JSON.stringify(manifest), pin = sha256(bytes);
  const reports = structuredClone({ crisplib, crisplogo, crispbasic });
  for (const report of Object.values(reports)) report.manifestSha256 = pin;
  assert.deepEqual(evidenceNames(evidenceManifest(bytes, pin, manifest.version)), ['crisplib', 'crisplogo', 'crispbasic']);
  verifyEvidence(reports, pin, manifest.version, fixturePins, bytes);
  reports['crispbasic-input'] = structuredClone(inputReceipt);
  assert.throws(() => verifyEvidence(reports, pin, manifest.version, fixturePins, bytes), /requires a buffered-stdin/);
});

test('resumes incomplete uploads but refuses complete stale or altered INPUT receipts', () => {
  const { manifest, bytes, pin, reports } = bufferedEvidence();
  const dir = mkdtempSync(join(tmpdir(), 'crispllvm-evidence-'));
  const complete = () => evidenceComplete(dir, pin, manifest.version, bytes, fixturePins);
  const save = name => writeFileSync(join(dir, name + '.json'), JSON.stringify(reports[name]));
  try {
    assert.equal(complete(), false);
    for (const name of ['crisplib', 'crisplogo', 'crispbasic']) save(name);
    assert.equal(complete(), false, 'the three historical reports must not skip the INPUT probe');
    save('crispbasic-input');
    assert.equal(complete(), true);
    reports['crispbasic-input'].runs[2].exitCode = 0;
    save('crispbasic-input');
    assert.throws(complete, /early EOF result/);
    reports['crispbasic-input'].runs[2].exitCode = 1;
    reports['crispbasic-input'].sourceRevision = 'c'.repeat(40);
    save('crispbasic-input');
    assert.throws(complete, /different sourceRevision/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
