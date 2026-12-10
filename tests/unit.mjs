#!/usr/bin/env node
// Compiler-free unit checks for the adapter: diagnostics parsing, request
// validation and the runner's refusals. Runs before any LLVM build exists.
import assert from 'node:assert/strict';
import { parseDiagnostics, validateRequest } from '../packages/core/llvm-core.mjs';
import { runExport } from '../packages/runner/freestanding-runner.mjs';

let d = parseDiagnostics('compile', "main.c:1:10: fatal error: 'nope.h' file not found\n1 error generated.\n");
assert.deepEqual(d, [{ stage: 'compile', severity: 'error', code: 'missing-include', file: 'main.c', line: 1, column: 10,
  message: "'nope.h' file not found" }]);
d = parseDiagnostics('compile', "scale.c:3:51: error: expected ';' after return statement\n");
assert.equal(d[0].code, 'compile-error');
assert.equal(d[0].line, 3);
d = parseDiagnostics('link', 'wasm-ld: error: main.o: undefined symbol: missing_helper\n', { 'main.o': 'main.c' });
assert.deepEqual(d, [{ stage: 'link', severity: 'error', code: 'undefined-symbol', symbol: 'missing_helper', file: 'main.c',
  message: 'main.o: undefined symbol: missing_helper' }]);

const ok = { target: 'wasm32-unknown-unknown', opt: '-O0', units: ['a.c'], exports: ['f'], files: { 'a.c': '' } };
assert.deepEqual(validateRequest(ok), []);
assert.ok(validateRequest({ ...ok, files: { '../a.c': '' }, units: ['../a.c'] }).some((e) => /unsafe/.test(e)));
assert.ok(validateRequest({ ...ok, files: { '/abs.c': '' }, units: ['/abs.c'] }).some((e) => /unsafe/.test(e)));
assert.ok(validateRequest({ ...ok, opt: '-O9' }).length);
assert.ok(validateRequest({ ...ok, units: ['b.c'] }).length);
assert.ok(validateRequest({ ...ok, exports: ['f; rm'] }).length);

await assert.rejects(runExport(null, 'f'), /no artifact/);
// (module (func (export "f") (result i32) i32.const 42))
const m42 = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 3, 2, 1, 0, 7, 5, 1, 1, 102, 0, 0, 10, 6, 1, 4, 0, 65, 42, 11]);
assert.equal(await runExport(m42, 'f'), 42);
await assert.rejects(runExport(m42, 'g'), /does not export/);
// (module (import "env" "x" (func)))
const withImport = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 2, 9, 1, 3, 101, 110, 118, 1, 120, 0, 0]);
await assert.rejects(runExport(withImport, 'f'), /undeclared imports: env.x/);
console.log('unit: ok');
