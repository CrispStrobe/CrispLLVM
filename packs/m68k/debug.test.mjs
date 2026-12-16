import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import {
  buildM68kDebugMap,
  m68kRelocationsInRange,
  m68kSectionAtAddress,
  m68kSymbolAtAddress,
  m68kSymbolByName,
  verifyM68kDebugMapBinding,
} from './debug.mjs';

test('AMIGA-06 M68k debug map classifies sections/symbols, answers RETRO-02 queries and rejects stale digests', () => {
  const image = new Uint8Array([0x70, 0x2a, 0x4e, 0x75, 0x11, 0x22, 0x33, 0x44]);
  const imageSha256 = createHash('sha256').update(image).digest('hex');
  const linked = {
    image,
    entry: 0x1000,
    layout: {
      loadAddress: 0x1000,
      textStart: 0x1000, textSize: 4,
      rodataStart: 0x1004, rodataSize: 0,
      dataStart: 0x1004, dataSize: 4,
      bssStart: 0x1008, bssSize: 16,
      totalRamBytes: 24,
    },
    symbols: [
      { name: '_start', address: 0x1000, size: 4, section: '.text' },
      { name: 'seeded_data', address: 0x1004, size: 4, section: '.data' },
      { name: 'zero_bss', address: 0x1008, size: 4, section: '.bss' },
    ],
    relocationsApplied: [{ unit: 'start.o', type: 1, address: 0x1000, target: 0x1004, addend: 0 }],
  };

  const map = buildM68kDebugMap(linked, { imageSha256 });
  assert.equal(map.schema, 'crispllvm-m68k-debug-map/1');
  assert.equal(map.capabilities.symbols, true);
  assert.equal(map.capabilities.sections, true);
  assert.equal(map.capabilities.relocations, true);
  assert.equal(map.capabilities.dwarfLine, false);
  assert.equal(map.capabilities.sourceLineStep, false);
  assert.equal(map.capabilities.variables, false);

  const byName = new Map(map.symbols.map((s) => [s.name, s]));
  assert.equal(byName.get('_start').space, 'text');
  assert.equal(byName.get('_start').imageOffset, 0);
  assert.equal(byName.get('seeded_data').space, 'data');
  assert.equal(byName.get('seeded_data').imageOffset, 4);
  assert.equal(byName.get('zero_bss').space, 'bss');
  assert.equal(byName.get('zero_bss').imageOffset, null);

  assert.ok(verifyM68kDebugMapBinding(map, { imageSha256 }));
  assert.equal(m68kSymbolByName(map, 'seeded_data', { imageSha256 }).address, 0x1004);
  const at = m68kSymbolAtAddress(map, 0x1002, { imageSha256 });
  assert.equal(at.symbol.name, '_start');
  assert.equal(at.offset, 2);
  assert.equal(m68kSectionAtAddress(map, 0x1005, { imageSha256 }).name, '.data');
  assert.equal(m68kRelocationsInRange(map, 0x1000, 0x1004, { imageSha256 }).length, 1);

  assert.throws(() => verifyM68kDebugMapBinding(map, { imageSha256: '0'.repeat(64) }), /stale M68k debug map/);
  assert.throws(() => m68kSymbolByName(map, '_start', { imageSha256: '0'.repeat(64) }), /stale M68k debug map/);
});
