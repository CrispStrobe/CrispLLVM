import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EM_68K,
  R_68K_32,
  R_68K_PC16,
  R_68K_PC32,
  emitM68kElf,
  linkM68kObjects,
  parseM68kObject,
} from './linker.mjs';

// Construct a minimal big-endian ELF32 ET_REL EM_68K object file for unit testing.
function makeM68kObj({
  endian = 2, // 2 = ELFDATA2MSB
  machine = EM_68K,
  text = new Uint8Array(0),
  data = new Uint8Array(0),
  bssSize = 0,
  symbols = [], // { name, value, size, bind, type, shndx }
  textRelas = [], // { offset, sym, type, addend }
} = {}) {
  const enc = new TextEncoder();
  const strPool = [0];
  const shstrPool = [0];
  const addStr = (pool, s) => {
    const o = pool.length;
    for (const b of enc.encode(s)) pool.push(b);
    pool.push(0);
    return o;
  };

  const allSyms = [{ name: '', value: 0, size: 0, bind: 0, type: 0, shndx: 0 }, ...symbols];
  const symBuf = new Uint8Array(allSyms.length * 16);
  const symDv = new DataView(symBuf.buffer);
  for (let i = 0; i < allSyms.length; i++) {
    const s = allSyms[i];
    const nameOff = s.name ? addStr(strPool, s.name) : 0;
    const o = i * 16;
    symDv.setUint32(o, nameOff, false);
    symDv.setUint32(o + 4, s.value >>> 0, false);
    symDv.setUint32(o + 8, s.size >>> 0, false);
    symBuf[o + 12] = ((s.bind & 0xf) << 4) | (s.type & 0xf);
    symDv.setUint16(o + 14, s.shndx, false);
  }
  const strBuf = new Uint8Array(strPool);

  const relaBuf = new Uint8Array(textRelas.length * 12);
  const relaDv = new DataView(relaBuf.buffer);
  for (let i = 0; i < textRelas.length; i++) {
    const r = textRelas[i];
    const o = i * 12;
    relaDv.setUint32(o, r.offset >>> 0, false);
    relaDv.setUint32(o + 4, (((r.sym & 0xffffff) << 8) | (r.type & 0xff)) >>> 0, false);
    relaDv.setInt32(o + 8, r.addend | 0, false);
  }

  // Section indices: 0=NULL, 1=.text, 2=.data, 3=.bss, 4=.rela.text, 5=.symtab, 6=.strtab, 7=.shstrtab
  const secDefs = [
    { name: '', type: 0, flags: 0, data: new Uint8Array(0), size: 0, link: 0, info: 0, align: 0, entsize: 0 },
    { name: '.text', type: 1, flags: 0x6, data: text, size: text.length, link: 0, info: 0, align: 2, entsize: 0 },
    { name: '.data', type: 1, flags: 0x3, data: data, size: data.length, link: 0, info: 0, align: 2, entsize: 0 },
    { name: '.bss', type: 8, flags: 0x3, data: new Uint8Array(0), size: bssSize, link: 0, info: 0, align: 2, entsize: 0 },
    { name: '.rela.text', type: 4, flags: 0, data: relaBuf, size: relaBuf.length, link: 5, info: 1, align: 4, entsize: 12 },
    { name: '.symtab', type: 2, flags: 0, data: symBuf, size: symBuf.length, link: 6, info: 1, align: 4, entsize: 16 },
    { name: '.strtab', type: 3, flags: 0, data: strBuf, size: strBuf.length, link: 0, info: 0, align: 1, entsize: 0 },
    { name: '.shstrtab', type: 3, flags: 0, data: new Uint8Array(0), size: 0, link: 0, info: 0, align: 1, entsize: 0 },
  ];
  const nameOffsets = secDefs.map((s) => (s.name ? addStr(shstrPool, s.name) : 0));
  secDefs[7].data = new Uint8Array(shstrPool);
  secDefs[7].size = shstrPool.length;

  let offset = 52;
  const offsets = secDefs.map((s) => {
    const o = offset;
    if (s.type !== 8) offset += s.data.length;
    return o;
  });
  const shoff = offset;
  const elf = new Uint8Array(shoff + secDefs.length * 40);
  const dv = new DataView(elf.buffer);

  elf.set([0x7f, 0x45, 0x4c, 0x46, 1, endian, 1], 0);
  dv.setUint16(16, 1, false); // ET_REL
  dv.setUint16(18, machine, false);
  dv.setUint32(20, 1, false);
  dv.setUint32(32, shoff, false);
  dv.setUint16(40, 52, false);
  dv.setUint16(46, 40, false);
  dv.setUint16(48, secDefs.length, false);
  dv.setUint16(50, 7, false);

  for (let i = 0; i < secDefs.length; i++) {
    const s = secDefs[i];
    if (s.type !== 8) elf.set(s.data, offsets[i]);
    const h = shoff + i * 40;
    dv.setUint32(h, nameOffsets[i], false);
    dv.setUint32(h + 4, s.type, false);
    dv.setUint32(h + 8, s.flags, false);
    dv.setUint32(h + 12, 0, false);
    dv.setUint32(h + 16, offsets[i], false);
    dv.setUint32(h + 20, s.size, false);
    dv.setUint32(h + 24, s.link, false);
    dv.setUint32(h + 28, s.info, false);
    dv.setUint32(h + 32, s.align, false);
    dv.setUint32(h + 36, s.entsize, false);
  }
  return elf;
}

test('AMIGA-06 M68k linker relocates multi-unit objects cleanly at two load addresses', () => {
  // Unit 0: _start calls calc (R_68K_PC16) and loads address of global_val (R_68K_32)
  const unit0 = makeM68kObj({
    text: new Uint8Array([
      0x61, 0x00, 0x00, 0x00, // BSR.W calc (PC16 at offset 2)
      0x20, 0x7c, 0x00, 0x00, 0x00, 0x00, // MOVEA.L #global_val, A0 (R_68K_32 at offset 6)
      0x4e, 0x75, // RTS
    ]),
    symbols: [
      { name: '_start', value: 0, size: 12, bind: 1, type: 2, shndx: 1 },
      { name: 'calc', value: 0, size: 0, bind: 1, type: 0, shndx: 0 }, // UNDEF
      { name: 'global_val', value: 0, size: 0, bind: 1, type: 0, shndx: 0 }, // UNDEF
    ],
    textRelas: [
      { offset: 2, sym: 2, type: R_68K_PC16, addend: 0 },
      { offset: 6, sym: 3, type: R_68K_32, addend: 0 },
    ],
  });

  // Unit 1: defines calc in .text, global_val in .data, and 16-byte .bss
  const unit1 = makeM68kObj({
    text: new Uint8Array([0x70, 0x2a, 0x4e, 0x75]), // MOVEQ #42, D0; RTS
    data: new Uint8Array([0x00, 0x00, 0x00, 0x2a]),
    bssSize: 16,
    symbols: [
      { name: 'calc', value: 0, size: 4, bind: 1, type: 2, shndx: 1 },
      { name: 'global_val', value: 0, size: 4, bind: 1, type: 1, shndx: 2 },
    ],
  });

  for (const loadAddress of [0x00001000, 0x00020000]) {
    const out = linkM68kObjects(
      [{ name: 'start.o', bytes: unit0 }, { name: 'calc.o', bytes: unit1 }],
      { loadAddress },
    );
    assert.equal(out.entry, loadAddress);
    assert.equal(out.layout.textStart, loadAddress);
    assert.equal(out.layout.textSize, 16);
    assert.equal(out.layout.dataStart, loadAddress + 16);
    assert.equal(out.layout.dataSize, 4);
    assert.equal(out.layout.bssStart, loadAddress + 20);
    assert.equal(out.layout.bssSize, 16);
    assert.equal(out.relocationsApplied.length, 2);

    const dv = new DataView(out.image.buffer);
    // BSR.W displacement: target calc (loadAddress + 12) - P (loadAddress + 2) = +10
    assert.equal(dv.getInt16(2, false), 10);
    // MOVEA.L immediate: global_val = loadAddress + 16
    assert.equal(dv.getUint32(6, false), loadAddress + 16);

    // Verify retained big-endian ET_EXEC EM_68K ELF32 output
    const elf = emitM68kElf(out);
    const edv = new DataView(elf.buffer);
    assert.deepEqual([...elf.subarray(0, 6)], [0x7f, 0x45, 0x4c, 0x46, 1, 2]);
    assert.equal(edv.getUint16(16, false), 2); // ET_EXEC
    assert.equal(edv.getUint16(18, false), EM_68K);
    assert.equal(edv.getUint32(24, false), loadAddress); // e_entry
    assert.equal(edv.getUint32(52, false), 1); // PT_LOAD
    assert.equal(edv.getUint32(52 + 8, false), loadAddress); // p_vaddr
    assert.equal(edv.getUint32(52 + 16, false), out.image.length); // p_filesz
    assert.equal(edv.getUint32(52 + 20, false), out.layout.totalRamBytes); // p_memsz

    // Verify synthesized freestanding linker boundary symbols
    const byName = new Map(out.symbols.map((s) => [s.name, s.address]));
    assert.equal(byName.get('__bss_start'), loadAddress + 20);
    assert.equal(byName.get('__bss_end'), loadAddress + 36);
    assert.equal(byName.get('__stack_top'), (loadAddress + 512 * 1024) & ~3);
  }
});

test('AMIGA-06 M68k linker rejects little-endian ELF, unsupported PIC/GOT relocations, unresolved/duplicate symbols and odd load address', () => {
  assert.throws(() => parseM68kObject(makeM68kObj({ endian: 1 })), /big-endian ELFDATA2MSB/);
  assert.throws(() => parseM68kObject(makeM68kObj({ machine: 62 })), /expected EM_68K/);

  const good = makeM68kObj({
    text: new Uint8Array([0x4e, 0x75]),
    symbols: [{ name: '_start', value: 0, size: 2, bind: 1, type: 2, shndx: 1 }],
  });
  assert.throws(() => linkM68kObjects([good], { loadAddress: 0x1001 }), /even address/);
  assert.throws(() => linkM68kObjects([good, good]), /duplicate global M68k symbol _start/);

  const badReloc = makeM68kObj({
    text: new Uint8Array([0x00, 0x00, 0x00, 0x00]),
    symbols: [{ name: '_start', value: 0, size: 4, bind: 1, type: 2, shndx: 1 }],
    textRelas: [{ offset: 0, sym: 1, type: 7 /* R_68K_GOT32 */, addend: 0 }],
  });
  assert.throws(() => linkM68kObjects([badReloc]), /unsupported M68k relocation type 7/);

  const unresolved = makeM68kObj({
    text: new Uint8Array([0x00, 0x00, 0x00, 0x00]),
    symbols: [
      { name: '_start', value: 0, size: 4, bind: 1, type: 2, shndx: 1 },
      { name: 'missing_fn', value: 0, size: 0, bind: 1, type: 0, shndx: 0 },
    ],
    textRelas: [{ offset: 0, sym: 2, type: R_68K_PC32, addend: 0 }],
  });
  assert.throws(() => linkM68kObjects([unresolved]), /unresolved M68k symbol missing_fn/);

  const commonSym = makeM68kObj({
    text: new Uint8Array([0x4e, 0x75]),
    symbols: [
      { name: '_start', value: 0, size: 2, bind: 1, type: 2, shndx: 1 },
      { name: 'tentative', value: 4, size: 4, bind: 1, type: 1, shndx: 0xfff2 },
    ],
  });
  assert.throws(() => linkM68kObjects([commonSym]), /unsupported SHN_COMMON symbol tentative/);
});

test('AMIGA-06 M68k linker lazily resolves transitive builtins and excludes unused ones', () => {
  // _start calls __modsi3; __modsi3 calls __divsi3; __unused_helper is never referenced.
  const mainObj = makeM68kObj({
    text: new Uint8Array([0x4e, 0xb9, 0x00, 0x00, 0x00, 0x00, 0x4e, 0x75]),
    symbols: [
      { name: '_start', value: 0, size: 8, bind: 1, type: 2, shndx: 1 },
      { name: '__modsi3', value: 0, size: 0, bind: 1, type: 0, shndx: 0 },
    ],
    textRelas: [{ offset: 2, sym: 2, type: R_68K_32, addend: 0 }],
  });
  const modObj = makeM68kObj({
    text: new Uint8Array([0x4e, 0xb9, 0x00, 0x00, 0x00, 0x00, 0x4e, 0x75]),
    symbols: [
      { name: '__modsi3', value: 0, size: 8, bind: 1, type: 2, shndx: 1 },
      { name: '__divsi3', value: 0, size: 0, bind: 1, type: 0, shndx: 0 },
    ],
    textRelas: [{ offset: 2, sym: 2, type: R_68K_32, addend: 0 }],
  });
  const divObj = makeM68kObj({
    text: new Uint8Array([0x70, 0x01, 0x4e, 0x75]),
    symbols: [{ name: '__divsi3', value: 0, size: 4, bind: 1, type: 2, shndx: 1 }],
  });
  const unusedObj = makeM68kObj({
    text: new Uint8Array(64),
    symbols: [{ name: '__unused_helper', value: 0, size: 64, bind: 1, type: 2, shndx: 1 }],
  });

  const out = linkM68kObjects(
    [{ name: 'main.o', bytes: mainObj }],
    {
      loadAddress: 0x2000,
      libraryObjects: [
        { name: 'builtins/unused.o', bytes: unusedObj },
        { name: 'builtins/divsi3.o', bytes: divObj },
        { name: 'builtins/modsi3.o', bytes: modObj },
      ],
    },
  );
  const symNames = new Set(out.symbols.map((s) => s.name));
  assert.ok(symNames.has('__modsi3'));
  assert.ok(symNames.has('__divsi3'));
  assert.ok(!symNames.has('__unused_helper'), 'unused builtin must not be linked');
  assert.equal(out.layout.textSize, 8 + 8 + 4);
});
