import assert from 'node:assert/strict';
import test from 'node:test';
import { bootCpm } from './cpm.mjs';

// LD SP,$e400 followed by a hand-assembled test body.
const com = (...code) => Uint8Array.of(0x31, 0, 0xe4, ...code);

test('CP/M command processor loads a COM from disk, calls BDOS and accepts another command', () => {
  // LD C,2 / LD E,88 / CALL 5 / JP 0
  const runs = bootCpm(com(0x0e, 2, 0x1e, 88, 0xcd, 5, 0, 0xc3, 0, 0), ['6', '7']);
  assert.deepEqual(runs.map(r => [r.output, r.warmBoot]), [['X', true], ['X', true]]);
});

test('refuse empty or oversized COM files, HALT, loops and unsupported BDOS calls', () => {
  assert.throws(() => bootCpm(new Uint8Array(), ['6']), /size/);
  assert.throws(() => bootCpm(new Uint8Array(0xde01), ['6']), /size/);
  assert.throws(() => bootCpm(com(0x76), ['6']), /halted/);
  assert.throws(() => bootCpm(com(0x18, 0xfe), ['6']), /step budget/);
  assert.throws(() => bootCpm(com(0x0e, 9, 0xcd, 5, 0), ['6']), /BDOS function/);
});

test('catch stack leaks, guard damage and page-zero corruption at warm boot', () => {
  assert.throws(() => bootCpm(com(0xf5, 0xc3, 0, 0), ['6']), /not restored/);
  assert.throws(() => bootCpm(com(0xaf, 0x32, 0, 0xdf, 0xc3, 0, 0), ['6']), /guard changed/);
  assert.throws(() => bootCpm(com(0xaf, 0x32, 5, 0, 0xc3, 0, 0), ['6']), /vectors/);
});
