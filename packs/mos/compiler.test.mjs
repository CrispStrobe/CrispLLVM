import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { compileEater, modes, projectUnits, runtimeMembers, target } from './compiler.mjs';

const { sdk } = JSON.parse(readFileSync(new URL('./inputs.json', import.meta.url)));
const sources = { 'main.c': 'main', 'calc.c': 'calc', 'calc.h': 'header' };

// A recording test double checks the JS/Worker boundary. Only the native
// comparison and offline Chromium run can certify the actual compiler.
function recorder() {
  const calls = [];
  const runtimeFiles = Object.fromEntries(runtimeMembers(sdk).map(p => [target + '/' + p, Uint8Array.of(1)]));
  async function run(tool, args, inputs, [output], { argv0 }) {
    calls.push({ tool, args, inputs, output, argv0 });
    const bytes = tool === 'lld' ? new Uint8Array(32768) :
      args.includes('-flto') ? Uint8Array.of(66, 67, 192, 222) : Uint8Array.of(127, 69, 76, 70);
    if (tool === 'lld') bytes.set([0, 128, 0, 128, 0, 128], 0x7ffa);
    return { exitCode: 0, files: { [output]: bytes } };
  }
  return { runtimeFiles, run, calls };
}

test('runtime contains no fixture objects, source files or ROM', () => {
  const files = runtimeMembers(sdk);
  assert.equal(new Set(files).size, files.length);
  assert.equal(files.length, sdk.linker.length + sdk.startup.length + 3);
  assert.ok(files.every(f => !f.includes('/') && /[.](ld|a|o)$/.test(f)));
  assert.ok(!files.includes('main.c.o') && !files.includes('calc.c.o'));
});

for (const mode of modes) {
  test('two separate compiles and a direct ELF linker, ' + mode.opt + ' lto=' + mode.lto, async () => {
    const tc = recorder();
    const { rom, stats } = await compileEater(tc, sdk, sources, mode);
    assert.equal(rom.length, 32768);
    assert.equal(stats.length, 3);
    assert.deepEqual(tc.calls.map(c => c.argv0), ['clang', 'clang', 'ld.lld']);
    assert.deepEqual(tc.calls.map(c => c.output), ['unit-0.o', 'unit-1.o', 'eater.bin']);
    for (const c of tc.calls.slice(0, 2)) {
      assert.deepEqual(c.inputs, sources);
      assert.ok(c.args.includes(mode.lto ? '-flto' : '-fno-lto'));
      assert.ok(c.args.includes(mode.opt));
      assert.ok(c.args.includes('-mcpu=mosw65c02'));
    }
    const link = tc.calls[2];
    assert.ok(link.args.includes('link.ld') || link.args.includes('-Tlink.ld'));
    assert.ok(link.args.includes('unit-0.o') && link.args.includes('unit-1.o'));
    assert.ok(link.inputs['unit-0.o'] instanceof Uint8Array);
    assert.equal(link.args.includes('-zp-avail=218'), mode.lto);
    assert.equal(link.args.includes('libeater-lto.a'), mode.lto);
    assert.equal(link.args.includes('libeater.a'), !mode.lto);
  });
}

test('reject mismatched optimization, inputs or incomplete pack before invocation', async () => {
  const tc = recorder();
  await assert.rejects(compileEater(tc, sdk, sources, { opt: '-O0', lto: true }), /unsupported/);
  await assert.rejects(compileEater(tc, sdk, {}, modes[0]), /source/);
  await assert.rejects(compileEater(tc, sdk, { ...sources, 'calc.h': 'ü'.repeat(32769) }, modes[0]), /source/);
  delete tc.runtimeFiles[target + '/link.ld'];
  await assert.rejects(compileEater(tc, sdk, sources, modes[0]), /missing runtime/);
  assert.equal(tc.calls.length, 0);
});

test('propagate compiler and linker failures and reject a wrong object format or ROM size', async () => {
  for (const tool of ['clang', 'lld']) {
    const tc = recorder();
    const run = tc.run;
    tc.run = async (t, ...args) => t === tool ? { exitCode: 1, stderr: 'bad input' } : run(t, ...args);
    await assert.rejects(compileEater(tc, sdk, sources, modes[0]), new RegExp(tool + ' failed.*bad input'));
    tc.run = async (t, ...args) => t === tool ?
      { exitCode: 0, files: { [args[2][0]]: Uint8Array.of(1) } } : run(t, ...args);
    await assert.rejects(compileEater(tc, sdk, sources, modes[0]), tool === 'clang' ? /object format/ : /32 KiB/);
  }
});

test('one or several translation units without required fixture names, deterministic link order', async () => {
  for (const files of [
    { 'hello.c': 'int main(void) { return 42; }' },
    { 'z/lib.c': 'int z;', 'a/lib.c': 'int a;', 'inc/lib.h': 'extern int z;', 'copy-data.c': 'int main(void);' },
  ]) {
    const tc = recorder();
    const units = Object.keys(files).filter(p => p.endsWith('.c')).sort();
    const result = await compileEater(tc, sdk, files, modes[2]);
    const link = tc.calls.pop();
    assert.equal(result.stats.length, units.length + 1);
    assert.deepEqual(tc.calls.map(c => c.args.at(-3)), units);
    assert.deepEqual(Object.keys(link.inputs).filter(name => !runtimeMembers(sdk).includes(name)),
      units.map((_, i) => 'unit-' + i + '.o'));
    assert.deepEqual(link.inputs['copy-data.c.o'], Uint8Array.of(1));
    assert.ok(tc.calls.every(c => c.inputs === files && link.args.includes(c.output)));
  }
  assert.deepEqual(projectUnits({ 'calc.c': '', 'main.c': '' }), ['main.c', 'calc.c']);
});

test('restrict input shape, path, file count and UTF-8 budgets before invoking tools', async () => {
  const tc = recorder();
  const files = (n, ext, source = '') => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + ext, source]));
  const full = 'é'.repeat(32768);
  assert.equal(projectUnits({ ...files(16, '.c'), ...files(48, '.h') }).length, 16);
  assert.equal(projectUnits(files(8, '.c', full)).length, 8);
  for (const bad of [null, [], new Map(), { 'a.h': '' }, { 'a.c': null }, { 'a.c': '\0' },
    files(17, '.c'), { ...files(1, '.c'), ...files(64, '.h') }, files(9, '.c', full)]) {
    await assert.rejects(compileEater(tc, sdk, bad, modes[0]), /source/);
  }
  for (const name of ['libeater.a', 'main.c.o', 'link.ld', 'halt.S', 'bad.cpp', '/main.c',
    'dir/../main.c', 'x//file.h', 'x.c/foo.h', 'a\\b.c', '-Xclang.c', '@response.c', 'a'.repeat(191) + '.c']) {
    await assert.rejects(compileEater(tc, sdk, { ...sources, [name]: '' }, modes[0]), /invalid source path/);
  }
  assert.equal(tc.calls.length, 0);
});

test('reject invalid vectors even for a full-size image', async () => {
  const tc = recorder();
  const run = tc.run;
  tc.run = async (...args) => {
    const r = await run(...args);
    r.files['eater.bin']?.fill(255, 0x7ffc, 0x7ffe);
    return r;
  };
  await assert.rejects(compileEater(tc, sdk, sources, modes[0]), /vector/);
});
