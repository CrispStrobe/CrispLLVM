// Require the same cases and outcomes across releases using the pinned LLVM-08 sources.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from './pack.mjs';

// The independently published v0.3.0 and v0.4.0 results give the same three
// digests. Update these with a reviewed change to the consumer fixtures.
const cohorts = {
  crisplib: 'e5277d12114b3f48934301f8fb4cdfcbff36947fe66b0635854e9f19eaf0804c',
  crisplogo: '6bcfdaaaa282d76e13695c47de8508e038d29ea85cff8572c61c40f4d427fefd',
  crispbasic: '44cc6fddd58d1b5ea4fa81f7206ff20297cd5099b4a949e865e03a157ff0f4e1',
};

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

export function verifyEvidence({ crisplib, crisplogo, crispbasic }, pin, version, expected = cohorts) {
  assert.match(pin, /^[0-9a-f]{64}$/);
  assert.match(version, /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/);
  assert.match(crisplib.adapter, /^\d+\.\d+\.\d+$/);
  const adapter = { '0.3.0': '0.5.0', '0.4.0': '0.7.0', '0.5.0': '0.8.0' }[version] ?? crisplib.adapter;
  for (const [name, report] of Object.entries({ crisplib, crisplogo, crispbasic })) {
    assert.equal(report.package, version, name);
    assert.equal(report.manifestSha256, pin, name);
    assert.equal(report.adapter, adapter, name);
    assert.equal(report.pass, true, name);
  }
  verifyCrispLib(crisplib, expected.crisplib);
  verifyCrispLogo(crisplogo, expected.crisplogo);
  verifyCrispBasic(crispbasic, expected.crispbasic);
}

export function readEvidence(dir) {
  const read = name => JSON.parse(readFileSync(join(dir, name + '.json')));
  return { crisplib: read('crisplib'), crisplogo: read('crisplogo'), crispbasic: read('crispbasic') };
}

if (process.argv[1] === import.meta.filename) {
  const [dir, pin, version] = process.argv.slice(2);
  verifyEvidence(readEvidence(dir), pin, version);
  console.log('LLVM-08 ' + version + ' (' + pin + '): CrispLib 47, CrispLogo 15, CrispBASIC 1270');
}
