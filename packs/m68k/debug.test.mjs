import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import {
  buildM68kDebugMap,
  m68kPcToSourceLine,
  m68kRelocationsInRange,
  m68kSectionAtAddress,
  m68kSourceLineToPc,
  m68kSymbolAtAddress,
  m68kSymbolByName,
  verifyM68kDebugMapBinding,
} from './debug.mjs';
import { EM_68K, R_68K_32, emitM68kElf, linkM68kObjects } from './linker.mjs';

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

test('AMIGA-06 M68k linker relocates big-endian DWARF v5 .debug_line across two load addresses', () => {
  const enc = new TextEncoder();
  const lineStr = enc.encode('/src\0main.c\0');
  const headerBody = [
    2, // minimum_instruction_length (2 bytes on MC68000)
    1, // maximum_operations_per_instruction
    1, // default_is_stmt
    0xfb, // line_base = -5
    14, // line_range = 14
    13, // opcode_base = 13
    0, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 1,
    1, 1, 0x1f, // 1 dir format: DW_LNCT_path, DW_FORM_line_strp
    1, 0, 0, 0, 0, // 1 dir: big-endian offset 0 -> "/src"
    2, 1, 0x1f, 2, 0x0f, // 2 file formats: path(line_strp), dir_idx(udata)
    1, 0, 0, 0, 5, 0, // 1 file: big-endian offset 5 -> "main.c", dir_idx 0
  ];
  // Program starts at offset 12 + headerBody.length; DW_LNE_set_address 4-byte slot is at +3.
  const addrRelocOffset = 12 + headerBody.length + 3;
  const program = [
    0, 5, 2, 0, 0, 0, 0, // DW_LNE_set_address (patched by .rela.debug_line R_68K_32)
    4, 0, // DW_LNS_set_file 0
    3, 41, // DW_LNS_advance_line +41 -> line 42
    1, // DW_LNS_copy
    0, 1, 1, // DW_LNE_end_sequence
  ];
  const unitLength = 2 + 2 + 4 + headerBody.length + program.length;
  const debugLine = new Uint8Array(4 + unitLength);
  const dlv = new DataView(debugLine.buffer);
  dlv.setUint32(0, unitLength, false);
  dlv.setUint16(4, 5, false); // DWARF v5
  debugLine[6] = 4; // address_size
  debugLine[7] = 0; // segment_selector_size
  dlv.setUint32(8, headerBody.length, false);
  debugLine.set(headerBody, 12);
  debugLine.set(program, 12 + headerBody.length);

  // Build big-endian ET_REL EM_68K object with .text, .debug_line, .debug_line_str, .rela.debug_line
  const strPool = [0];
  const shstrPool = [0];
  const addStr = (pool, s) => { const o = pool.length; for (const b of enc.encode(s)) pool.push(b); pool.push(0); return o; };
  const symBuf = new Uint8Array(2 * 16);
  const symDv = new DataView(symBuf.buffer);
  symDv.setUint32(16, addStr(strPool, '_start'), false);
  symDv.setUint32(20, 0, false);
  symDv.setUint32(24, 4, false);
  symBuf[28] = 0x12; // STB_GLOBAL | STT_FUNC
  symDv.setUint16(30, 1, false); // .text
  const strBuf = new Uint8Array(strPool);

  const relaBuf = new Uint8Array(12);
  const rdv = new DataView(relaBuf.buffer);
  rdv.setUint32(0, addrRelocOffset, false);
  rdv.setUint32(4, ((1 << 8) | R_68K_32) >>> 0, false); // sym 1 (_start), R_68K_32
  rdv.setInt32(8, 0, false);

  const secDefs = [
    { name: '', type: 0, flags: 0, data: new Uint8Array(0), link: 0, info: 0, align: 0, entsize: 0 },
    { name: '.text', type: 1, flags: 0x6, data: new Uint8Array([0x70, 0x2a, 0x4e, 0x75]), link: 0, info: 0, align: 2, entsize: 0 },
    { name: '.debug_line', type: 1, flags: 0, data: debugLine, link: 0, info: 0, align: 1, entsize: 0 },
    { name: '.debug_line_str', type: 1, flags: 0, data: lineStr, link: 0, info: 0, align: 1, entsize: 0 },
    { name: '.rela.debug_line', type: 4, flags: 0, data: relaBuf, link: 5, info: 2, align: 4, entsize: 12 },
    { name: '.symtab', type: 2, flags: 0, data: symBuf, link: 6, info: 1, align: 4, entsize: 16 },
    { name: '.strtab', type: 3, flags: 0, data: strBuf, link: 0, info: 0, align: 1, entsize: 0 },
    { name: '.shstrtab', type: 3, flags: 0, data: new Uint8Array(0), link: 0, info: 0, align: 1, entsize: 0 },
  ];
  const nameOffs = secDefs.map((s) => (s.name ? addStr(shstrPool, s.name) : 0));
  secDefs[7].data = new Uint8Array(shstrPool);
  let off = 52;
  const offs = secDefs.map((s) => { const c = off; off += s.data.length; return c; });
  const shoff = off;
  const elf = new Uint8Array(shoff + secDefs.length * 40);
  const dv = new DataView(elf.buffer);
  elf.set([0x7f, 0x45, 0x4c, 0x46, 1, 2, 1], 0);
  dv.setUint16(16, 1, false);
  dv.setUint16(18, EM_68K, false);
  dv.setUint32(20, 1, false);
  dv.setUint32(32, shoff, false);
  dv.setUint16(40, 52, false);
  dv.setUint16(46, 40, false);
  dv.setUint16(48, secDefs.length, false);
  dv.setUint16(50, 7, false);
  for (let i = 0; i < secDefs.length; i++) {
    const s = secDefs[i];
    elf.set(s.data, offs[i]);
    const h = shoff + i * 40;
    dv.setUint32(h, nameOffs[i], false);
    dv.setUint32(h + 4, s.type, false);
    dv.setUint32(h + 8, s.flags, false);
    dv.setUint32(h + 16, offs[i], false);
    dv.setUint32(h + 20, s.data.length, false);
    dv.setUint32(h + 24, s.link, false);
    dv.setUint32(h + 28, s.info, false);
    dv.setUint32(h + 32, s.align, false);
    dv.setUint32(h + 36, s.entsize, false);
  }

  for (const loadAddress of [0x00001000, 0x00020000]) {
    const linked = linkM68kObjects([{ name: 'main.o', bytes: elf }], { loadAddress });
    const imageSha256 = createHash('sha256').update(linked.image).digest('hex');
    const map = buildM68kDebugMap(linked, { imageSha256 });
    assert.equal(map.capabilities.dwarfLine, true);
    assert.equal(map.capabilities.sourceLineStep, true);
    const bp = m68kSourceLineToPc(map, 'main.c', 42, { imageSha256 });
    assert.equal(bp.address, loadAddress);
    assert.equal(bp.imageOffset, 0);
    assert.equal(bp.file, '/src/main.c');
    const loc = m68kPcToSourceLine(map, loadAddress + 2, { imageSha256 });
    assert.equal(loc.line, 42);
    assert.throws(() => m68kSourceLineToPc(map, 'main.c', 42, { imageSha256: '0'.repeat(64) }), /stale M68k debug map/);

    // Verify retained ET_EXEC ELF embeds the relocated .debug_line section (9 sections total)
    const outElf = emitM68kElf(linked);
    const outDv = new DataView(outElf.buffer);
    assert.equal(outDv.getUint16(48, false), 9); // includes .debug_line
  }
});
