import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBench } from './bench.mjs';

// JP 3, LD SP,$fffe followed by hand-written test instructions.
const image = (...code) => Uint8Array.of(0xc3, 3, 0, 0x31, 0xfe, 0xff, ...code);

test('buffer and latch share port 0, with a fresh poisoned RAM on every boot', () => {
  // IN A,(0) / LD E,A / OUT (0),A / LD ($8000),A / HALT
  const rom = image(0xdb, 0, 0x5f, 0xd3, 0, 0x32, 0, 0x80, 0x76);
  for (const switches of [42, 48]) {
    const r = bootBench(rom, { switches, watch: { output: 9 } });
    assert.equal(r.reads, 1);
    assert.equal(r.entries.output, 1);
    assert.equal(r.latch, switches);
    assert.equal(r.result, switches);
    assert.equal(r.ram[0], switches);
    assert.equal(r.ram[1], 0xa5);
  }
  assert.equal(bootBench(image(0x76)).ram[0], 0xa5);
});

test('reject invalid images, runaway code and invalid input controls', () => {
  assert.throws(() => bootBench(new Uint8Array(0x8001)), /size/);
  assert.throws(() => bootBench(Uint8Array.of(0xc3, 3, 0)), /jump/);
  assert.throws(() => bootBench(image(0x76), { cycleLimit: NaN }), /limit/);
  assert.throws(() => bootBench(image(0x76), { switches: -1 }), /switches/);
  assert.throws(() => bootBench(image(0xc3, 0, 0x80)), /left loaded ROM/);
  assert.throws(() => bootBench(image(0x18, 0xfe), { cycleLimit: 200 }), /limit/);
});

test('enforce stack balance, bounds and canary', () => {
  assert.throws(() => bootBench(image(0xf5, 0x76)), /not restored/);
  assert.throws(() => bootBench(image(0x31, 0, 0xfc, 0xf5, 0x76)), /outside/);
  assert.throws(() => bootBench(image(0x32, 0, 0xfb, 0x76)), /guard/);
});
