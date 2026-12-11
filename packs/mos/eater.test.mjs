import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bootEater } from './eater.mjs';

function image(...bytes) {
  const rom = new Uint8Array(32768);
  rom.set(bytes);
  rom.set([0, 128, 0, 128, 0, 128], 0x7ffa);
  return rom;
}

test('W65C02 reset, stack, RAM poison, serial port and STP', () => {
  const r = bootEater(image(
    0xa2, 0xff, 0x9a,       // LDX #$ff / TXS
    0xa5, 0x05, 0x8d, 0, 0x50, // LDA $05 / STA $5000
    0xa2, 0, 0xa9, 42, 0xdb)); // LDX #0 / LDA #42 / STP
  assert.equal(r.serial, '\xa5');
  assert.equal(r.result, 42);
  assert.equal(r.hardwareStackFinal, 255);
});

test('bounds, bad vectors, out-of-ROM branch and runaway firmware', () => {
  assert.throws(() => bootEater(image().subarray(1)), /32 KiB/);
  for (const index of [0x7ffa, 0x7ffc, 0x7ffe]) {
    assert.throws(() => bootEater(image().fill(0xff, index, index + 2)), /vector/);
  }
  assert.throws(() => bootEater(image(0x4c, 0, 0x40)), /left code ROM/);
  assert.throws(() => bootEater(image(0x80, 0xfe), 50), /cycle limit/);
  assert.throws(() => bootEater(image(0x9c, 0, 0x3b, 0xdb)), /software stack guard/);
  assert.throws(() => bootEater(image(0x48, 0x80, 0xfd)), /hardware stack guard/);
});
