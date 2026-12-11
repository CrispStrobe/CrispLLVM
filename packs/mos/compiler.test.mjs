import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { compileEater, modes, runtimeMembers, target } from './compiler.mjs';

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
    const { rom, stats } = await compileEater(tc, sdk, { ...sources, 'main.c.o': 'unexpected' }, mode);
    assert.equal(rom.length, 32768);
    assert.equal(stats.length, 3);
    assert.deepEqual(tc.calls.map(c => c.argv0), ['clang', 'clang', 'ld.lld']);
    assert.deepEqual(tc.calls.map(c => c.output), ['main.c.o', 'calc.c.o', 'eater.bin']);
    for (const c of tc.calls.slice(0, 2)) {
      assert.deepEqual(c.inputs, sources);
      assert.ok(c.args.includes(mode.lto ? '-flto' : '-fno-lto'));
      assert.ok(c.args.includes(mode.opt));
      assert.ok(c.args.includes('-mcpu=mosw65c02'));
    }
    const link = tc.calls[2];
    assert.ok(link.args.includes('link.ld') || link.args.includes('-Tlink.ld'));
    assert.ok(link.args.includes('main.c.o') && link.args.includes('calc.c.o'));
    assert.ok(link.inputs['main.c.o'] instanceof Uint8Array);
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
