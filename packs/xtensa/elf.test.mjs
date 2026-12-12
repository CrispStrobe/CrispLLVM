import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { inspectElf } from './elf.mjs';

const path = process.env.XTENSA_ELF || '.cache/xtensa-reference/program.elf';
assert(existsSync(path), 'Run node packs/xtensa/qualify.mjs first or set XTENSA_ELF to the linked fixture');
const elf = readFileSync(path);
const { symbols, iram, dram, relocations } = inspectElf(elf);
const u32 = i => elf.readUInt32LE(i);
const ph = u32(28), sh = u32(32);
const sections = Array.from({ length: elf.readUInt16LE(48) }, (_, i) => sh + i * 40);
const rela = sections.find(s => u32(s + 4) === 4);
const rows = Array.from({ length: u32(rela + 20) / 12 }, (_, i) => u32(rela + 16) + i * 12);
const load = rows.find(p => (u32(p + 4) & 255) === 20 && u32(p) >= symbols.main);
const code = pc => iram.byteOffset - elf.byteOffset + pc - 0x40080000;

test('every retained relocation is accounted for in the loaded image', () => {
  assert.equal(relocations.R_XTENSA_32 + relocations.R_XTENSA_SLOT0_OP, rows.length);
  assert.equal(relocations.R_XTENSA_SLOT0_OP, relocations.l32r + 2);
  assert.equal(relocations.call8, 1);
  assert.equal(relocations.j, 1);
  assert(relocations.l32r >= 8);
});

function corrupt(label, offset, mask, reason) {
  test('rejects ' + label, () => {
    const copy = Buffer.from(elf);
    copy[offset] ^= mask;
    assert.throws(() => inspectElf(copy), reason);
  });
}

corrupt('another machine', 18, 1, /Xtensa executable/);
corrupt('another entry point', 24, 4, /entry point/);
corrupt('a displaced load address', ph + 12, 4, /PT_LOAD address/);
corrupt('an oversized memory image', ph + 22, 4, /PT_LOAD size/);
corrupt('writable code', ph + 24, 2, /PT_LOAD permissions/);
corrupt('a changed data initializer', dram.byteOffset - elf.byteOffset, 16, /scale/);
corrupt('a changed BSS pointer', code(0x40080000), 4, /R_XTENSA_32/);
corrupt('a displaced startup literal', code(symbols._start) + 1, 1, /startup l32r/);
corrupt('call0 in place of call8', code(symbols.bw_halt - 3), 32, /call8 main/);
corrupt('a displaced call8', code(symbols.bw_halt - 3) + 1, 1, /call8 main/);
corrupt('a jump out of the halt loop', code(symbols.bw_halt) + 1, 1, /j bw_halt/);
corrupt('a displaced l32r', code(u32(load)) + 1, 1, /l32r relocation/);
corrupt('a changed RELA addend', load + 8, 4, /l32r relocation/);
corrupt('an unknown relocation type', load + 4, 128, /unexpected Xtensa relocation/);
corrupt('an invalid symbol index', load + 7, 1, /relocation site or symbol/);
