import assert from 'node:assert/strict';
import test from 'node:test';
import { MODES, TARGETS, compileProject, parseElfHeader, resolveTarget } from './compiler.mjs';

test('resolveTarget returns AArch64 and i386 profiles', () => {
  assert.equal(resolveTarget('aarch64-console').elfMachine, 183);
  assert.equal(resolveTarget('aarch64-console').expectedEntry, 0x80000);
  assert.equal(resolveTarget('i386-console').elfMachine, 3);
  assert.equal(resolveTarget('i386-console').expectedEntry, 0x100000);
  assert.deepEqual(Object.keys(TARGETS).sort(), ['aarch64-console', 'i386-console']);
  assert.deepEqual(MODES, ['-O0', '-Os']);
});

test('resolveTarget refuses true 16-bit x86 and 8051 targets explicitly', () => {
  for (const id of ['8086', '80286', 'dos86', 'x86-16']) {
    assert.throws(() => resolveTarget(id), /16-bit x86/);
  }
  for (const id of ['8051', 'stc89', 'stc12', 'mcs51']) {
    assert.throws(() => resolveTarget(id), /8051/);
  }
  assert.throws(() => resolveTarget('unknown-cpu'), /unknown target/);
});

test('parseElfHeader parses ELF64 AArch64 and ELF32 i386 headers', () => {
  const elf64 = new Uint8Array(64);
  elf64.set([0x7f, 0x45, 0x4c, 0x46, 2], 0);
  const dv64 = new DataView(elf64.buffer);
  dv64.setUint16(18, 183, true);
  dv64.setBigUint64(24, 0x80000n, true);
  assert.deepEqual(parseElfHeader(elf64), { elfClass: 2, machine: 183, entry: 0x80000 });

  const elf32 = new Uint8Array(52);
  elf32.set([0x7f, 0x45, 0x4c, 0x46, 1], 0);
  const dv32 = new DataView(elf32.buffer);
  dv32.setUint16(18, 3, true);
  dv32.setUint32(24, 0x100000, true);
  assert.deepEqual(parseElfHeader(elf32), { elfClass: 1, machine: 3, entry: 0x100000 });

  assert.throws(() => parseElfHeader(new Uint8Array(10)), /truncated/);
  assert.throws(() => parseElfHeader(new Uint8Array(64)), /magic/);
});

test('compileProject validates optimization flag and translation units', async () => {
  const dummyTc = { run: async () => { throw new Error('should not run'); } };
  await assert.rejects(() => compileProject(dummyTc, { target: 'aarch64-console', opt: '-O9', files: { 'a.c': '' } }), /unsupported optimization/);
  await assert.rejects(() => compileProject(dummyTc, { target: 'aarch64-console', opt: '-Os', files: {} }), /at least one C translation unit/);
  await assert.rejects(() => compileProject(dummyTc, { target: 'aarch64-console', opt: '-Os', files: { 'a.c': '' }, units: ['b.c'] }), /missing from files/);
});
