// LLVM-08a supplier checks, separate from the three published consumer receipts.
// Each invocation uses the verified pack's own Clang, LLD, driver and WASI host.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { verifyCrispLib } from './check-evidence.mjs';
import { crispLibProjects } from './crisplib-projects.mjs';
import { qualifyVectors } from './crisplib-vectors.mjs';
import { option, openConsumerPack } from './pack.mjs';

const revision = '299575392106af5ddc13319bd00033cd95522065';
const flags = ['-std=c89', '-pedantic-errors', '-Wall', '-Wextra', '-Werror'];
const variants = new Map([
  ['tests/bcd_decode-c/size.c', ['WITH_BCD_DECODE', '59\n']],
  ['tests/calendar-c/size.c', ['WITH_CALENDAR', '29\n']],
  ['tests/ceildiv-c/size.c', ['WITH_CEILDIV', '03\n']],
  ['tests/gcd-c/size.c', ['WITH_GCD', '06\n']],
  ['tests/hex-c/size.c', ['WITH_HEX', 'A\n']],
  ['tests/isqrt-c/size.c', ['WITH_ISQRT', '181\n']],
  ['tests/popcount16-c/size.c', ['WITH_POPCOUNT16', '16\n']],
  ['tests/prng-c/size.c', ['WITH_PRNG', '7239\n']],
  ['tests/devices-c/check.c', ['CRISP_BMP280_FIXED32', '']],
]);

// Released Worker requests do not support arbitrary flags. Keep the override
// local to this test toolchain and use exactly the same options in every unit,
// including both the device fixture and its implementation. Never modify LLD.
function strictToolchain(tc, define) {
  const options = define ? [...flags, '-D' + define] : flags;
  return {
    run(tool, args, ...rest) {
      return tc.run(tool, tool === 'clang' ? [...args, ...options] : args, ...rest);
    },
  };
}

async function refusals({ tc, buildProject }) {
  const diagnostics = [];
  for (const [source, match] of [
    ['int main(void) { return 0; } // C99\n', /\/\/ comments|C99 extension/],
    ['int main(void) { int unused; return 0; }\n', /unused variable/],
    ['int f(int x) { return 1; }\nint main(void) { return f(0); }\n', /unused parameter/],
  ]) {
    const result = await buildProject(tc, { target: 'wasm32-wasi-console', opt: '-O2',
      files: { 'control.c': source }, units: ['control.c'], exports: [] });
    const error = result.diagnostics.find(d => d.severity === 'error' && d.file === 'control.c' &&
      d.line === 1 && match.test(d.message));
    assert.ok(!result.ok && result.stage === 'compile' && !result.artifact && error, result.log);
    diagnostics.push(error);
  }
  return diagnostics;
}

async function wasiCase(pack, request, define) {
  const built = await pack.buildProject(strictToolchain(pack.tc, define), request);
  assert.ok(built.ok, built.log);
  const { stdout, stderr, exitCode, truncated } = await pack.runWasiConsole(built.artifact);
  const [path] = request.units;
  assert.deepEqual({ exitCode, stderr, truncated }, { exitCode: 0, stderr: '', truncated: false }, path);
  return { case: path, units: request.units, define, sha256: built.sha256, bytes: built.artifact.length,
    pass: true, exitCode, stdout, error: null };
}

export async function qualifyStrict(lib, pack) {
  const git = (...args) => execFileSync('git', ['-C', lib, ...args], { encoding: 'utf8' }).trim();
  assert.equal(git('rev-parse', 'HEAD'), revision, 'different CrispLib revision');
  assert.equal(git('status', '--porcelain', '--untracked-files=all', '--', 'include', 'c/core', 'vendor', 'tests'),
    '', 'CrispLib inputs have local changes');
  const read = path => JSON.parse(readFileSync(new URL('../../' + path, import.meta.url)));
  const board = read('lock/inputs.json').harness['bw-board'].commit;
  assert.equal(read('package-lock.json').packages['node_modules/bw-board'].resolved.split('#')[1], board);
  const strict = { ...pack, tc: strictToolchain(pack.tc) };
  const controls = await refusals(strict);
  const results = [], enabled = [];
  for (const request of crispLibProjects(lib)) {
    const base = await wasiCase(pack, request);
    results.push(base);
    const variant = variants.get(base.case);
    if (variant) {
      const [define, expected] = variant;
      const extra = await wasiCase(pack, request, define);
      assert.equal(extra.stdout, expected, define);
      assert.notEqual(extra.sha256, base.sha256, define + ' had no effect on the program');
      enabled.push(extra);
    }
    console.log('PASS', base.case, variant?.[0] ?? '');
  }
  verifyCrispLib({ pass: true, passed: results.length, results });
  assert.equal(enabled.length, variants.size);
  const vectors = await qualifyVectors(lib, strict);
  assert.equal(vectors.pass, true);
  return { package: pack.manifest.version, manifestSha256: pack.manifestSha256, adapter: pack.manifest.adapter,
    sourceRevision: pack.manifest.inputs.sourceRevision, crispLib: revision, board, flags, controls, results,
    enabled, vectors, pass: true };
}

if (process.argv[1] === import.meta.filename) {
  const argv = process.argv.slice(2);
  const pin = option(argv, '--manifest-sha256');
  assert.match(pin, /^[0-9a-f]{64}$/, 'provide the expected --manifest-sha256');
  const output = option(argv, '--report');
  const pack = await openConsumerPack(resolve(argv[1]), pin);
  const report = await qualifyStrict(resolve(argv[0]), pack);
  if (output) writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  console.log('LLVM-08a ' + report.package + ': ' + report.results.length + ' C89 programs, ' +
    report.enabled.length + ' variants, ' + report.controls.length + ' expected refusals, ' +
    report.vectors.total + ' shared vectors per target');
}
