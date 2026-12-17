import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  Z80_RETRO_PROFILES,
  buildAmsdosBinary,
  buildSmsRom,
  buildZxTap,
  getZ80RetroProfile,
  parseAmsdosHeader,
  parseSmsHeader,
  parseZxTap,
  z80RetroFlags,
} from './extensions.mjs';

const HERE = new URL('./', import.meta.url);

test('Z80 retro profile registry covers CPC 6128, ZX Spectrum, MSX1, SG-1000, and SMS', () => {
  assert.deepEqual(
    Object.keys(Z80_RETRO_PROFILES).sort(),
    ['cpc6128', 'cpc6128-rom', 'msx1-rom', 'sg1000-rom', 'sms-rom', 'zx128-tap', 'zx48-rom', 'zx48-tap'],
  );
  for (const [id, spec] of Object.entries(Z80_RETRO_PROFILES)) {
    assert.equal(spec.profileId, id);
    assert.equal(spec.triple, 'z80-unknown-elf');
    const ld = readFileSync(new URL(spec.linkerScript, HERE), 'utf8');
    const crt0 = readFileSync(new URL(spec.startup, HERE), 'utf8');
    assert.ok(ld.includes('MEMORY'), `${id} linker script missing MEMORY`);
    assert.ok(crt0.includes('.globl'), `${id} startup missing .globl`);
  }
});

test('Z80 retro profile lookup refuses Game Boy SM83 and already-shipped profiles', () => {
  assert.throws(() => getZ80RetroProfile('sm83'), /SM83/);
  assert.throws(() => getZ80RetroProfile('gameboy'), /SM83/);
  assert.throws(() => getZ80RetroProfile('bench'), /already shipped/);
  assert.throws(() => getZ80RetroProfile('cpm'), /already shipped/);
  assert.throws(() => getZ80RetroProfile('unknown-z80'), /unknown Z80 retro profile/);
});

test('z80RetroFlags builds compiler and linker flags reusing z80-v0.1.1', () => {
  const cpc = z80RetroFlags('cpc6128', { opt: '-Os' });
  assert.ok(cpc.compile('main.c').includes('-triple'));
  assert.ok(cpc.compile('main.c').includes('z80-unknown-elf'));
  assert.ok(cpc.linkObjects(['main.o']).includes('helpers.a'));
});

test('AMSDOS 128-byte header builder computes valid checksum and round-trips', () => {
  const payload = new Uint8Array([0x3e, 0x41, 0xcd, 0x5a, 0xbb, 0xc9]); // LD A,'A'; CALL &BB5A; RET
  const bin = buildAmsdosBinary(payload, { filename: 'HELLO.BIN', loadAddress: 0x4000, execAddress: 0x4000 });
  assert.equal(bin.length, 128 + payload.length);
  const parsed = parseAmsdosHeader(bin);
  assert.equal(parsed.filename, 'HELLO.BIN');
  assert.equal(parsed.fileType, 2);
  assert.equal(parsed.loadAddress, 0x4000);
  assert.equal(parsed.execAddress, 0x4000);
  assert.equal(parsed.length, payload.length);
  assert.deepEqual(bin.subarray(128), payload);

  // Tampering with header invalidates checksum.
  const bad = bin.slice();
  bad[21] ^= 0x01;
  assert.throws(() => parseAmsdosHeader(bad), /checksum mismatch/);
});

test('ZX Spectrum .tap builder emits valid CODE header + data blocks with XOR checksums', () => {
  const payload = new Uint8Array([0x3e, 0x42, 0xd7, 0xc9]); // LD A,'B'; RST 16; RET
  const tap = buildZxTap(payload, { name: 'DEMO', loadAddress: 0x8000 });
  const parsed = parseZxTap(tap);
  assert.equal(parsed.type, 3);
  assert.equal(parsed.name, 'DEMO');
  assert.equal(parsed.loadAddress, 0x8000);
  assert.equal(parsed.length, payload.length);
  assert.deepEqual(parsed.payload, payload);

  const bad = tap.slice();
  bad[bad.length - 1] ^= 0xff;
  assert.throws(() => parseZxTap(bad), /data checksum mismatch/);
});

test('Sega Master System ROM builder pads to 32 KiB with valid TMR SEGA header and checksum', () => {
  const payload = new Uint8Array([0xf3, 0xed, 0x56, 0x76]); // DI; IM 1; HALT
  const rom = buildSmsRom(payload);
  assert.equal(rom.length, 0x8000);
  const hdr = parseSmsHeader(rom);
  assert.equal(hdr.magic, 'TMR SEGA');
  assert.equal(hdr.sizeCode, 0x0c);
  const bad = rom.slice();
  bad[0] ^= 0x01;
  assert.throws(() => parseSmsHeader(bad), /checksum mismatch/);
});
