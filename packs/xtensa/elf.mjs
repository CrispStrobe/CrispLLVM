// Independent checks for the ESP32 reference fixture linked with --emit-relocs.
// Check the bytes loaded into the chip, including the encoded instruction fields.
import assert from 'node:assert/strict';

const IRAM = 0x40080000, DRAM = 0x3ffb0000, STACK = 0x3ffe0000;
const BOOT_WORDS = ['__bss_start', '__bss_end', '__stack_top'];

export function inspectElf(elf) {
  assert(Buffer.isBuffer(elf) && elf.length >= 52 && elf.subarray(0, 7).toString('hex') === '7f454c46010101',
    'expected a little-endian ELF32 image');
  const u16 = i => elf.readUInt16LE(i), u32 = i => elf.readUInt32LE(i);
  assert(u16(16) === 2 && u16(18) === 94 && u32(20) === 1, 'expected an Xtensa executable');
  assert(u16(40) === 52 && u16(42) === 32 && u16(46) === 40, 'bad ELF header sizes');
  function bytes(off, size) {
    assert(off + size <= elf.length, 'truncated ELF range');
    return elf.subarray(off, off + size);
  }
  const loads = new Map();
  for (let i = 0, p = u32(28); i < u16(44); i++, p += 32) {
    if (u32(p) !== 1) continue;
    const base = u32(p + 8), fileSize = u32(p + 16), size = u32(p + 20);
    assert((base === IRAM || base === DRAM) && u32(p + 12) === base && !loads.has(base), 'bad PT_LOAD address');
    assert(u32(p + 24) === (base === IRAM ? 5 : 6), 'bad PT_LOAD permissions');
    assert(fileSize > 0 && fileSize <= size && size <= (base === IRAM ? 128 : 188) * 1024, 'bad PT_LOAD size');
    loads.set(base, { size, data: bytes(u32(p + 4), fileSize) });
  }
  assert.equal(loads.size, 2, 'missing PT_LOAD');
  const { data: iram } = loads.get(IRAM), { data: dram } = loads.get(DRAM);
  assert(iram.length === loads.get(IRAM).size && (dram.length === 4 || dram.length === 36), 'bad fixture segments');
  assert.equal(loads.get(DRAM).size, dram.length + 36, 'expected result and products in BSS');
  assert([7, 8].includes(dram.readInt32LE(0)), 'unexpected scale');

  const sections = Array.from({ length: u16(48) }, (_, index) => {
    const p = u32(32) + index * 40;
    return { index, type: u32(p + 4), base: u32(p + 12), offset: u32(p + 16), size: u32(p + 20),
      link: u32(p + 24), info: u32(p + 28), stride: u32(p + 36) };
  });
  function table(type, stride) {
    const matches = sections.filter(s => s.type === type);
    assert.equal(matches.length, 1, 'expected one symbol table and one RELA section');
    const s = matches[0];
    assert(s.stride === stride && s.size % stride === 0, 'bad table stride');
    bytes(s.offset, s.size);
    return s;
  }
  const sym = table(2, 16), rela = table(4, 12);
  const str = sections[sym.link], code = sections[rela.info];
  assert(str?.type === 3 && rela.link === sym.index && code?.type === 1 && code.base === IRAM &&
    code.offset === iram.byteOffset - elf.byteOffset && code.size === iram.length, 'bad ELF section links');
  const strings = bytes(str.offset, str.size);
  const entries = [], globals = new Map();
  for (let p = sym.offset; p < sym.offset + sym.size; p += 16) {
    const start = u32(p), end = strings.indexOf(0, start);
    assert(end >= start, 'bad symbol name');
    const name = strings.toString('utf8', start, end), value = u32(p + 4), section = u16(p + 14);
    entries.push({ name, value, section, type: elf[p + 12] & 15 });
    if (elf[p + 12] >> 4 !== 1) continue;
    assert(name && section && !globals.has(name), 'undefined or duplicate global');
    globals.set(name, value);
  }
  const symbols = Object.fromEntries(globals);
  const { _start, main, calc, bw_halt, __bss_start, __bss_end, __stack_top, result, products, scale } = symbols;
  assert(_start === IRAM + 12 && _start === u32(24), 'bad entry point');
  assert(bw_halt > _start && bw_halt + 3 < main && main < calc && calc < IRAM + iram.length &&
    main % 4 === 0 && calc % 4 === 0, 'bad code symbols');
  assert(scale === DRAM && __bss_start === DRAM + dram.length && result === __bss_start &&
    products === result + 4 && __bss_end === products + 32 && __stack_top === STACK, 'bad data symbols');

  const relocations = { R_XTENSA_32: 0, R_XTENSA_SLOT0_OP: 0, call8: 0, j: 0, l32r: 0 };
  const sites = new Set(), referenced = new Set(), loaded = new Set();
  const pool = (bw_halt + 6) & ~3; // first aligned word after the three-byte jump
  // L32R uses a negative word offset relative to the PC rounded up to a word.
  const literal = (pc, op) => ((pc + 3) & ~3) + ((op >>> 8) - 0x10000) * 4;
  // Local startup loads are already resolved by the assembler, with no RELA.
  for (const [i, offset] of [8, 0, 4].entries()) {
    const pc = _start + 3 * i, op = iram.readUIntLE(pc - IRAM, 3);
    assert((op & 255) === 0x11 + 16 * i && literal(pc, op) === IRAM + offset, 'bad startup l32r');
  }
  for (let p = rela.offset; p < rela.offset + rela.size; p += 12) {
    const pc = u32(p), info = u32(p + 4), type = info & 255, ref = entries[info >>> 8];
    const addend = elf.readInt32LE(p + 8), at = pc - IRAM;
    assert(ref?.section && !sites.has(pc) && at >= 0 && at + 3 <= iram.length, 'bad relocation site or symbol');
    sites.add(pc);
    const target = ref.value + addend;
    if (type === 1) {
      assert(at % 4 === 0 && (pc < _start || (pc >= pool && pc < main)), 'bad literal address');
      if (pc < _start) assert.equal(ref.name, BOOT_WORDS[at / 4], 'wrong startup word');
      else if (ref.type === 3) {
        assert(sections[ref.section]?.base === DRAM && ref.value === DRAM && addend === 4 &&
          dram.length === 36, 'bad inputs address');
      } else assert(['result', 'products', 'scale', 'calc'].includes(ref.name), 'unexpected literal symbol');
      assert(ref.type === 3 || addend === 0, 'bad literal addend');
      assert.equal(iram.readUInt32LE(at), target, 'R_XTENSA_32 mismatch');
      referenced.add(ref.name);
      relocations.R_XTENSA_32++;
      continue;
    }
    assert.equal(type, 20, 'unexpected Xtensa relocation');
    relocations.R_XTENSA_SLOT0_OP++;
    const op = iram.readUIntLE(at, 3);
    const displacement = (op << 8) >> 14; // signed 18-bit field at bit 6
    if (ref.name === 'main') {
      assert(pc === bw_halt - 3 && !addend && (op & 63) === 0x25 &&
        (pc & ~3) + 4 + displacement * 4 === main, 'bad call8 main');
      relocations.call8++;
    } else if (ref.name === 'bw_halt') {
      assert(pc === bw_halt && !addend && (op & 63) === 6 && pc + 4 + displacement === bw_halt, 'bad j bw_halt');
      relocations.j++;
    } else {
      assert(ref.type === 3 && ref.section === code.index && ref.value === IRAM && pc >= main &&
        target >= pool && target < main && (op & 15) === 1 && literal(pc, op) === target, 'bad l32r relocation');
      loaded.add(target);
      relocations.l32r++;
    }
  }
  assert(relocations.call8 === 1 && relocations.j === 1, 'missing startup control transfer');
  for (const name of [...BOOT_WORDS, 'result', 'products', 'calc', 'scale'])
    assert(referenced.has(name), 'missing relocation for ' + name);
  for (let pc = pool; pc < main; pc += 4) {
    assert(loaded.has(pc), 'unreferenced literal');
    // Non-address constants (UART0, signed division by 10, unrolled loop inputs)
    // have no R_XTENSA_32. Every other pool word must have a relocation.
    const word = iram.readUInt32LE(pc - IRAM);
    assert(sites.has(pc) || [0x3ff40000, 0x66666667, 0xffff8000, 0x7fff].includes(word), 'missing address relocation');
  }
  return { symbols, iram, dram, relocations };
}
