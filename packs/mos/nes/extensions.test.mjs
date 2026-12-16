import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  NES_EXTENDED_PROFILES,
  bankedSymbolAtAddress,
  buildExtendedInesHeader,
  classifyBankedAddress,
  extractBankedNesDebugMap,
  getExtendedNesProfile,
  parseExtendedInes,
} from './extensions.mjs';
import { EM_MOS } from './debug.mjs';

function makeExtInes({
  mapper = 1,
  prgRomKiB = 64,
  chrRomKiB = 0,
  prgRamShift = 0, // 7 -> 8 KiB
  chrRamShift = 7, // 7 -> 8 KiB
  timing = 0, // 0=NTSC, 1=PAL
  nmi = 0xe100,
  reset = 0xe000,
  irq = 0xe200,
} = {}) {
  const prgBytes = prgRomKiB * 1024;
  const chrBytes = chrRomKiB * 1024;
  const rom = new Uint8Array(16 + prgBytes + chrBytes);
  rom.set([0x4e, 0x45, 0x53, 0x1a], 0);
  rom[4] = (prgRomKiB / 16) & 0xff;
  rom[5] = (chrRomKiB / 8) & 0xff;
  rom[6] = ((mapper & 0x0f) << 4) | 1;
  rom[7] = (mapper & 0xf0) | 0x08; // NES 2.0
  rom[8] = (mapper >> 8) & 0x0f;
  rom[10] = prgRamShift & 0x0f;
  rom[11] = chrRamShift & 0x0f;
  rom[12] = timing & 0x03;

  const setWord = (off, v) => {
    rom[16 + off] = v & 0xff;
    rom[16 + off + 1] = (v >> 8) & 0xff;
  };
  setWord(prgBytes - 6, nmi);
  setWord(prgBytes - 4, reset);
  setWord(prgBytes - 2, irq);
  return rom;
}

function makeBankedMosElf(syms) {
  const enc = new TextEncoder();
  const strPool = [0];
  const shstrPool = [0];
  const addStr = (pool, s) => {
    const o = pool.length;
    for (const b of enc.encode(s)) pool.push(b);
    pool.push(0);
    return o;
  };
  const all = [{ name: '', value: 0, size: 0, info: 0, shndx: 0 }, ...syms];
  const symBuf = new Uint8Array(all.length * 16);
  const sdv = new DataView(symBuf.buffer);
  for (let i = 0; i < all.length; i++) {
    const s = all[i];
    const o = i * 16;
    sdv.setUint32(o, s.name ? addStr(strPool, s.name) : 0, true);
    sdv.setUint32(o + 4, s.value >>> 0, true);
    sdv.setUint32(o + 8, s.size >>> 0, true);
    symBuf[o + 12] = s.info;
    sdv.setUint16(o + 14, s.shndx, true);
  }
  const strBuf = new Uint8Array(strPool);
  const secDefs = [
    { name: '', type: 0, flags: 0, addr: 0, data: new Uint8Array(0), link: 0, entsize: 0 },
    { name: '.text', type: 1, flags: 0x6, addr: 0x8000, data: new Uint8Array([0x60]), link: 0, entsize: 0 },
    { name: '.symtab', type: 2, flags: 0, addr: 0, data: symBuf, link: 3, entsize: 16 },
    { name: '.strtab', type: 3, flags: 0, addr: 0, data: strBuf, link: 0, entsize: 0 },
    { name: '.shstrtab', type: 3, flags: 0, addr: 0, data: new Uint8Array(0), link: 0, entsize: 0 },
  ];
  const nameOffs = secDefs.map((s) => (s.name ? addStr(shstrPool, s.name) : 0));
  secDefs[4].data = new Uint8Array(shstrPool);
  let off = 52;
  const offs = secDefs.map((s) => { const cur = off; off += s.data.length; return cur; });
  const shoff = off;
  const elf = new Uint8Array(shoff + secDefs.length * 40);
  const dv = new DataView(elf.buffer);
  elf.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1], 0);
  dv.setUint16(16, 2, true);
  dv.setUint16(18, EM_MOS, true);
  dv.setUint32(20, 1, true);
  dv.setUint32(32, shoff, true);
  dv.setUint16(40, 52, true);
  dv.setUint16(46, 40, true);
  dv.setUint16(48, secDefs.length, true);
  dv.setUint16(50, 4, true);
  for (let i = 0; i < secDefs.length; i++) {
    const s = secDefs[i];
    elf.set(s.data, offs[i]);
    const h = shoff + i * 40;
    dv.setUint32(h, nameOffs[i], true);
    dv.setUint32(h + 4, s.type, true);
    dv.setUint32(h + 8, s.flags, true);
    dv.setUint32(h + 12, s.addr >>> 0, true);
    dv.setUint32(h + 16, offs[i], true);
    dv.setUint32(h + 20, s.data.length, true);
    dv.setUint32(h + 24, s.link, true);
    dv.setUint32(h + 36, s.entsize, true);
  }
  return elf;
}

test('NES-07 extended profiles validate NROM CHR-RAM, MMC1, MMC3, expanded PRG-RAM, and PAL explicitly', () => {
  for (const spec of Object.values(NES_EXTENDED_PROFILES)) {
    assert.equal(spec.status, 'unqualified-p2-gate');
  }

  // NROM with 8 KiB CHR-RAM (0 KiB CHR-ROM)
  const nromChrRam = parseExtendedInes(
    makeExtInes({ mapper: 0, prgRomKiB: 32, chrRomKiB: 0, chrRamShift: 7, reset: 0x8000, nmi: 0x8010, irq: 0x8020 }),
    'nes-nrom-chrram',
  );
  assert.equal(nromChrRam.chrRamKiB, 8);
  assert.equal(nromChrRam.chrRomKiB, 0);

  // MMC1 128 KiB PRG + 8 KiB PRG-RAM + 8 KiB CHR-RAM (PAL)
  const mmc1Pal = parseExtendedInes(
    makeExtInes({ mapper: 1, prgRomKiB: 128, chrRomKiB: 0, prgRamShift: 7, chrRamShift: 7, timing: 1, reset: 0xc000, nmi: 0xc010, irq: 0xc020 }),
    'nes-mmc1',
    { expectedTiming: 'pal' },
  );
  assert.equal(mmc1Pal.timing, 'pal');
  assert.equal(mmc1Pal.prgRamKiB, 8);
  assert.equal(mmc1Pal.prgBankCount, 8);

  // MMC3 256 KiB PRG + 128 KiB CHR-ROM + 8 KiB PRG-RAM (NTSC)
  const mmc3 = parseExtendedInes(
    makeExtInes({ mapper: 4, prgRomKiB: 256, chrRomKiB: 128, prgRamShift: 7, chrRamShift: 0, reset: 0xe000, nmi: 0xe010, irq: 0xe020 }),
    'nes-mmc3',
  );
  assert.equal(mmc3.prgBankKiB, 8);
  assert.equal(mmc3.prgBankCount, 32);
});

test('NES-07 refuses FDS firmware/media, mapper mismatch, NTSC/PAL mismatch, mixed CHR-ROM/RAM, and unfixed vectors', () => {
  assert.throws(() => getExtendedNesProfile('nes-fds'), /FDS BIOS\/firmware/);
  assert.throws(() => getExtendedNesProfile('nes-unrom'), /unknown or unapproved/);

  assert.throws(
    () => parseExtendedInes(makeExtInes({ mapper: 4, prgRomKiB: 128, chrRomKiB: 0, chrRamShift: 7 }), 'nes-mmc1'),
    /mapper mismatch/,
  );
  assert.throws(
    () => parseExtendedInes(makeExtInes({ mapper: 1, prgRomKiB: 64, chrRomKiB: 0, chrRamShift: 7, timing: 1 }), 'nes-mmc1', { expectedTiming: 'ntsc' }),
    /timing mismatch/,
  );
  assert.throws(
    () => parseExtendedInes(makeExtInes({ mapper: 1, prgRomKiB: 64, chrRomKiB: 8, chrRamShift: 7 }), 'nes-mmc1'),
    /cannot mix CHR-ROM and CHR-RAM/,
  );
  assert.throws(
    () => parseExtendedInes(makeExtInes({ mapper: 4, prgRomKiB: 128, chrRomKiB: 0, chrRamShift: 7, reset: 0x8000 }), 'nes-mmc3'),
    /outside fixed bank/,
  );
});

test('NES-07 bank-qualified debug map distinguishes same CPU address across different PRG banks', () => {
  const mmc1 = parseExtendedInes(
    makeExtInes({ mapper: 1, prgRomKiB: 64, chrRomKiB: 0, prgRamShift: 7, chrRamShift: 7, reset: 0xc000, nmi: 0xc010, irq: 0xc020 }),
    'nes-mmc1',
  );
  // Bank 0 at $8000 vs Bank 1 at $8000 vs Fixed last bank (Bank 3) at $C000 vs PRG-RAM at $6000
  const elf = makeBankedMosElf([
    { name: 'bank0_fn', value: 0x00008000, size: 16, info: 0x12, shndx: 1 },
    { name: 'bank1_fn', value: 0x00018000, size: 16, info: 0x12, shndx: 1 },
    { name: 'fixed_main', value: 0x0000c000, size: 16, info: 0x12, shndx: 1 },
    { name: 'save_buf', value: 0x00006000, size: 32, info: 0x11, shndx: 1 },
  ]);
  const map = extractBankedNesDebugMap(elf, mmc1, { romSha256: 'a'.repeat(64), elfSha256: 'b'.repeat(64) });
  assert.equal(map.capabilities.bankQualified, true);

  const b0 = bankedSymbolAtAddress(map, 0, 0x8004);
  const b1 = bankedSymbolAtAddress(map, 1, 0x8004);
  const bf = bankedSymbolAtAddress(map, 3, 0xc002);
  assert.equal(b0.symbol.name, 'bank0_fn');
  assert.equal(b0.symbol.prgOffset, 0);
  assert.equal(b1.symbol.name, 'bank1_fn');
  assert.equal(b1.symbol.prgOffset, 16384);
  assert.equal(bf.symbol.name, 'fixed_main');
  assert.equal(bf.symbol.prgOffset, 3 * 16384);
  assert.equal(classifyBankedAddress(0x6000, mmc1).space, 'prg_ram');
});

test('NES-07 extended iNES 2.0 header builder round-trips MMC1/MMC3/PAL/CHR-RAM and rejects invalid configs', () => {
  const hdr = buildExtendedInesHeader('nes-mmc3', {
    prgRomKiB: 256,
    chrRomKiB: 128,
    prgRamKiB: 8,
    mirroring: 'horizontal',
    timing: 'pal',
  });
  const rom = new Uint8Array(16 + 256 * 1024 + 128 * 1024);
  rom.set(hdr, 0);
  const v = 16 + 256 * 1024 - 6;
  rom[v] = 0x00; rom[v + 1] = 0xe1; // NMI $E100
  rom[v + 2] = 0x00; rom[v + 3] = 0xe0; // RESET $E000
  rom[v + 4] = 0x00; rom[v + 5] = 0xe2; // IRQ $E200
  const parsed = parseExtendedInes(rom, 'nes-mmc3', { expectedTiming: 'pal' });
  assert.equal(parsed.mapper, 4);
  assert.equal(parsed.prgRomKiB, 256);
  assert.equal(parsed.chrRomKiB, 128);
  assert.equal(parsed.prgRamKiB, 8);
  assert.equal(parsed.timing, 'pal');

  assert.throws(() => buildExtendedInesHeader('nes-fds', { prgRomKiB: 32, chrRamKiB: 8 }), /FDS BIOS\/firmware/);
  assert.throws(() => buildExtendedInesHeader('nes-mmc1', { prgRomKiB: 64, chrRomKiB: 8, chrRamKiB: 8 }), /exactly one/);
  assert.throws(() => buildExtendedInesHeader('nes-nrom-chrram', { prgRomKiB: 32, chrRamKiB: 8, prgRamKiB: 8 }), /invalid PRG-RAM/);
});
