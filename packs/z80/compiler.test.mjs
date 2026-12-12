import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compileZ80, modes, profiles, projectUnits, runtimeMembers, target } from './compiler.mjs';

const options = { profile: 'bench', opt: '-Os' };
const hello = { 'hello.c': 'volatile unsigned char switches; int main(void) { return switches; }' };

// Record the Wasm calls and construct only the header fields the driver checks.
// Actual object contents and execution are compared in the native/browser gate.
function recorder() {
  const calls = [];
  const runtimeFiles = Object.fromEntries(runtimeMembers.map((p, i) => [target + '/' + p, Uint8Array.of(i)]));
  async function run(tool, args, inputs, [output], { argv0 }) {
    const bytes = new Uint8Array(64).subarray(12);
    bytes.set([127, 69, 76, 70, 1, 1, 1]);
    bytes.set([tool === 'clang' ? 1 : 2, 0, 220, 0], 16);
    if (args.includes('cpm.ld')) bytes[25] = 1;
    calls.push({ tool, args, inputs, output, argv0, bytes });
    return { exitCode: 0, files: { [output]: bytes }, runMs: calls.length, memoryBytes: 1024 };
  }
  return { runtimeFiles, calls, run };
}

test('runtime inventory is limited to startup objects, scripts and the rebuilt arithmetic archive', () => {
  assert.equal(target, 'z80');
  assert.deepEqual(runtimeMembers, ['bench.ld', 'boot.o', 'cpm.ld', 'cpm-start.o', 'helpers.a']);
  assert.deepEqual(profiles, ['bench', 'cpm']);
  assert.deepEqual(modes, ['-O0', '-Os', '-O2']);
});

for (const profile of profiles) {
  for (const opt of modes) {
    test(profile + ' ' + opt + ' uses native C flags, object order, startup and memory map', async () => {
      const tc = recorder();
      const bench = profile === 'bench';
      const first = bench ? 'main.c' : 'cpm.c';
      const sources = Object.fromEntries(['calc.c', 'calc.h', first].map(name =>
        [name, readFileSync(new URL('./fixture/' + name, import.meta.url), 'utf8')]));
      const { elf, stats } = await compileZ80(tc, sources, { profile, opt });
      assert.deepEqual(tc.calls.map(c => c.argv0), ['clang', 'clang', 'ld.lld']);
      assert.deepEqual(stats, ['clang', 'clang', 'lld'].map((tool, i) => ({ tool, runMs: i + 1, memoryBytes: 1024 })));
      for (const [i, unit] of [first, 'calc.c'].entries()) {
        const call = tc.calls[i];
        assert.deepEqual(call.inputs, sources);
        assert.equal(call.output, 'unit-' + i + '.o');
        assert.deepEqual(call.args, ['--no-default-config', '--target=z80', opt, '-std=c11',
          '-ffreestanding', '-nostdinc', '-Wall', '-Wextra', '-Werror', '-c', unit, '-o', call.output]);
      }
      const link = tc.calls[2];
      const script = bench ? 'bench.ld' : 'cpm.ld';
      const start = bench ? 'boot.o' : 'cpm-start.o';
      assert.deepEqual(link.args, ['-T', script, start, 'unit-0.o', 'unit-1.o', 'helpers.a', '-o', link.output]);
      assert.deepEqual(link.inputs, {
        [script]: tc.runtimeFiles['z80/' + script], [start]: tc.runtimeFiles['z80/' + start],
        'helpers.a': tc.runtimeFiles['z80/helpers.a'], 'unit-0.o': tc.calls[0].bytes, 'unit-1.o': tc.calls[1].bytes,
      });
      assert.equal(elf, link.bytes);
    });
  }
}

test('arbitrary units, repeated basenames and startup-like names cannot overwrite runtime objects', async () => {
  const tc = recorder();
  const files = { 'z/math.c': '', 'boot.c': '', 'a/math.c': '', 'a/math.h': '' };
  const pending = compileZ80(tc, files, options);
  files['boot.c'] = 'edited';
  await pending;
  const link = tc.calls.pop();
  assert.deepEqual(tc.calls.map(c => c.args.at(-3)), ['a/math.c', 'boot.c', 'z/math.c']);
  assert.ok(tc.calls.every(c => c.inputs['boot.c'] === '' && c.bytes === link.inputs[c.output]));
  assert.equal(link.inputs['boot.o'], tc.runtimeFiles['z80/boot.o']);
  const single = recorder();
  delete single.runtimeFiles['z80/cpm-start.o'];
  assert.equal((await compileZ80(single, hello, options)).stats.length, 2);
});

test('refuse unsupported profiles, flags and missing runtime members before starting Clang', async () => {
  const tc = recorder();
  for (const bad of [undefined, {}, { opt: '-Os' }, { profile: 'cpm' }, { ...options, profile: 'other' },
    { ...options, opt: '-O3' }, { ...options, opt: ['-Os'] }, { ...options, opt: '-Xclang' }]) {
    await assert.rejects(compileZ80(tc, hello, bad), /unsupported Z80/);
  }
  assert.equal(tc.calls.length, 0);
  for (const file of runtimeMembers) {
    const partial = recorder();
    const profile = file.startsWith('cpm') ? 'cpm' : 'bench';
    delete partial.runtimeFiles['z80/' + file];
    await assert.rejects(compileZ80(partial, hello, { ...options, profile }), /missing runtime/);
    assert.equal(partial.calls.length, 0);
  }
});

test('reject wrong file shape, unsafe paths, excess units and oversized UTF-8 projects', async () => {
  const tc = recorder();
  const files = (n, ext, source = '') => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + ext, source]));
  const full = 'é'.repeat(32768);
  assert.equal(projectUnits({ ...files(16, '.c'), ...files(48, '.h') }, 'bench').length, 16);
  assert.equal(projectUnits(files(8, '.c', full), 'cpm').length, 8);
  for (const sources of [null, [], new Map(), {}, { 'only.h': '' }, { 'a.c': null }, { 'a.c': '\0' },
    { get 'a.c'() { throw new Error('getter invoked'); } }, files(17, '.c'), { ...hello, ...files(64, '.h') },
    files(1, '.c', full + 'a'), files(9, '.c', full)]) {
    await assert.rejects(compileZ80(tc, sources, options), /source/);
  }
  for (const name of ['boot.o', 'helpers.a', 'bench.ld', 'cpm.s', 'bad.cpp', '/main.c', '../up.h',
    'src/../main.c', 'x//file.h', 'hello.c/foo.h', 'a\\b.c', '-Xclang.c', '@cmd.c', 'a'.repeat(191) + '.c']) {
    await assert.rejects(compileZ80(tc, { ...hello, [name]: '' }, options), /invalid source path/);
  }
  assert.equal(tc.calls.length, 0);
});

for (const tool of ['clang', 'lld']) {
  test(tool + ' rejects abort, initialization failure, missing, truncated and wrong-target outputs', async () => {
    for (const [damage, message] of [
      [r => { r.exitCode = 1; r.stderr = 'bad input'; }, /failed.*bad input/],
      [r => { r.aborted = true; }, /failed.*aborted/],
      [r => { r.exitCode = 1; r.initError = 'startup failed'; }, /failed.*startup failed/],
      [r => { delete r.files; }, /failed.*no output/],
      [(r, out) => { r.files[out] = r.files[out].subarray(0, 51); }, /invalid ELF/],
      [(r, out) => { r.files[out][5] = 2; }, /invalid ELF/],
      [(r, out) => { r.files[out][18] = 3; }, /expected Z80/],
      [(r, out) => { r.files[out][16] = tool === 'clang' ? 2 : 1; }, /expected Z80/],
    ]) {
      const tc = recorder();
      const original = tc.run;
      tc.run = async (...args) => {
        const r = await original(...args);
        if (args[0] === tool) damage(r, args[3][0]);
        return r;
      };
      await assert.rejects(compileZ80(tc, hello, options), message);
      assert.equal(tc.calls.length, tool === 'clang' ? 1 : 2);
    }
  });
}
