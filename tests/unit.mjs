#!/usr/bin/env node
// Compiler-free unit checks for the adapter: diagnostics parsing, request
// validation and the runner's refusals. Runs before any LLVM build exists.
import assert from 'node:assert/strict';
import { parseDiagnostics, parseOverload, MAX_COMPLETION_ITEMS, validateRequest, requestDigest } from '../packages/core/llvm-core.mjs';
import { runExport } from '../packages/runner/freestanding-runner.mjs';
import { snapshotStdin, WASI_STDIN } from '../packages/runner/wasi-console.mjs';
import { gzipSync } from 'node:zlib';
import { loadPackage, PackageError, decodeLibcxxHeaders } from '../packages/core/package-loader.mjs';
import { sha256Hex, buildProject, DEFAULT_LIMITS, elfToIntelHex, Toolchain } from '../packages/core/llvm-core.mjs';

// Bound the encoded bytes and own the supplied view, including pooled Buffers.
{
  const { maxBytes } = WASI_STDIN;
  assert.equal(maxBytes, 1 << 20);
  assert.equal(snapshotStdin().byteLength, 0);
  assert.equal(snapshotStdin('é'.repeat(maxBytes / 2)).byteLength, maxBytes);
  assert.equal(snapshotStdin(new Uint8Array(maxBytes)).byteLength, maxBytes);
  const b = Buffer.from([1, 128, 255, 2]);
  const copy = snapshotStdin(b.subarray(1, 3));
  b.fill(0);
  assert.deepEqual(copy, Uint8Array.of(128, 255));
  for (const s of ['a'.repeat(maxBytes + 1), 'é'.repeat(maxBytes / 2 + 1), new Uint8Array(maxBytes + 1)])
    assert.throws(() => snapshotStdin(s), RangeError);
  for (const s of [null, 0, [1], new Uint16Array(1), new ArrayBuffer(1)])
    assert.throws(() => snapshotStdin(s), TypeError);
}

let d = parseDiagnostics('compile', "main.c:1:10: fatal error: 'nope.h' file not found\n1 error generated.\n");
assert.deepEqual(d, [{ stage: 'compile', severity: 'error', code: 'missing-include', file: 'main.c', line: 1, column: 10,
  message: "'nope.h' file not found" }]);
d = parseDiagnostics('compile', "scale.c:3:51: error: expected ';' after return statement\n");
assert.equal(d[0].code, 'compile-error');
assert.equal(d[0].line, 3);
d = parseDiagnostics('link', 'wasm-ld: error: main.o: undefined symbol: missing_helper\n', { 'main.o': 'main.c' });
assert.deepEqual(d, [{ stage: 'link', severity: 'error', code: 'undefined-symbol', symbol: 'missing_helper', file: 'main.c',
  message: 'main.o: undefined symbol: missing_helper' }]);

// ELF ld.lld names the referencing object on continuation lines.
d = parseDiagnostics('link', 'ld.lld: error: undefined symbol: missing_helper\n>>> referenced by main.c\n>>>               main.o:(main)\n', { 'main.o': 'main.c' });
assert.deepEqual(d, [{ stage: 'link', severity: 'error', code: 'undefined-symbol', symbol: 'missing_helper', file: 'main.c',
  message: 'undefined symbol: missing_helper' }]);
d = parseDiagnostics('link', 'ld.lld: error: undefined symbol: f\n>>>               calc.o:(g)\n', { 'calc.o': 'calc.c' });
assert.equal(d[0].file, 'calc.c');

const ok = { target: 'wasm32-unknown-unknown', opt: '-O0', units: ['a.c'], exports: ['f'], files: { 'a.c': '' } };
assert.deepEqual(validateRequest(ok), []);
assert.ok(validateRequest({ ...ok, files: { '../a.c': '' }, units: ['../a.c'] }).some((e) => /unsafe/.test(e)));
assert.ok(validateRequest({ ...ok, files: { '/abs.c': '' }, units: ['/abs.c'] }).some((e) => /unsafe/.test(e)));
assert.ok(validateRequest({ ...ok, opt: '-O9' }).length);
assert.ok(validateRequest({ ...ok, units: ['b.c'] }).length);
// LLVM-14: debug only where the target qualifies it; a bare false/absent keeps old digests.
assert.ok(validateRequest({ ...ok, debug: true }).some((e) => /no qualified debug information/.test(e)));
assert.ok(validateRequest({ ...ok, debug: 'yes' }).some((e) => /true or false/.test(e)));
const m3 = { target: 'stm32f103-console', opt: '-O0', units: ['a.c'], exports: [], files: { 'a.c': '' } };
assert.deepEqual(validateRequest({ ...m3, debug: true }), []);
assert.equal(await requestDigest({ ...m3, debug: false }), await requestDigest(m3));
assert.notEqual(await requestDigest({ ...m3, debug: true }), await requestDigest(m3));
// includeDirs: relative, no traversal; recorded in the digest only when non-empty.
assert.deepEqual(validateRequest({ ...ok, includeDirs: ['include', 'vendor/x'] }), []);
assert.ok(validateRequest({ ...ok, includeDirs: ['../etc'] }).some((e) => /unsafe include/.test(e)));
assert.ok(validateRequest({ ...ok, includeDirs: ['/usr/include'] }).some((e) => /unsafe include/.test(e)));
assert.equal(await requestDigest({ ...ok, includeDirs: [] }), await requestDigest(ok));
assert.notEqual(await requestDigest({ ...ok, includeDirs: ['include'] }), await requestDigest(ok));
// LLVM-12 C++: .cpp/.cc units only where the target has a C++ profile; object names must not collide.
const wasi = { target: 'wasm32-wasi-console', opt: '-O0', units: ['a.cpp', 'b.cc', 'c.c'], exports: [],
  files: { 'a.cpp': '', 'b.cc': '', 'c.c': '' } };
assert.deepEqual(validateRequest(wasi), []);
{
  const optIn = { ...wasi, cxxLibrary: 'libc++' };
  assert.deepEqual(validateRequest(optIn), []);
  assert.notEqual(await requestDigest(wasi), await requestDigest(optIn));
  assert.ok(validateRequest({ ...optIn, units: ['c.c'] }).some((m) => /translation unit/.test(m)));
  assert.ok(validateRequest({ ...m3, cxxLibrary: 'libc++' }).some((m) => /does not support libc/.test(m)));
  for (const unsupported of [true, null, '', 'libstdc++']) {
    assert.ok(validateRequest({ ...wasi, cxxLibrary: unsupported }).some((m) => /cxxLibrary/.test(m)));
  }
  const absent = await buildProject({}, optIn);
  assert.equal(absent.stage, 'request');
  assert.match(absent.log, /pack does not include/);
  const rows = ['__config_site', 'string', 'algorithm', 'vector'].map((p) => [p, 'λ']);
  const unpack = (entries, extra = {}) => {
    const json = Buffer.from(JSON.stringify(entries));
    return decodeLibcxxHeaders(gzipSync(json), { headers: 'gzip-json-v1', headerCount: entries.length,
      encodedBytes: json.length, headerBytes: entries.length * 2, ...extra });
  };
  assert.equal(new TextDecoder().decode((await unpack(rows)).get('vector')), 'λ');
  for (const name of ['../x', 'a/../x', '/x', 'a//x', '.', 'vector']) {
    await assert.rejects(unpack([...rows, [name, 'λ']]), /invalid libc/);
  }
  await assert.rejects(unpack(rows, { encodedBytes: 2 }), /oversized/);
  await assert.rejects(unpack(rows, { encodedBytes: 1000 }), /truncated/);
  await assert.rejects(unpack(rows, { headerCount: 2 }), /count/);
  await assert.rejects(unpack(rows.slice(1)), /incomplete/);
  await assert.rejects(unpack(rows, { headerBytes: 1 }), /incomplete/);
  const calls = [];
  const tc = {
    libcxxHeaders: async () => new Map(),
    run: async (tool, args, inputs, outputs, opts) => {
      calls.push({ tool, args, libcxx: opts.libcxx });
      return { stderr: '', stdout: '', exitCode: 0, files: { [outputs[0]]: new Uint8Array([1]) } };
    },
  };
  assert.ok((await buildProject(tc, optIn)).ok);
  assert.deepEqual(calls.map((c) => c.libcxx), [true, true, false, true]);
  assert.ok(calls[0].args.includes('-nostdinc++'));
  assert.ok(!calls[2].args.includes('-nostdinc++'));
  assert.deepEqual(calls[3].args.filter((a) => a.includes('libcxx/')).map((a) => a.split('/').pop()),
    ['libc++.a', 'libc++abi.a']);
  assert.ok(!calls[3].args.join(' ').includes('libcxxrt-lite'));
}
assert.ok(validateRequest({ ...ok, files: { 'a.cpp': '' }, units: ['a.cpp'] }).some((e) => /not a \.c file/.test(e)));
assert.ok(validateRequest({ ...wasi, files: { 'a.cpp': '', 'a.c': '' }, units: ['a.cpp', 'a.c'] })
  .some((e) => /same object file/.test(e)));
assert.ok(validateRequest({ ...ok, exports: ['f; rm'] }).length);
assert.ok(validateRequest({ ...ok, target: 'riscv32-console', exports: ['f'] }).some((e) => /takes no exports/.test(e)));
assert.deepEqual(validateRequest({ ...ok, target: 'riscv32-console', exports: [] }), []);
const rv32 = { ...ok, target: 'riscv32-console', exports: [], debug: true };
assert.deepEqual(validateRequest(rv32), []);
for (const opt of ['-O1', '-O2', '-Os', '-Oz']) {
  assert.ok(validateRequest({ ...rv32, opt }).some((e) => /debug information requires -O0/.test(e)));
  assert.deepEqual(validateRequest({ ...rv32, opt, debug: false }), []);
}
assert.ok(validateRequest({ ...rv32, target: 'atmega328p-console' }).some((e) => /no qualified debug information/.test(e)));

// LLVM-13: only OVERLOAD lines mark a single active parameter. Its span is in
// the cleaned signature, even with nested commas and repeated argument types.
assert.equal(parseOverload('COMPLETION: scale : [#int#]scale(<#int v#>)'), null);
assert.deepEqual(parseOverload('OVERLOAD: [#int#]scale(<#int v#>)'),
  { signature: 'int scale(int v)', activeParameter: 'int v', activeRange: [10, 15] });
assert.deepEqual(parseOverload('OVERLOAD: [#void#]f(int, <#int#>)'),
  { signature: 'void f(int, int)', activeParameter: 'int', activeRange: [12, 15] });
assert.deepEqual(parseOverload('OVERLOAD: Widget()'),
  { signature: 'Widget()', activeParameter: null, activeRange: null });
const callback = parseOverload('OVERLOAD: [#int#]visit(int n, <#void (*cb)(int, int)#>)');
assert.equal(callback.signature.slice(...callback.activeRange), 'void (*cb)(int, int)');
{
  const at = { file: 'a.c', line: 1, column: 1 };
  const complete = { ...ok, operation: 'complete', at };
  const wrongLanguage = await buildProject(null, { ...complete, at: { ...at, file: 'x.cpp' }, files: { 'a.c': '', 'x.cpp': '' } });
  assert.equal(wrongLanguage.stage, 'request');
  const run = (stdout) => buildProject({ run: async () => ({ exitCode: 0, stderr: '', stdout }) }, complete);
  const many = 'COMPLETION: TOKEN\n'.repeat(MAX_COMPLETION_ITEMS + 1);
  const overload = 'OVERLOAD: [#int#]scale(<#int v#>)\n';
  const result = await run(many + 'OPENING_PAREN_LOC: a.c:1:1\n' + overload);
  assert.equal(result.items.length, MAX_COMPLETION_ITEMS);
  assert.equal(result.truncated, true);
  assert.equal(result.signatures.length, 1);
  assert.equal(result.signatures[0].activeParameter, 'int v');
  assert.equal(result.signaturesTruncated, false);
  const overloaded = await run(overload.repeat(MAX_COMPLETION_ITEMS + 1) + 'COMPLETION: TOKEN\n');
  assert.equal(overloaded.signatures.length, MAX_COMPLETION_ITEMS);
  assert.equal(overloaded.signaturesTruncated, true);
  assert.equal(overloaded.items.length, 1);
  assert.equal(overloaded.truncated, false);
  assert.deepEqual((await run('COMPLETION: TOKEN\n')).signatures, []);
}

await assert.rejects(runExport(null, 'f'), /no artifact/);
// (module (func (export "f") (result i32) i32.const 42))
const m42 = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 3, 2, 1, 0, 7, 5, 1, 1, 102, 0, 0, 10, 6, 1, 4, 0, 65, 42, 11]);
assert.equal(await runExport(m42, 'f'), 42);
await assert.rejects(runExport(m42, 'g'), /does not export/);
// (module (import "env" "x" (func)))
const withImport = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 2, 9, 1, 3, 101, 110, 118, 1, 120, 0, 0]);
await assert.rejects(runExport(withImport, 'f'), /undeclared imports: env.x/);
// Package members are verified before any of them is imported or compiled.
const enc = new TextEncoder();
const members = { 'clang.mjs': enc.encode('c'), 'lld.mjs': enc.encode('l'), 'clang.wasm': enc.encode('cw'), 'lld.wasm': enc.encode('lw') };
const manifest = { schema: 'crispllvm-package/1',
  host: { clang: { js: 'clang.mjs', wasm: 'clang.wasm' }, lld: { js: 'lld.mjs', wasm: 'lld.wasm' } },
  files: await Promise.all(Object.entries(members).map(async ([path, b]) => ({ path, bytes: b.byteLength, sha256: await sha256Hex(b) }))) };
const importFactory = async () => { throw new Error('imported an unverified package'); };
const tampered = (path, bytes) => ({ readBytes: async (p) => (p === path ? bytes : members[p]), importFactory });
await assert.rejects(loadPackage(manifest, tampered('clang.wasm', enc.encode('cX'))), (e) => e instanceof PackageError && /sha256 mismatch/.test(e.message) && e.file === 'clang.wasm');
await assert.rejects(loadPackage(manifest, tampered('lld.wasm', enc.encode('l'))), (e) => e instanceof PackageError && /1 bytes, manifest says 2/.test(e.message));
await assert.rejects(loadPackage(manifest, { readBytes: async (p) => { if (p === 'lld.mjs') throw new Error('404'); return members[p]; }, importFactory }),
  (e) => e instanceof PackageError && /unreadable/.test(e.message));
await assert.rejects(loadPackage({ ...manifest, schema: 'other' }, tampered()), PackageError);
// Engine traps: retried once in a fresh instance and reported; never compiler errors or aborts.
const fakeToolchain = (script) => ({
  calls: 0,
  async run(tool, _args, _inputs, outputs) {
    const outcome = script(tool, this.calls++);
    const files = outcome === 'ok' ? Object.fromEntries(outputs.map((o) => [o, new Uint8Array([0, 97, 115, 109])])) : {};
    return { exitCode: outcome === 'ok' ? 0 : 134, aborted: outcome !== 'ok',
      engineTrap: outcome === 'trap' ? 'call_indirect to a null table entry' : null,
      stdout: '', stderr: outcome === 'ok' ? '' : `[crispllvm] ${tool} aborted\n`, files, memoryBytes: 1, instantiateMs: 0, runMs: 0 };
  },
});
const req1 = { target: 'wasm32-unknown-unknown', opt: '-O0', units: ['a.c'], exports: [], files: { 'a.c': '' } };
// The real Emscripten factory waits for the hook's callback. A failed import
// used to strand the operation (and emit an unhandled promise rejection).
{
  const factory = ({ instantiateWasm }) => new Promise((ready) => instantiateWasm({}, ready));
  const broken = await Toolchain.load({ clangFactory: factory, lldFactory: factory,
    clangWasm: withImport, lldWasm: withImport, resourceFiles: {} });
  async function bounded(request) {
    let timer;
    try {
      return await Promise.race([buildProject(broken, request), new Promise((_, fail) => {
        timer = setTimeout(() => fail(new Error('unsettled tool startup')), 2000);
      })]);
    } finally { clearTimeout(timer); }
  }
  for (const operation of ['build', 'check', 'complete', 'hover', 'definition']) {
    const res = await bounded({ ...req1, operation, at: { file: 'a.c', line: 1, column: 1 } });
    assert.equal(res.ok, false);
    assert.equal(res.artifact, null);
    assert.deepEqual(res.engineRetries, []);
    assert.equal(res.diagnostics[0].code, 'tool-init');
    assert.equal(res.diagnostics[0].file, 'a.c');
    assert.equal(res.timings.compile[0].runMs, 0);
  }
  const run = broken.run.bind(broken);
  broken.run = (tool, ...args) => tool === 'clang' ? fakeToolchain(() => 'ok').run(tool, ...args) : run(tool, ...args);
  const link = await bounded(req1);
  assert.equal(link.stage, 'link');
  assert.equal(link.diagnostics[0].code, 'tool-init');
  assert.match(link.log, /lld failed to instantiate/);
  broken.tools.lld.module = await WebAssembly.compile(m42);
  broken.tools.lld.factory = ({ instantiateWasm }) => new Promise(() =>
    instantiateWasm({}, () => { throw new Error('callback failed'); }));
  assert.match((await bounded(req1)).log, /callback failed/);
  broken.tools.lld.factory = async () => { throw new Error('factory failed'); };
  assert.match((await bounded(req1)).log, /factory failed/);
  broken.tools.lld.factory = () => { throw new WebAssembly.RuntimeError('trap in initialization'); };
  const trap = await bounded(req1);
  assert.equal(trap.engineRetries.length, 1);
  assert.equal(trap.diagnostics[0].code, 'tool-init');
}
let tc = fakeToolchain((tool, n) => (tool === 'clang' && n === 0 ? 'trap' : 'ok'));
let r = await buildProject(tc, req1);
assert.equal(r.ok, true);
assert.deepEqual(r.engineRetries, [{ tool: 'clang', input: 'a.c', trap: 'call_indirect to a null table entry' }]);
tc = fakeToolchain(() => 'trap');
r = await buildProject(tc, req1);
assert.equal(r.ok, false);
assert.equal(r.artifact, null);
assert.equal(r.engineRetries.length, 1, 'one retry, then the trap is reported');
assert.equal(r.diagnostics.at(-1).code, 'tool-abort');
tc = fakeToolchain(() => 'abort');
r = await buildProject(tc, req1);
assert.equal(r.engineRetries.length, 0, 'an Emscripten abort is not retried');
r = await buildProject(fakeToolchain((tool, n) => (n === 0 ? 'trap' : 'ok')), req1, { ...DEFAULT_LIMITS, engineTrapRetries: 0 });
assert.equal(r.ok, false, 'retries can be disabled');
// LLVM-13: invalid cursors must fail before invoking Clang. An incomplete
// dump, a failed compiler or a partial multi-unit result cannot direct a jump.
{
  const query = { ...req1, operation: 'definition', files: { 'a.c': '/*α*/ int a;\r\n' },
    at: { file: 'a.c', line: 1, column: 12 } };
  for (const change of [{ line: 0 }, { line: 3 }, { column: 4 }, { column: 22 }, { file: 'missing.c' }]) {
    const result = await buildProject(null, { ...query, at: { ...query.at, ...change } });
    assert.equal(result.stage, 'request');
    assert.equal(result.diagnostics[0].code, 'bad-request');
  }
  const ast = JSON.stringify({ kind: 'TranslationUnitDecl', inner: [
    { id: 'v', kind: 'VarDecl', name: 'a', type: { qualType: 'int' }, loc: { file: 'a.c', offset: 11, tokLen: 1 } },
  ] });
  const fake = (stdout, exitCode = 0) => ({ run: async (tool, args, _, outputs, opts) => {
    assert.equal(tool, 'clang');
    assert.ok(args.includes('-ast-dump=json') && args.includes('-fsyntax-only'));
    assert.equal(opts.stdoutLimit, DEFAULT_LIMITS.maxAstBytes);
    assert.deepEqual(outputs, []);
    return { stdout, stderr: '', exitCode };
  } });
  const good = await buildProject(fake(ast), query);
  assert.deepEqual(good.definition, { file: 'a.c', line: 1, column: 12, length: 1 });
  assert.equal(good.memory.astBytes, ast.length);
  assert.ok(!good.log.includes('TranslationUnitDecl'));
  assert.equal((await buildProject(fake(ast), { ...query, operation: 'hover' })).definition, undefined);
  for (const [compiler, code, limits] of [
    [fake('{'), 'invalid-ast'], [fake('{}'), 'invalid-ast'], [fake(ast, 1), 'tool-failure'],
    [null, 'analysis-limit', { ...DEFAULT_LIMITS, maxNavigationUnits: 0 }],
    [null, 'analysis-limit', { ...DEFAULT_LIMITS, maxAstBytes: -1 }],
  ]) {
    const fail = await buildProject(compiler, query, limits);
    assert.equal(fail.ok, false);
    assert.equal(fail.diagnostics[0].code, code);
    assert.equal(fail.definition, null);
    assert.equal(fail.symbol, null);
  }
}
// elfToIntelHex: flash PT_LOADs only (data loaded from flash by crt0), checksummed records, EOF.
{
  const elf = new Uint8Array(52 + 2 * 32 + 40);
  const v = new DataView(elf.buffer);
  v.setUint32(0, 0x7f454c46); elf[4] = 1; elf[5] = 1;
  v.setUint32(28, 52, true); v.setUint16(42, 32, true); v.setUint16(44, 2, true);
  const ph = (i, paddr, off, size) => { const p = 52 + 32 * i; v.setUint32(p, 1, true); v.setUint32(p + 4, off, true);
    v.setUint32(p + 8, paddr, true); v.setUint32(p + 12, paddr, true); v.setUint32(p + 16, size, true); v.setUint32(p + 20, size, true); };
  ph(0, 0, 116, 20); ph(1, 0x800100, 116, 4);            // flash text; an SRAM-only segment is skipped
  for (let i = 0; i < 20; i++) elf[116 + i] = i + 1;
  const hex = elfToIntelHex(elf);
  assert.equal(hex, ':100000000102030405060708090A0B0C0D0E0F1068\n:0400100011121314A2\n:00000001FF\n');
  const { parseIntelHex } = await import(new URL('../node_modules/bw-board/src/intel-hex.js', import.meta.url).href);
  const words = parseIntelHex(hex, 0x8000);
  assert.equal(words[0], 0x0201);
  assert.equal(words[9], 0x1413);
}
await import('./wasi-host.mjs');
await import('./release.mjs');
console.log('unit: ok');
