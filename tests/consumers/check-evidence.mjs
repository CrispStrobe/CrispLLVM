// Require the same cases and outcomes across releases using the pinned LLVM-08 sources.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from './pack.mjs';
import { inputEvidenceRequired, verifyCrispBasicInput } from './input-evidence.mjs';

// The independently published v0.3.0 and v0.4.0 results give the same three
// digests. Update these with a reviewed change to the consumer fixtures.
const cohorts = {
  crisplib: 'e5277d12114b3f48934301f8fb4cdfcbff36947fe66b0635854e9f19eaf0804c',
  crisplogo: '6bcfdaaaa282d76e13695c47de8508e038d29ea85cff8572c61c40f4d427fefd',
  crispbasic: '44cc6fddd58d1b5ea4fa81f7206ff20297cd5099b4a949e865e03a157ff0f4e1',
};

const historicalAdapters = { '0.3.0': '0.5.0', '0.4.0': '0.7.0', '0.5.0': '0.8.0' };
const historicalNames = ['crisplib', 'crisplogo', 'crispbasic'];

// Select required reports from the exact published manifest, never from a
// receipt's claim about its capabilities or from the presence of old assets.
export function evidenceManifest(bytes, pin, version) {
  assert.match(pin, /^[0-9a-f]{64}$/);
  assert.equal(sha256(bytes), pin, 'different evidence manifest');
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.version, version, 'different evidence package');
  assert.match(manifest.adapter, /^\d+\.\d+\.\d+$/);
  assert.match(manifest.inputs?.sourceRevision, /^[0-9a-f]{40}$/);
  assert.ok(manifest.targets?.['wasm32-wasi-console'], 'missing WASI console target');
  inputEvidenceRequired(manifest);
  return manifest;
}

export function evidenceNames(manifest) {
  return [...historicalNames, ...(inputEvidenceRequired(manifest) ? ['crispbasic-input'] : [])];
}

function checkRows(name, rows, expected) {
  // Compare by case name independently of checkout order and JSON formatting.
  rows.sort(([a], [b]) => a === b ? 0 : a < b ? -1 : 1);
  const actual = sha256(JSON.stringify(rows));
  assert.equal(actual, expected, name + ' cohort differs from the reviewed results (got ' + actual + ')');
}

export function verifyCrispLib(report, expected = cohorts.crisplib) {
  assert.equal(report.pass, true);
  assert.equal(report.passed, 47);
  assert.equal(report.results.length, 47);
  checkRows('crisplib', report.results.map(r => {
    assert.equal(r.pass, true, r.case);
    assert.equal(r.exitCode, 0, r.case);
    assert.equal(r.error, null, r.case);
    return [r.case, r.units, r.exitCode, r.stdout];
  }), expected);
}

function verifyCrispLogo(report, expected) {
  assert.equal(report.logocSha256, '4b87a5900a4f62b1eec51a856ae4fac81742f0c95970941ba35a1bc9a74d3e6c');
  assert.equal(report.passed, 15);
  assert.equal(report.skipped, 1);
  assert.equal(report.results.length, 16);
  checkRows('crisplogo', report.results.map(r => {
    if (r.program === 'tests/fixtures/compiler/occupied-loop.lgo') {
      assert.deepEqual(r, { program: r.program, skipped: 'native run did not finish', detail: 'ETIMEDOUT' });
      return [r.program, r.skipped, r.detail];
    }
    assert.equal(r.skipped, undefined, r.program);
    assert.equal(r.pass, true, r.program);
    assert.equal(r.error, null, r.program);
    assert.deepEqual(r.wasm, r.native, r.program);
    const { exitCode, stdout, stderr } = r.native;
    // Compare both streams verbatim above. Only the checkout directory in a
    // leading source location varies between runners and local replays.
    const start = stderr.startsWith('/') ? stderr.indexOf('/' + r.program + ':') + 1 : 0;
    const diagnostic = stderr.slice(0, start).includes('\n') ? stderr : stderr.slice(start);
    return [r.program, exitCode, stdout, diagnostic];
  }), expected);
}

function verifyCrispBasic(report, expected) {
  assert.equal(report.host, 'wasm');
  assert.equal(report.target, 'wasm32-wasi-console');
  assert.equal(report.passed, 1270);
  assert.deepEqual(report.tally, { pass: 1270, expectedRefusal: 1, refusedByExporter: 50, skipped: 1,
    fail: 0, compile: 0, link: 0, run: 0 });
  assert.equal(report.results.length, 1322);
  for (const [status, count] of Object.entries(report.tally)) {
    assert.equal(report.results.filter(r => r.status === status).length, count, status);
  }
  checkRows('crispbasic', report.results.map(r => [r.case, r.status, r.exitCode, r.code, r.message]), expected);
}

export function verifyEvidence(reports, pin, version, expected = cohorts, manifestBytes) {
  const { crisplib, crisplogo, crispbasic } = reports;
  assert.match(pin, /^[0-9a-f]{64}$/);
  assert.match(version, /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/);
  assert.match(crisplib.adapter, /^\d+\.\d+\.\d+$/);
  const manifest = manifestBytes === undefined ? undefined : evidenceManifest(manifestBytes, pin, version);
  assert.ok(manifest || Object.hasOwn(historicalAdapters, version),
    'a verified manifest is required for this package');
  const adapter = manifest?.adapter ?? historicalAdapters[version];
  for (const [name, report] of Object.entries({ crisplib, crisplogo, crispbasic })) {
    assert.equal(report.package, version, name);
    assert.equal(report.manifestSha256, pin, name);
    assert.equal(report.adapter, adapter, name);
    assert.equal(report.pass, true, name);
  }
  verifyCrispLib(crisplib, expected.crisplib);
  verifyCrispLogo(crisplogo, expected.crisplogo);
  verifyCrispBasic(crispbasic, expected.crispbasic);
  if (manifest && inputEvidenceRequired(manifest)) {
    assert.ok(reports['crispbasic-input'], 'missing required CrispBASIC INPUT evidence');
    verifyCrispBasicInput(reports['crispbasic-input'], manifest, pin);
  } else {
    assert.equal(reports['crispbasic-input'], undefined, 'INPUT evidence requires a buffered-stdin manifest');
  }
}

export function readEvidence(dir) {
  const read = name => JSON.parse(readFileSync(join(dir, name + '.json')));
  const reports = Object.fromEntries(historicalNames.map(name => [name, read(name)]));
  if (existsSync(join(dir, 'crispbasic-input.json'))) reports['crispbasic-input'] = read('crispbasic-input');
  return reports;
}

// Missing files are resumable; a complete set still has to pass every check.
// Partial retained files are checked after combining them with the new probes.
export function evidenceComplete(dir, pin, version, manifestBytes, expected = cohorts) {
  const manifest = evidenceManifest(manifestBytes, pin, version);
  if (!evidenceNames(manifest).every(name => existsSync(join(dir, name + '.json')))) return false;
  verifyEvidence(readEvidence(dir), pin, version, expected, manifestBytes);
  return true;
}

if (process.argv[1] === import.meta.filename) {
  const args = process.argv.slice(2);
  if (args[0] === '--required') {
    const [, path, pin, version] = args;
    assert.equal(args.length, 4, 'usage: --required manifest.json pin version');
    console.log(evidenceNames(evidenceManifest(readFileSync(path), pin, version)).join('\n'));
  } else if (args[0] === '--complete') {
    const [, dir, pin, version, path] = args;
    assert.equal(args.length, 5, 'usage: --complete directory pin version manifest.json');
    console.log(evidenceComplete(dir, pin, version, readFileSync(path)));
  } else {
    const [dir, pin, version, path] = args;
    assert.ok(args.length === 3 || args.length === 4, 'usage: directory pin version [manifest.json]');
    const reports = readEvidence(dir);
    verifyEvidence(reports, pin, version, undefined, path === undefined ? undefined : readFileSync(path));
    console.log('LLVM-08 ' + version + ' (' + pin + '): CrispLib 47, CrispLogo 15, CrispBASIC 1270' +
      (reports['crispbasic-input'] ? ', CrispBASIC INPUT 4 runs and one located diagnostic' : ''));
  }
}
