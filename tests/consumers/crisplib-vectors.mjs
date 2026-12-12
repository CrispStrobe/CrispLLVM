// LLVM-08a. Use CrispLib's shared expected values on both targets, including
// calendar and GCD rows that a console with empty stdin would never read.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runRv32Elf } from '../rv32-runner.mjs';
import { sha256 } from './pack.mjs';

// TSV name, C entry point, header, number of rows at the reviewed CrispLib pin.
const scalar = [
  ['bcd_decode', 'crisp_bcd_decode', 'value expected', 25],
  ['calendar', 'cl_calendar_days', 'year month days', 37],
  ['date-valid', 'cl_date_valid', 'year month day valid', 28],
  ['ceildiv', 'cl_ceildiv', 'n d expected', 25],
  ['crc8', 'crisp_crc8_update', 'state octet expected', 24],
  ['gcd', 'crisp_gcd', 'name a b expected', 20],
  ['isqrt', 'cl_isqrt', 'value root', 45],
  ['popcount16', 'crisp_popcount16', 'high low expected', 19],
  ['prng', 'cl_prng_next', 'state next', 18],
  ['q8', 'cl_q8_mul_sat', 'a b expected', 36],
];

function vectors(lib) {
  const counts = {};
  const lines = [];
  function rows(name, columns, count, expression) {
    const path = join(lib, 'tests/vectors', name + '.tsv');
    const [header, ...data] = readFileSync(path, 'utf8').trimEnd().split(/\r?\n/);
    const keys = columns.split(' ');
    assert.equal(header, keys.join('\t'), path);
    assert.equal(data.length, count, path);
    counts[name] = count;
    data.forEach((line, i) => {
      const fields = line.split('\t');
      const label = name + '.tsv:' + (i + 2);
      assert.equal(fields.length, keys.length, label);
      if (keys[0] === 'name') fields.shift();
      lines.push('CHECK(' + expression(fields) + ', "' + label + '");');
    });
  }
  for (const [name, fn, columns, count] of scalar) {
    rows(name, columns, count, fields => {
      for (const value of fields) assert.match(value, /^-?(0|[1-9]\d*)$/);
      const expected = fields.pop();
      return fn + '(' + fields.join(', ') + ') == ' + expected;
    });
  }
  // Exercise pointers, an output parameter, embedded NULs and high bytes.
  rows('crc16', 'name seed_hex input_hex expected_hex', 7, ([seed, input, expected]) => {
    for (const word of [seed, expected]) assert.match(word, /^[\da-f]{4}$/);
    assert.match(input, /^(?:[\da-f]{2})*$/);
    const bytes = input.replace(/../g, '\\x$&');
    return 'cl_crc16_update(0x' + seed + 'U, (const cl_u8 *)"' + bytes + '", ' + input.length / 2 +
      ', &crc) == CL_OK && crc == 0x' + expected + 'U';
  });
  return { counts, source: lines.join('\n') + '\n' };
}

export async function qualifyVectors(lib, pack) {
  const { source, counts } = vectors(lib);
  const modules = [...scalar.map(([name]) => name).filter(name => name !== 'date-valid'), 'crc16'];
  const core = modules.map(name => 'c/core/' + name + '.c');
  const headers = [...modules, 'types', 'search'].map(name => 'include/crisp/' + name + '.h');
  const files = Object.fromEntries([...core, ...headers].map(path => [path, readFileSync(join(lib, path), 'utf8')]));
  files['main.c'] = readFileSync(new URL('./crisplib-vectors.c', import.meta.url), 'utf8');
  files['vectors.h'] = source;
  const targets = {};
  for (const target of ['wasm32-wasi-console', 'riscv32-console']) {
    assert.ok(pack.manifest.targets[target], target);
    const rv32 = target === 'riscv32-console';
    const build = edit => pack.buildProject(pack.tc, { target, opt: '-O2', units: ['main.c', ...core],
      includeDirs: ['include'], exports: [], files: { ...files, 'edit.h': edit + '\n' } });
    const runs = [];
    for (const exit of [42, 48]) {
      const result = await build('#define EDIT_BCD 0x' + exit);
      assert.ok(result.ok, result.log);
      const run = rv32 ? runRv32Elf(result.artifact) : await pack.runWasiConsole(result.artifact);
      if (rv32) assert.ok(run.halted, 'RV32 did not halt');
      else {
        assert.equal(run.truncated, false);
        assert.equal(run.stderr, '');
      }
      const output = rv32 ? run.output : run.stdout;
      assert.equal(output, rv32 ? 'ILP32 unsigned char\n' : 'ILP32 signed char\n', target + ': ' + output);
      assert.equal(run.exitCode, exit);
      runs.push({ exitCode: run.exitCode, output, sha256: result.sha256, request: result.request.digest,
        bytes: result.artifact.byteLength, ...(rv32 ? { steps: run.steps } : {}) });
    }
    assert.notEqual(runs[0].sha256, runs[1].sha256);
    assert.notEqual(runs[0].request, runs[1].request);
    const bad = await build('#error invalid BCD edit\n#define EDIT_BCD 0x48');
    assert.ok(!bad.ok && bad.stage === 'compile' && !bad.artifact && !bad.sha256, bad.log);
    const error = bad.diagnostics.find(d => d.code === 'compile-error' && (d.file === './edit.h' || d.file === 'edit.h') &&
      d.line === 1 && d.message === 'invalid BCD edit');
    assert.ok(error, bad.log);
    targets[target] = { runs, error };
  }
  return { pass: true, counts, total: Object.values(counts).reduce((a, b) => a + b),
    vectorsSha256: sha256(source), targets };
}
