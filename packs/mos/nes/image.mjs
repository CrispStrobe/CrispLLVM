// NES-01 iNES 2.0 / NROM cartridge validator and Ricoh 2A03 NMOS opcode checker.
// Enforces documented nondecimal NMOS 6502 instructions only: rejects W65C02
// opcodes (including STP, WAI, BRA, STZ, PHX/PLX, PHY/PLY), illegal 6502X
// opcodes, and SED (0xF8).

const INES_MAGIC = [0x4e, 0x45, 0x53, 0x1a]; // "NES\x1a"

// All 151 documented NMOS 6502 opcodes -> instruction length in bytes.
// 0xF8 (SED) is deliberately excluded from ALLOWED_2A03_OPCODE_LEN below.
const NMOS_1 = [
  0x00, 0x08, 0x0a, 0x18, 0x28, 0x2a, 0x38, 0x40, 0x48, 0x4a, 0x58, 0x60, 0x68, 0x6a,
  0x78, 0x88, 0x8a, 0x98, 0x9a, 0xa8, 0xaa, 0xb8, 0xba, 0xc8, 0xca, 0xd8, 0xe8, 0xea,
];
const NMOS_2 = [
  // Relative branches
  0x10, 0x30, 0x50, 0x70, 0x90, 0xb0, 0xd0, 0xf0,
  // Immediate
  0x09, 0x29, 0x49, 0x69, 0xa0, 0xa2, 0xa9, 0xc0, 0xc9, 0xe0, 0xe9,
  // Zero page
  0x05, 0x06, 0x24, 0x25, 0x26, 0x45, 0x46, 0x65, 0x66, 0x84, 0x85, 0x86,
  0xa4, 0xa5, 0xa6, 0xc4, 0xc5, 0xc6, 0xe4, 0xe5, 0xe6,
  // Zero page,X / Zero page,Y
  0x15, 0x16, 0x35, 0x36, 0x55, 0x56, 0x75, 0x76, 0x94, 0x95, 0x96,
  0xb4, 0xb5, 0xb6, 0xd5, 0xd6, 0xf5, 0xf6,
  // (Zero page,X)
  0x01, 0x21, 0x41, 0x61, 0x81, 0xa1, 0xc1, 0xe1,
  // (Zero page),Y
  0x11, 0x31, 0x51, 0x71, 0x91, 0xb1, 0xd1, 0xf1,
];
const NMOS_3 = [
  // JSR / JMP
  0x20, 0x4c, 0x6c,
  // Absolute
  0x0d, 0x0e, 0x2c, 0x2d, 0x2e, 0x4d, 0x4e, 0x6d, 0x6e, 0x8c, 0x8d, 0x8e,
  0xac, 0xad, 0xae, 0xcc, 0xcd, 0xce, 0xec, 0xed, 0xee,
  // Absolute,X
  0x1d, 0x1e, 0x3d, 0x3e, 0x5d, 0x5e, 0x7d, 0x7e, 0x9d, 0xbc, 0xbd, 0xdd, 0xde, 0xfd, 0xfe,
  // Absolute,Y
  0x19, 0x39, 0x59, 0x79, 0x99, 0xb9, 0xbe, 0xd9, 0xf9,
];

// Named W65C02-only opcodes for clearer refusal diagnostics.
const W65C02_NAMES = new Map([
  [0x04, 'TSB zp'], [0x0c, 'TSB abs'], [0x12, 'ORA (zp)'], [0x14, 'TRB zp'],
  [0x1a, 'INC A'], [0x1c, 'TRB abs'], [0x32, 'AND (zp)'], [0x34, 'BIT zp,X'],
  [0x3a, 'DEC A'], [0x3c, 'BIT abs,X'], [0x52, 'EOR (zp)'], [0x5a, 'PHY'],
  [0x64, 'STZ zp'], [0x72, 'ADC (zp)'], [0x74, 'STZ zp,X'], [0x7a, 'PLY'],
  [0x7c, 'JMP (abs,X)'], [0x80, 'BRA'], [0x89, 'BIT #imm'], [0x92, 'STA (zp)'],
  [0x9c, 'STZ abs'], [0x9e, 'STZ abs,X'], [0xb2, 'LDA (zp)'], [0xcb, 'WAI'],
  [0xd2, 'CMP (zp)'], [0xda, 'PHX'], [0xdb, 'STP'], [0xf2, 'SBC (zp)'], [0xfa, 'PLX'],
]);

export const ALLOWED_2A03_OPCODE_LEN = new Uint8Array(256);
for (const op of NMOS_1) ALLOWED_2A03_OPCODE_LEN[op] = 1;
for (const op of NMOS_2) ALLOWED_2A03_OPCODE_LEN[op] = 2;
for (const op of NMOS_3) ALLOWED_2A03_OPCODE_LEN[op] = 3;

export function validateRicoh2A03Code(bytes, baseAddr = 0x8000, sectionName = '.text', skipRanges = []) {
  if (!(bytes instanceof Uint8Array)) throw new Error('expected Uint8Array for code validation');
  const sortedSkips = skipRanges
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  let skipIdx = 0;
  let offset = 0;
  let instructions = 0;
  while (offset < bytes.length) {
    const addr = (baseAddr + offset) & 0xffff;
    while (skipIdx < sortedSkips.length && addr >= sortedSkips[skipIdx][1]) skipIdx++;
    if (skipIdx < sortedSkips.length && addr >= sortedSkips[skipIdx][0] && addr < sortedSkips[skipIdx][1]) {
      offset = Math.min(bytes.length, sortedSkips[skipIdx][1] - baseAddr);
      continue;
    }
    const op = bytes[offset];
    const addrHex = '$' + addr.toString(16).padStart(4, '0');
    const opHex = '0x' + op.toString(16).padStart(2, '0');
    if (op === 0xf8) {
      throw new Error(`forbidden Ricoh 2A03 decimal instruction SED (${opHex}) at ${addrHex} in ${sectionName}`);
    }
    const len = ALLOWED_2A03_OPCODE_LEN[op];
    if (len === 0) {
      const w65c02 = W65C02_NAMES.get(op);
      const kind = w65c02 ? `W65C02-only instruction ${w65c02}` : 'non-NMOS / illegal 6502 opcode';
      throw new Error(`forbidden ${kind} (${opHex}) at ${addrHex} in ${sectionName}`);
    }
    if (offset + len > bytes.length) {
      throw new Error(`truncated Ricoh 2A03 instruction (${opHex}, len ${len}) at ${addrHex} in ${sectionName}`);
    }
    offset += len;
    instructions++;
  }
  return { instructions, bytes: bytes.length };
}

export function validateChrRom(bytes, expectedKiB = 8) {
  if (!(bytes instanceof Uint8Array)) throw new Error('expected Uint8Array for CHR-ROM');
  if (expectedKiB !== 8) throw new Error(`unsupported NROM CHR-ROM size ${expectedKiB} KiB`);
  const expectedBytes = expectedKiB * 1024;
  if (bytes.length !== expectedBytes) {
    throw new Error(`invalid CHR-ROM asset length ${bytes.length}, expected ${expectedBytes} bytes`);
  }
  return { chrRomKiB: expectedKiB, bytes: bytes.length, tiles: bytes.length / 16 };
}

export function parseInes(rom, { expectedPrgRomKiB, expectedChrRomKiB = 8, expectedMirroring } = {}) {
  if (!(rom instanceof Uint8Array) || rom.length < 16) {
    throw new Error('malformed iNES image: missing 16-byte header');
  }
  for (let i = 0; i < 4; i++) {
    if (rom[i] !== INES_MAGIC[i]) {
      throw new Error('malformed iNES header: invalid NES magic');
    }
  }
  const flags6 = rom[6];
  const flags7 = rom[7];
  const flags8 = rom[8];
  const flags9 = rom[9];
  const flags10 = rom[10];
  const flags11 = rom[11];
  const flags12 = rom[12];
  const flags13 = rom[13];
  const flags14 = rom[14];
  const flags15 = rom[15];

  if ((flags7 & 0x0c) !== 0x08) {
    throw new Error('malformed iNES header: expected NES 2.0 format identifier');
  }
  const trainer = (flags6 & 0x04) !== 0;
  const battery = (flags6 & 0x02) !== 0;
  const fourScreen = (flags6 & 0x08) !== 0;
  if (trainer) throw new Error('unsupported iNES trainer');
  if (battery) throw new Error('unsupported NROM battery-backed RAM');
  if (fourScreen) throw new Error('unsupported NROM four-screen mirroring');

  const mapper = ((flags8 & 0x0f) << 8) | (flags7 & 0xf0) | (flags6 >> 4);
  const submapper = (flags8 >> 4) & 0x0f;
  if (mapper !== 0 || submapper !== 0) {
    throw new Error(`unsupported mapper ${mapper}.${submapper}: expected NROM (0.0)`);
  }
  const prgRomUnits = ((flags9 & 0x0f) << 8) | rom[4];
  const chrRomUnits = ((flags9 & 0xf0) << 4) | rom[5];
  const prgRomKiB = prgRomUnits * 16;
  const chrRomKiB = chrRomUnits * 8;
  if (prgRomKiB !== 16 && prgRomKiB !== 32) {
    throw new Error(`unsupported NROM PRG-ROM size ${prgRomKiB} KiB: expected 16 or 32 KiB`);
  }
  if (chrRomKiB !== 8) {
    throw new Error(`unsupported NROM CHR-ROM size ${chrRomKiB} KiB: expected 8 KiB`);
  }
  if (expectedPrgRomKiB !== undefined && prgRomKiB !== expectedPrgRomKiB) {
    throw new Error(`unexpected PRG-ROM size ${prgRomKiB} KiB, expected ${expectedPrgRomKiB} KiB`);
  }
  if (expectedChrRomKiB !== undefined && chrRomKiB !== expectedChrRomKiB) {
    throw new Error(`unexpected CHR-ROM size ${chrRomKiB} KiB, expected ${expectedChrRomKiB} KiB`);
  }
  if (flags10 !== 0) throw new Error('unsupported NROM PRG-RAM / PRG-NVRAM in header');
  if (flags11 !== 0) throw new Error('unsupported NROM CHR-RAM / CHR-NVRAM in header');
  const timing = flags12 & 0x03;
  if (timing !== 0) throw new Error(`unsupported NES timing mode ${timing}: expected NTSC (0)`);
  if ((flags7 & 0x03) !== 0 || flags13 !== 0 || (flags14 & 0x03) !== 0 || (flags15 & 0x3f) !== 0) {
    throw new Error('unsupported NES 2.0 console or expansion header fields');
  }

  const mirroring = (flags6 & 0x01) ? 'vertical' : 'horizontal';
  if (expectedMirroring !== undefined && mirroring !== expectedMirroring) {
    throw new Error(`unexpected mirroring ${mirroring}, expected ${expectedMirroring}`);
  }

  const prgBytes = prgRomKiB * 1024;
  const chrBytes = chrRomKiB * 1024;
  const expectedTotal = 16 + prgBytes + chrBytes;
  if (rom.length !== expectedTotal) {
    throw new Error(`iNES length mismatch: got ${rom.length} bytes, expected ${expectedTotal} bytes`);
  }

  const prgBase = prgRomKiB === 32 ? 0x8000 : 0xc000;
  const prg = rom.subarray(16, 16 + prgBytes);
  const chr = rom.subarray(16 + prgBytes, expectedTotal);
  validateChrRom(chr, chrRomKiB);

  const word = (off) => prg[off] | (prg[off + 1] << 8);
  const vectors = {
    nmi: word(prgBytes - 6),
    reset: word(prgBytes - 4),
    irq: word(prgBytes - 2),
  };
  for (const [name, addr] of Object.entries(vectors)) {
    if (addr < prgBase || addr >= 0xfffa) {
      throw new Error(`invalid NES ${name} vector $${addr.toString(16).padStart(4, '0')} outside PRG-ROM $${prgBase.toString(16)}-$fff9`);
    }
  }

  return {
    format: 'ines2',
    mapper,
    submapper,
    timing: 'ntsc',
    mirroring,
    prgRomKiB,
    chrRomKiB,
    prgBase,
    prgBytes,
    chrBytes,
    totalBytes: rom.length,
    vectors,
    prg,
    chr,
  };
}
