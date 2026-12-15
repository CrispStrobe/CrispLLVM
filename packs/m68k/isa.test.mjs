import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { classifyM68kOpcodeWord, validateM68kBaseImage } from './isa.mjs';

const lock = JSON.parse(readFileSync(new URL('./inputs.json', import.meta.url), 'utf8'));

test('AMIGA-06 inputs lock pins LLVM 23.1.7 M68k experimental target and 32/64-bit integer builtins', () => {
  assert.equal(lock.target, 'm68k-bare-68000');
  assert.equal(lock.contract.cpu, 'M68000');
  assert.equal(lock.contract.endian, 'big');
  assert.equal(lock.contract.fpu, false);
  assert.equal(lock.contract.pic, false);
  for (const required of ['mulsi3.c', 'divsi3.c', 'udivsi3.c', 'muldi3.c', 'divdi3.c', 'mulosi4.c', 'mulodi4.c']) {
    assert.ok(lock.builtins.files.includes(required), 'missing required base-68000 builtin ' + required);
  }
  assert.equal(new Set(lock.builtins.files).size, lock.builtins.files.length);
});

test('AMIGA-06 base-68000 ISA validator accepts MC68000 opcodes and rejects FPU/68020+ opcodes', () => {
  assert.equal(classifyM68kOpcodeWord(0x4e75), null); // RTS
  assert.equal(classifyM68kOpcodeWord(0x702a), null); // MOVEQ #42, D0
  assert.equal(classifyM68kOpcodeWord(0x4eb9), null); // JSR abs.l

  assert.match(classifyM68kOpcodeWord(0xf200), /Line-F.*FPU/);
  assert.match(classifyM68kOpcodeWord(0xa000), /Line-A/);
  assert.match(classifyM68kOpcodeWord(0x4e7a), /MOVEC/);
  assert.match(classifyM68kOpcodeWord(0x4c00), /MULS\.L/);
  assert.match(classifyM68kOpcodeWord(0x4c40), /DIVS\.L/);
  assert.match(classifyM68kOpcodeWord(0x08c0), /CAS/);

  const ok = validateM68kBaseImage({
    image: new Uint8Array([0x70, 0x2a, 0x4e, 0x75]),
    entry: 0x1000,
    layout: { loadAddress: 0x1000, textStart: 0x1000, textSize: 4 },
    symbols: [{ name: '_start', address: 0x1000 }],
  });
  assert.equal(ok.checkedEntries, 1);

  assert.throws(
    () =>
      validateM68kBaseImage({
        image: new Uint8Array([0xf2, 0x00, 0x4e, 0x75]),
        entry: 0x1000,
        layout: { loadAddress: 0x1000, textStart: 0x1000, textSize: 4 },
        symbols: [{ name: '_start', address: 0x1000 }],
      }),
    /Line-F.*FPU/,
  );
});
