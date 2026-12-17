import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  MOS_RETRO_PROFILES,
  buildAcornInf,
  buildC64Prg,
  decodeIntelHex,
  encodeIntelHex,
  encodeKim1Papertape,
  getMosRetroProfile,
  mosRetroFlags,
  parseAtari2600Rom,
  parseC64Prg,
} from './extensions.mjs';

const HERE = new URL('./', import.meta.url);

test('MOS retro profile registry covers C64, VIC-20, KIM-1, Electron/BBC, Atari 2600, and Apple II', () => {
  assert.deepEqual(
    Object.keys(MOS_RETRO_PROFILES).sort(),
    ['apple2', 'atari2600', 'bbc-b', 'bbc-master', 'c64', 'electron', 'kim1', 'kim1-expanded', 'vic20'],
  );
  for (const [id, spec] of Object.entries(MOS_RETRO_PROFILES)) {
    assert.equal(spec.profileId, id);
    assert.equal(spec.triple, 'mos');
    assert.ok(spec.cpu === 'mos6502' || spec.cpu === 'mosw65c02');
    const ld = readFileSync(new URL(spec.linkerScript, HERE), 'utf8');
    const crt0 = readFileSync(new URL(spec.startup, HERE), 'utf8');
    assert.ok(ld.includes('MEMORY'), `${id} linker script missing MEMORY`);
    assert.ok(crt0.includes('_start:'), `${id} startup missing _start`);
  }
  assert.equal(getMosRetroProfile('bbc-master').cpu, 'mosw65c02');
  assert.equal(getMosRetroProfile('electron').cpu, 'mos6502');
});

test('MOS retro profile lookup refuses already-shipped Eater and dedicated NES profiles', () => {
  assert.throws(() => getMosRetroProfile('eater6502'), /Ben Eater/);
  assert.throws(() => getMosRetroProfile('nes-nrom'), /packs\/mos\/nes/);
  assert.throws(() => getMosRetroProfile('unknown-6502'), /unknown MOS retro profile/);
});

test('mosRetroFlags builds compiler and linker flags reusing mos-v0.1.1', () => {
  const c64 = mosRetroFlags('c64', { opt: '-Os', lto: true });
  const cArgs = c64.compile('main.c');
  assert.ok(cArgs.includes('-mcpu=mos6502'));
  assert.ok(cArgs.includes('-flto'));
  const lArgs = c64.linkObjects(['main.o']);
  assert.ok(lArgs.includes('-plugin-opt=mcpu=mos6502'));
  assert.ok(lArgs.includes('-Tlink.ld'));
});

test('C64 .PRG builder emits valid $0801 BASIC SYS 2061 stub and round-trips', () => {
  const payload = new Uint8Array([0xa9, 0x2a, 0x60]); // LDA #$2A; RTS
  const prg = buildC64Prg(payload);
  assert.equal(prg[0], 0x01);
  assert.equal(prg[1], 0x08);
  const parsed = parseC64Prg(prg);
  assert.equal(parsed.loadAddress, 0x0801);
  assert.equal(parsed.sysEntry, 2061);
  assert.deepEqual(prg.subarray(prg.length - 3), payload);

  const raw = buildC64Prg(payload, { loadAddress: 0xc000, basicSysStub: false });
  assert.equal(raw.length, 5);
  assert.equal(parseC64Prg(raw).loadAddress, 0xc000);
  assert.equal(parseC64Prg(raw).sysEntry, null);
});

test('KIM-1 Intel HEX and papertape encoders round-trip cleanly', () => {
  const payload = new Uint8Array([0xa9, 0x42, 0x20, 0xa0, 0x1e, 0x4c, 0x4f, 0x1c]);
  const ihex = encodeIntelHex(payload, 0x0200);
  assert.ok(ihex.startsWith(':08020000'));
  assert.ok(ihex.endsWith(':00000001FF\n'));
  const decoded = decodeIntelHex(ihex);
  assert.equal(decoded.baseAddress, 0x0200);
  assert.deepEqual(decoded.bytes, payload);

  const tape = encodeKim1Papertape(payload, 0x0200);
  assert.ok(tape.startsWith(';080200'));
  assert.ok(tape.includes(';0000010001'));
});

test('Acorn .inf sidecar builder formats DFS metadata', () => {
  const inf = buildAcornInf({ name: 'HELLO', loadAddress: 0x1900, length: 0x123 });
  assert.equal(inf, '$.HELLO 001900 001900 000123\n');
  assert.throws(() => buildAcornInf({ name: 'TOOLONGNAME', length: 16 }), /invalid Acorn DFS/);
});

test('Atari 2600 4 KiB ROM parser validates 6507 reset/NMI/IRQ vectors', () => {
  const rom = new Uint8Array(0x1000);
  rom[0x0ffa] = 0x00; rom[0x0ffb] = 0xf0;
  rom[0x0ffc] = 0x00; rom[0x0ffd] = 0xf0;
  rom[0x0ffe] = 0x20; rom[0x0fff] = 0xf0;
  const parsed = parseAtari2600Rom(rom);
  assert.equal(parsed.vectors.reset, 0xf000);
  assert.equal(parsed.vectors.irq, 0xf020);
  rom[0x0ffd] = 0x10;
  assert.throws(() => parseAtari2600Rom(rom), /invalid Atari 2600 reset vector/);
});
