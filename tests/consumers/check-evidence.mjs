// Require complete, successful cohorts for the pinned LLVM-08 consumer revisions.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, pin, version] = process.argv.slice(2);
assert.match(pin, /^[0-9a-f]{64}$/);
function read(name) {
  const report = JSON.parse(readFileSync(join(dir, name + '.json')));
  assert.equal(report.package, version, name);
  assert.equal(report.manifestSha256, pin, name);
  assert.equal(report.pass, true, name);
  return report;
}
const lib = read('crisplib');
assert.equal(lib.results.length, 47);
assert.ok(lib.results.every((r) => r.pass && r.exitCode === 0));
const logo = read('crisplogo');
assert.equal(logo.results.length, 16);
assert.equal(logo.results.filter((r) => r.pass).length, 15);
assert.deepEqual(logo.results.filter((r) => r.skipped).map((r) => [r.program, r.detail]),
  [['tests/fixtures/compiler/occupied-loop.lgo', 'ETIMEDOUT']]);
const basic = read('crispbasic');
assert.equal(basic.host, 'wasm');
assert.deepEqual(basic.tally, { pass: 1270, expectedRefusal: 1, refusedByExporter: 50, skipped: 1,
  fail: 0, compile: 0, link: 0, run: 0 });
for (const [status, count] of Object.entries(basic.tally)) {
  assert.equal(basic.results.filter((r) => r.status === status).length, count, status);
}
console.log(`LLVM-08 ${version} (${pin}): CrispLib 47, CrispLogo 15, CrispBASIC 1270`);
