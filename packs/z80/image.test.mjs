import assert from 'node:assert/strict';
import test from 'node:test';
import { readZ80Image } from './image.mjs';

const text = 0x90, data = 0xb0, sym = 0xc0, names = 0x120, sh = 0x150;
const load = 52, init = load + 32;

// Deliberately use a slice, two PT_LOADs, nonzero padding and a .bss
// which extends past the last initialized byte in both profiles.
function sample(bench = true) {
  const entry = bench ? 0 : 0x100;
  const ram = bench ? 0x8000 : entry + 6;
  const bss = bench ? ram + 2 : 0x180;
  const elf = new Uint8Array(7 + sh + 6 * 40).subarray(7);
  const v = new DataView(elf.buffer, elf.byteOffset);
  const half = (p, ...args) => args.forEach((x, i) => v.setUint16(p + 2 * i, x, true));
  const word = (p, ...args) => args.forEach((x, i) => v.setUint32(p + 4 * i, x, true));
  elf.set([0x7f, 69, 76, 70, 1, 1, 1]);
  half(16, 2, 220);
  word(20, 1, entry, load, sh, 1);
  half(40, 52, 32, 2, 40, 6);
  word(load, 1, text, entry, entry, 6, 6, 5, 1);
  word(init, 1, data, ram, entry + 6, 2, bss + 2 - ram, 6, 1);
  elf.set([0xc3, 3, entry >> 8, 0x76, 0xcc, 0xcc], text);
  elf.set([0xf9, 0xff], data);
  word(sh + 40, 0, 1, 6, entry, text, 4);
  word(sh + 80, 0, 1, 3, ram, data, 2);
  word(sh + 120, 0, 8, 3, bss, data + 2, 2);
  word(sh + 160, 0, 2, 0, 0, sym, 6 * 16, 5, 2, 4, 16);
  const strings = new TextEncoder().encode('\0_start\0_scale\0__data_size\0_result\0');
  word(sh + 200, 0, 3, 0, 0, names, strings.length);
  elf.set(strings, names);
  const symbol = (i, name, value, binding, section) => {
    word(sym + 16 * i, name, value, 0);
    half(sym + 16 * i + 12, binding << 4, section);
  };
  symbol(1, 1, entry + 1, 0, 1); // local with a duplicate name
  symbol(2, 1, entry, 1, 1);
  symbol(3, 8, ram, 2, 2);
  symbol(4, 15, 2, 1, 0xfff1);
  symbol(5, 27, bss, 1, 3);
  return { elf, word, half };
}

test('bench .data loads from ROM, symbols describe RAM and section gaps are zero', () => {
  const { bytes, symbols } = readZ80Image(sample().elf, 'bench');
  assert.deepEqual(bytes, Uint8Array.of(0xc3, 3, 0, 0x76, 0, 0, 0xf9, 0xff));
  assert.deepEqual(symbols, { _start: 0, _scale: 0x8000, __data_size: 2, _result: 0x8002 });
});

test('COM omits page zero, BSS and record padding', () => {
  const { bytes, symbols } = readZ80Image(sample(false).elf, 'cpm');
  assert.deepEqual(bytes, Uint8Array.of(0xc3, 3, 1, 0x76, 0, 0, 0xf9, 0xff));
  assert.deepEqual(symbols, { _start: 0x100, _scale: 0x106, __data_size: 2, _result: 0x180 });
});

test('reject truncated ELF views, other processors and mismatched profiles', () => {
  const { elf, half, word } = sample();
  for (const n of [0, 51, data, elf.length - 1]) {
    assert.throws(() => readZ80Image(elf.subarray(0, n), 'bench'), /invalid Z80 ELF/);
  }
  assert.throws(() => readZ80Image(elf, 'other'), /profile/);
  assert.throws(() => readZ80Image(elf, 'cpm'), /entry/);
  word(36, 5); // SM83
  assert.throws(() => readZ80Image(elf, 'bench'), /executable/);
  word(36, 1);
  half(18, 3);
  assert.throws(() => readZ80Image(elf, 'bench'), /executable/);
});

test('reject out-of-bounds, overlapping and unmapped loads and malformed symbol tables', () => {
  for (const [at, value, error] of [
    [init + 4, 0xffffffff, /segment bounds/],
    [init + 12, 0x7fff, /outside image/],
    [init + 12, 2, /overlapping/],
    [init + 8, 0x8001, /matching load/],
    [sh + 120 + 12, 0xfaff, /outside memory/],
    [sh + 200 + 20, 0xffffffff, /section bounds/],
    [sh + 160 + 24, 7, /index/],
    [sh + 160 + 36, 0, /symbol table/],
    [sym + 32, 0xffffffff, /symbol name/],
    [sym + 36, 2, /_start/],
  ]) {
    const { elf, word } = sample();
    word(at, value);
    assert.throws(() => readZ80Image(elf, 'bench'), error);
  }
});
