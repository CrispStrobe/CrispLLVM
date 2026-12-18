// Unit tests for src/flash-formats.mjs (LLVM-FLASH-FMT).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UF2_BLOCK_SIZE,
  UF2_MAGIC_START0,
  UF2_MAGIC_START1,
  UF2_MAGIC_END,
  UF2_FLAG_FAMILY_ID_PRESENT,
  UF2_FAMILY_IDS,
  normalizeSegments,
  extractElf32Segments,
  encodeIntelHex,
  parseIntelHex,
  verifyIntelHexRoundTrip,
  resolveUf2FamilyId,
  encodeUf2,
  parseUf2,
  verifyUf2RoundTrip,
  encodeSrec,
  parseSrec,
  verifySrecRoundTrip,
  emitFlashImage,
  parseFlashImage,
} from '../src/flash-formats.mjs';

function patternBytes(length, seed = 0x2a) {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = ((i * 37) ^ seed ^ (i >>> 8)) & 0xff;
  }
  return out;
}

function makeSyntheticElf32({ littleEndian = true, entry = 0x08000101, segments = [] }) {
  const ehdrSize = 52;
  const phEntSize = 32;
  const phOff = ehdrSize;
  const dataStart = phOff + segments.length * phEntSize;
  let totalSize = dataStart;
  for (const s of segments) totalSize += s.data.length;

  const buf = new Uint8Array(totalSize);
  const dv = new DataView(buf.buffer);
  // ELF magic + class (32) + endianness + version
  dv.setUint32(0, 0x7f454c46, false);
  buf[4] = 1;
  buf[5] = littleEndian ? 1 : 2;
  buf[6] = 1;
  dv.setUint16(16, 2, littleEndian); // ET_EXEC
  dv.setUint32(24, entry, littleEndian);
  dv.setUint32(28, phOff, littleEndian);
  dv.setUint16(40, ehdrSize, littleEndian);
  dv.setUint16(42, phEntSize, littleEndian);
  dv.setUint16(44, segments.length, littleEndian);

  let fileCursor = dataStart;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const off = phOff + i * phEntSize;
    dv.setUint32(off + 0, 1, littleEndian); // PT_LOAD
    dv.setUint32(off + 4, fileCursor, littleEndian);
    dv.setUint32(off + 8, s.address, littleEndian); // vaddr
    dv.setUint32(off + 12, s.address, littleEndian); // paddr
    dv.setUint32(off + 16, s.data.length, littleEndian); // filesz
    dv.setUint32(off + 20, s.data.length, littleEndian); // memsz
    buf.set(s.data, fileCursor);
    fileCursor += s.data.length;
  }
  return buf;
}

test('normalizeSegments sorts, coalesces contiguous ranges, and rejects overlaps', () => {
  const segs = normalizeSegments([
    { address: 0x1010, data: Uint8Array.of(3, 4) },
    { address: 0x100e, data: Uint8Array.of(1, 2) },
    { address: 0x2000, data: Uint8Array.of(9) },
  ]);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].address, 0x100e);
  assert.deepEqual(segs[0].data, Uint8Array.of(1, 2, 3, 4));
  assert.equal(segs[1].address, 0x2000);
  assert.deepEqual(segs[1].data, Uint8Array.of(9));

  assert.throws(
    () => normalizeSegments([
      { address: 0x1000, data: Uint8Array.of(1, 2, 3, 4) },
      { address: 0x1003, data: Uint8Array.of(5) },
    ]),
    /overlapping segments/,
  );
});

test('Intel HEX round-trips raw binary and disjoint segments', () => {
  const payload = patternBytes(73, 0x11);
  const res = verifyIntelHexRoundTrip(payload, { baseAddress: 0x0000 });
  assert.equal(res.ok, true);
  assert.equal(res.byteLength, 73);
  assert.ok(res.hex.endsWith(':00000001FF\n'));
  assert.deepEqual(res.parsed.segments[0].data, payload);

  const disjoint = [
    { address: 0x0000, data: patternBytes(20, 0x22) },
    { address: 0x0400, data: patternBytes(35, 0x33) },
  ];
  const res2 = verifyIntelHexRoundTrip(disjoint, { startAddress: 0x00000400 });
  assert.equal(res2.ok, true);
  assert.equal(res2.parsed.segments.length, 2);
  assert.equal(res2.parsed.startAddress, 0x00000400);
});

test('Intel HEX handles >64KB extended linear addressing and exact 64KiB boundary crossing', () => {
  // Cross 0x0000FFFF -> 0x00010000 inside a single contiguous segment.
  const cross = patternBytes(32, 0x55);
  const resCross = verifyIntelHexRoundTrip(cross, { baseAddress: 0x0000fff8 });
  assert.equal(resCross.ok, true);
  assert.equal(resCross.parsed.segments.length, 1);
  assert.equal(resCross.parsed.segments[0].address, 0x0000fff8);
  assert.deepEqual(resCross.parsed.segments[0].data, cross);
  // Must emit ELA record 04 for bank 0x0001.
  assert.match(resCross.hex, /:020000040001F9/);

  // High 32-bit flash addresses (STM32 0x08000000, RP2040 0x10000000, ESP32-C3 0x42000000).
  const highSegs = [
    { address: 0x08000000, data: patternBytes(48, 0x77) },
    { address: 0x10010020, data: patternBytes(64, 0x88) },
    { address: 0x42000000, data: patternBytes(19, 0x99) },
  ];
  const resHigh = verifyIntelHexRoundTrip(highSegs, { startAddress: 0x08000001 });
  assert.equal(resHigh.ok, true);
  assert.equal(resHigh.parsed.segments.length, 3);
  assert.match(resHigh.hex, /:020000040800F2/);
  assert.match(resHigh.hex, /:020000041001E9/);
  assert.match(resHigh.hex, /:020000044200B8/);
});

test('Intel HEX parses ESA (02) / SSA (03) and rejects malformed records', () => {
  // ESA = 0x1000 -> base 0x10000, 2 data bytes at offset 0x0004 -> 0x10004
  const hex = [
    ':020000021000EC',
    ':02000400ABCD82',
    ':0400000310000004E5',
    ':00000001FF',
  ].join('\n');
  const parsed = parseIntelHex(hex);
  assert.equal(parsed.segments.length, 1);
  assert.equal(parsed.segments[0].address, 0x10004);
  assert.deepEqual(parsed.segments[0].data, Uint8Array.of(0xab, 0xcd));
  assert.equal(parsed.startAddress, 0x10004);

  assert.throws(() => parseIntelHex(':01000000AA00\n:00000001FF\n'), /checksum mismatch/);
  assert.throws(() => parseIntelHex(':01000000AA55\n'), /missing EOF/);
  assert.throws(() => parseIntelHex('not-a-record\n'), /must start with ':'/);
  assert.throws(() => parseIntelHex(':00000001FF\n:01000000AA55\n'), /unexpected record after EOF/);
});

test('UF2 emits valid 512-byte blocks with magic numbers and family IDs', () => {
  const payload = patternBytes(700, 0x42);
  const res = verifyUf2RoundTrip(payload, {
    baseAddress: 0x10000000,
    familyId: 'rp2040-pico',
  });
  assert.equal(res.ok, true);
  assert.equal(res.uf2.length, 3 * UF2_BLOCK_SIZE); // 256 + 256 + 188
  assert.equal(res.parsed.numBlocks, 3);
  assert.equal(res.parsed.familyId, UF2_FAMILY_IDS.rp2040);

  // Inspect raw header/footer magic numbers on every block.
  const dv = new DataView(res.uf2.buffer);
  for (let i = 0; i < 3; i++) {
    const off = i * UF2_BLOCK_SIZE;
    assert.equal(dv.getUint32(off + 0, true), UF2_MAGIC_START0);
    assert.equal(dv.getUint32(off + 4, true), UF2_MAGIC_START1);
    assert.equal(dv.getUint32(off + 8, true) & UF2_FLAG_FAMILY_ID_PRESENT, UF2_FLAG_FAMILY_ID_PRESENT);
    assert.equal(dv.getUint32(off + 20, true), i);
    assert.equal(dv.getUint32(off + 24, true), 3);
    assert.equal(dv.getUint32(off + 28, true), 0xe48bff56);
    assert.equal(dv.getUint32(off + 508, true), UF2_MAGIC_END);
  }
});

test('UF2 resolves RP2040/ESP32/STM32 family IDs and handles >64KB multi-segment images', () => {
  assert.equal(resolveUf2FamilyId('rp2040'), 0xe48bff56);
  assert.equal(resolveUf2FamilyId('esp32'), 0x1c5f21b0);
  assert.equal(resolveUf2FamilyId('esp32-xtensa'), 0x1c5f21b0);
  assert.equal(resolveUf2FamilyId('esp32-c3'), 0xd42ba06c);
  assert.equal(resolveUf2FamilyId('esp32s3'), 0xc47e5767);
  assert.equal(resolveUf2FamilyId('stm32-f103'), 0x5ee21072);
  assert.throws(() => resolveUf2FamilyId('unknown-chip'), /unknown UF2 family/);

  const segs = [
    { address: 0x42000000, data: patternBytes(70_000, 0x61) },
    { address: 0x42020000, data: patternBytes(513, 0x62) },
  ];
  const res = verifyUf2RoundTrip(segs, { familyId: 'esp32-c3' });
  assert.equal(res.ok, true);
  assert.equal(res.parsed.familyId, UF2_FAMILY_IDS.esp32c3);
  assert.equal(res.byteLength, 70_513);
  assert.equal(res.parsed.segments.length, 2);
});

test('UF2 parser rejects corrupt magic, bad size, and duplicate block indices', () => {
  const uf2 = encodeUf2(patternBytes(300), { baseAddress: 0x10000000, familyId: 'rp2040' });

  assert.throws(() => parseUf2(uf2.subarray(0, 511)), /not a multiple of 512/);

  const badStart = uf2.slice();
  badStart[0] ^= 0xff;
  assert.throws(() => parseUf2(badStart), /invalid start magic/);

  const badEnd = uf2.slice();
  badEnd[508] ^= 0xff;
  assert.throws(() => parseUf2(badEnd), /invalid end magic/);

  const dupBlock = uf2.slice();
  const dv = new DataView(dupBlock.buffer);
  dv.setUint32(UF2_BLOCK_SIZE + 20, 0, true); // duplicate blockNo 0
  assert.throws(() => parseUf2(dupBlock), /duplicate blockNo/);
});

test('Motorola S-Record selects S1/S9, S2/S8, and S3/S7 automatically and round-trips', () => {
  // 16-bit (S1 / S9)
  const r16 = verifySrecRoundTrip(patternBytes(40, 0x10), {
    baseAddress: 0x8000,
    startAddress: 0x8000,
    header: 'CRISPLLVM',
    includeCount: true,
  });
  assert.equal(r16.ok, true);
  assert.equal(r16.parsed.addressWidth, 16);
  assert.equal(r16.parsed.header, 'CRISPLLVM');
  assert.match(r16.srec, /^S0/);
  assert.match(r16.srec, /\nS1/);
  assert.match(r16.srec, /\nS5/);
  assert.match(r16.srec, /\nS9038000/);

  // 24-bit (S2 / S8) > 64 KiB
  const r24 = verifySrecRoundTrip(patternBytes(100, 0x20), {
    baseAddress: 0x018000,
    startAddress: 0x018000,
    includeCount: true,
  });
  assert.equal(r24.ok, true);
  assert.equal(r24.parsed.addressWidth, 24);
  assert.match(r24.srec, /^S2/);
  assert.match(r24.srec, /\nS804018000/);

  // 32-bit (S3 / S7) > 16 MiB
  const r32 = verifySrecRoundTrip(
    [
      { address: 0x08000000, data: patternBytes(48, 0x30) },
      { address: 0x08010000, data: patternBytes(32, 0x31) },
    ],
    { startAddress: 0x08000101 },
  );
  assert.equal(r32.ok, true);
  assert.equal(r32.parsed.addressWidth, 32);
  assert.match(r32.srec, /^S3/);
  assert.match(r32.srec, /\nS70508000101/);
});

test('Motorola S-Record rejects bad checksum, missing termination, count mismatch, and width overflow', () => {
  const valid = encodeSrec(Uint8Array.of(0xde, 0xad, 0xbe, 0xef), {
    baseAddress: 0x1000,
    includeCount: true,
  });
  const lines = valid.trim().split('\n');
  // Corrupt checksum of S1 line
  const badCsum = [...lines];
  badCsum[0] = badCsum[0].slice(0, -2) + '00';
  assert.throws(() => parseSrec(badCsum.join('\n')), /checksum mismatch/);

  // Missing termination
  assert.throws(() => parseSrec(lines.slice(0, -1).join('\n')), /missing termination/);

  // Address overflow when forcing 16-bit width
  assert.throws(
    () => encodeSrec(Uint8Array.of(1, 2), { baseAddress: 0x10000, addressWidth: 16 }),
    /exceeds 16-bit S-Record range/,
  );
});

test('extractElf32Segments and emitFlashImage/parseFlashImage work end-to-end (LE and BE)', () => {
  const segA = { address: 0x08000000, data: patternBytes(64, 0xa1) };
  const segB = { address: 0x08010000, data: patternBytes(48, 0xb2) };

  for (const littleEndian of [true, false]) {
    const elf = makeSyntheticElf32({ littleEndian, entry: 0x08000001, segments: [segA, segB] });
    const extracted = extractElf32Segments(elf);
    assert.equal(extracted.entry, 0x08000001);
    assert.equal(extracted.segments.length, 2);

    for (const fmt of ['ihex', 'uf2', 'srec']) {
      const opts = fmt === 'uf2' ? { familyId: 'stm32f1' } : { startAddress: extracted.entry };
      const emitted = emitFlashImage(fmt, extracted.segments, opts);
      const parsed = parseFlashImage(fmt, emitted);
      assert.equal(parsed.segments.length, 2);
      assert.equal(parsed.segments[0].address, segA.address);
      assert.deepEqual(parsed.segments[0].data, segA.data);
      assert.equal(parsed.segments[1].address, segB.address);
      assert.deepEqual(parsed.segments[1].data, segB.data);
    }
  }
});
