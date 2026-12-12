import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileEsp32, modes, projectUnits, runtimeMembers, target } from './compiler.mjs';
import { assemble, compile, link } from './flags.mjs';

const opts = { opt: '-Os' };
const project = Object.fromEntries(['calc.h', 'calc.c', 'main.c'].map(name =>
  [name, readFileSync(new URL('./fixture/' + name, import.meta.url), 'utf8')]));

// These stand-ins exercise the driver's checks, not the toolchain or simulator.
// Nonzero offsets catch accidental reads from the start of an underlying buffer.
function recorder(alter) {
  const calls = [];
  const runtimeFiles = { 'xtensa/boot.s': Uint8Array.of(1), 'xtensa/esp32.ld': Uint8Array.of(2) };
  async function run(tool, args, inputs, [output], { argv0 }) {
    const exe = tool === 'lld';
    const bytes = new Uint8Array(192).subarray(12);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    bytes.set([127, 69, 76, 70, 1, 1, 1]);
    bytes.set([exe ? 2 : 1, 0, 94, 0, 1], 16);
    view.setUint32(32, 100, true);
    bytes.set([52, 0, 32, 0, exe ? 1 : 0, 0, 40, 0, 2], 40);
    if (exe) {
      view.setUint32(24, 0x4008000c, true);
      view.setUint32(28, 52, true);
      [1, 84, 0x40080000, 0x40080000, 16, 16, 5, 4].forEach((x, i) => view.setUint32(52 + i * 4, x, true));
    }
    calls.push({ tool, args, inputs, output, argv0, bytes });
    const result = { exitCode: 0, files: { [output]: bytes }, runMs: calls.length, memoryBytes: 4096 };
    alter?.(output, result, bytes);
    return result;
  }
  return { calls, runtimeFiles, run };
}

test('the native flags keep the classic ESP32 target and object order', () => {
  assert.equal(target, 'xtensa');
  assert.deepEqual(runtimeMembers, ['boot.s', 'esp32.ld']);
  assert.deepEqual(modes, ['-O0', '-Os', '-O2']);
  const cpu = ['-triple', 'xtensa-esp-elf', '-target-cpu', 'esp32'];
  assert.deepEqual(assemble, ['-cc1as', ...cpu, '-filetype', 'obj', 'boot.s', '-o', 'boot.o']);
  assert.deepEqual(compile('main', '-Os'), ['-cc1', ...cpu, '-mrelocation-model', 'static', '-ffreestanding',
    '-nostdsysteminc', '-nobuiltininc', '-std=c11', '-Wall', '-Wextra', '-Werror', '-emit-obj', '-Os', 'main.c', '-o', 'main.o']);
  assert.deepEqual(link, ['--emit-relocs', '-T', 'esp32.ld', 'boot.o', 'main.o', 'calc.o', '-o', 'program.elf']);
});

for (const opt of modes) {
  test('assemble startup, compile only project text, link only script and generated objects at ' + opt, async () => {
    const tc = recorder();
    const { elf, stats } = await compileEsp32(tc, project, { opt });
    const [boot, main, calc, exe] = tc.calls;
    assert.deepEqual(tc.calls.map(c => c.argv0), ['clang', 'clang', 'clang', 'ld.lld']);
    assert.deepEqual(tc.calls.map(c => c.output), ['boot.o', 'main.o', 'calc.o', 'program.elf']);
    assert.deepEqual(tc.calls.map(c => c.args), [assemble, compile('main', opt), compile('calc', opt), link]);
    assert.deepEqual(boot.inputs, { 'boot.s': tc.runtimeFiles['xtensa/boot.s'] });
    assert.deepEqual(main.inputs, project);
    assert.deepEqual(calc.inputs, project);
    assert.deepEqual(exe.inputs, { 'esp32.ld': tc.runtimeFiles['xtensa/esp32.ld'],
      'boot.o': boot.bytes, 'main.o': main.bytes, 'calc.o': calc.bytes });
    assert.equal(elf, exe.bytes);
    assert.deepEqual(stats, ['clang', 'clang', 'clang', 'lld'].map((tool, i) => ({ tool, runMs: i + 1, memoryBytes: 4096 })));
  });
}

test('snapshot sources before assembly and keep nested basenames and boot.c distinct', async () => {
  const tc = recorder();
  const sources = { 'z/a.c': '', 'a/a.c': '', 'a/a.h': 'original', 'boot.c': '' };
  const pending = compileEsp32(tc, sources, opts);
  sources['a/a.h'] = 'changed';
  await pending;
  const last = tc.calls.at(-1);
  assert.deepEqual(last.args.slice(3, -2), ['boot.o', 'a/a.o', '.boot.o', 'z/a.o']);
  for (const c of tc.calls.slice(0, -1)) {
    assert.equal(c.args.at(-1), c.output);
    assert.equal(last.inputs[c.output], c.bytes);
    if (c.output !== 'boot.o') assert.equal(c.inputs['a/a.h'], 'original');
  }
});

test('reject unsupported optimizations and absent startup or script before running tools', async () => {
  const tc = recorder();
  for (const opt of [undefined, '-O3', ['-Os'], '-Xclang']) {
    await assert.rejects(compileEsp32(tc, project, { opt }), /optimization mode/);
  }
  for (const name of runtimeMembers) {
    const key = 'xtensa/' + name;
    const original = tc.runtimeFiles[key];
    for (const bad of [undefined, 'wrong type', new Uint8Array()]) {
      tc.runtimeFiles[key] = bad;
      await assert.rejects(compileEsp32(tc, project, opts), /missing runtime/);
    }
    tc.runtimeFiles[key] = original;
  }
  assert.equal(tc.calls.length, 0);
});

test('bound the file map, unit count, paths and UTF-8 bytes before assembly', async () => {
  const tc = recorder();
  const files = (n, ext, text = '') => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + ext, text]));
  const full = 'é'.repeat(32768);
  assert.equal(projectUnits({ ...files(16, '.c'), ...files(48, '.h') }).length, 16);
  assert.equal(projectUnits(files(8, '.c', full)).length, 8);
  for (const sources of [null, [], new Map(), {}, { 'a.h': '' }, { 'a.c': 1 }, { 'a.c': '\0' },
    { get 'a.c'() { throw new Error('getter invoked'); } }, files(17, '.c'), { ...project, ...files(62, '.h') },
    files(1, '.c', full + 'x'), files(9, '.c', full)]) {
    await assert.rejects(compileEsp32(tc, sources, opts), /source/);
  }
  for (const name of ['boot.o', 'boot.s', 'esp32.ld', 'c.cpp', '/a.c', '../b.h', 'a/../b.c', 'a//b.c', 'a.o/b.c',
    'main.c/z.h', 'a\\b.c', '-Xclang.c', '@cmd.c', '.boot.c', 'a'.repeat(191) + '.c']) {
    await assert.rejects(compileEsp32(tc, { ...project, [name]: '' }, opts), /invalid source path/);
  }
  assert.equal(tc.calls.length, 0);
});

test('preserve useful Clang and LLD errors, discard failed outputs and rebuild from scratch', async () => {
  let fail = 'main.o';
  const tc = recorder((path, result) => {
    if (path !== fail) return;
    result.exitCode = 1;
    result.stderr = (path === 'main.o' ? "main.c:1:10: fatal error: 'calc.h' file not found" :
      'ld.lld: error: undefined symbol: calc') + '\n' + 'x'.repeat(10000);
  });
  await assert.rejects(compileEsp32(tc, { 'main.c': project['main.c'] }, opts),
    e => e.message.includes("main.c:1:10: fatal error: 'calc.h' file not found") && e.message.length <= 8192);
  assert.equal(tc.calls.length, 2);
  fail = 'program.elf';
  const { 'main.c': main, 'calc.h': header } = project;
  await assert.rejects(compileEsp32(tc, { 'main.c': main, 'calc.h': header }, opts), /undefined symbol: calc/);
  assert.deepEqual(tc.calls.at(-1).args, link.filter(x => x !== 'calc.o'));
  fail = null;
  assert.equal((await compileEsp32(tc, project, opts)).stats.length, 4);
  assert.equal(tc.calls.filter(c => c.output === 'boot.o').length, 3);
});

for (const [path, count] of [['boot.o', 1], ['main.o', 2], ['program.elf', 4]]) {
  test(path + ' refuses tool errors, truncation and incorrect ELF headers immediately', async () => {
    for (const [alter, expected] of [
      [r => { r.aborted = true; }, /aborted/],
      [r => { r.initError = 'failed to instantiate'; }, /failed to instantiate/],
      [r => { delete r.files; }, /no output/],
      [(r, b) => { r.files[path] = b.subarray(0, 51); }, /invalid ELF/],
      ...[0, 4, 5, 6, 16, 18, 20, 32, 40, 46, 48, ...(path === 'program.elf' ? [24, 28, 42, 44, 52, 64, 68, 74, 76] : [])]
        .map(i => [(_, bytes) => { bytes[i] ^= 128; }, /ELF|ESP32|Xtensa/]),
    ]) {
      const tc = recorder((output, result, bytes) => { if (path === output) alter(result, bytes); });
      await assert.rejects(compileEsp32(tc, project, opts), expected);
      assert.equal(tc.calls.length, count);
    }
  });
}
