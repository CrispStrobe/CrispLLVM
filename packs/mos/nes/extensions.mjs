// NES-07 (P2): Demand-driven extended NES profile contracts (CHR-RAM, MMC1,
// MMC3, expanded cartridge PRG-RAM, PAL RP2C07 timing) and bank-qualified
// ELF/DWARF source maps. Kept strictly separate from the qualified nes-nrom
// profile; each extension requires its own fixture, bank-switch/IRQ trace, and
// independent bw-board execution gate before advertisement or publication.
import { parseDwarfLineTable, parseMosElf } from './debug.mjs';

const INES_MAGIC = [0x4e, 0x45, 0x53, 0x1a];

// Decode NES 2.0 shift-count RAM nibble: 0 -> 0 bytes, N > 0 -> 64 << N bytes.
function decodeShiftKiB(nibble) {
  if (nibble === 0) return 0;
  if (nibble > 14) throw new Error(`invalid NES 2.0 RAM shift count ${nibble}`);
  return (64 << nibble) / 1024;
}

// Encode KiB RAM size into NES 2.0 shift-count nibble (0 -> 0, 8 KiB -> 7, etc.).
function encodeShiftKiB(kib) {
  if (kib === 0) return 0;
  if (!Number.isInteger(kib) || kib < 0) throw new Error(`invalid NES 2.0 RAM size ${kib} KiB`);
  const bytes = kib * 1024;
  for (let n = 1; n <= 14; n++) {
    if ((64 << n) === bytes) return n;
  }
  throw new Error(`unsupported NES 2.0 RAM size ${kib} KiB`);
}

export function buildExtendedInesHeader(profileId, {
  prgRomKiB,
  chrRomKiB = 0,
  chrRamKiB = 0,
  prgRamKiB = 0,
  mirroring = 'vertical',
  timing = 'ntsc',
} = {}) {
  const spec = getExtendedNesProfile(profileId);
  if (!spec.prgRomKiB.includes(prgRomKiB)) {
    throw new Error(`invalid PRG-ROM size ${prgRomKiB} KiB for ${profileId}`);
  }
  if (!spec.chrRomKiB.includes(chrRomKiB)) {
    throw new Error(`invalid CHR-ROM size ${chrRomKiB} KiB for ${profileId}`);
  }
  if (!spec.chrRamKiB.includes(chrRamKiB)) {
    throw new Error(`invalid CHR-RAM size ${chrRamKiB} KiB for ${profileId}`);
  }
  if ((chrRomKiB > 0) === (chrRamKiB > 0)) {
    throw new Error(`invalid CHR geometry for ${profileId}: choose exactly one of CHR-ROM or CHR-RAM`);
  }
  if (!spec.prgRamKiB.includes(prgRamKiB)) {
    throw new Error(`invalid PRG-RAM size ${prgRamKiB} KiB for ${profileId}`);
  }
  if (mirroring !== 'vertical' && mirroring !== 'horizontal') {
    throw new Error(`invalid mirroring "${mirroring}"`);
  }
  if (!spec.timings.includes(timing)) {
    throw new Error(`unsupported timing "${timing}" for ${profileId}`);
  }
  const prgBanks = prgRomKiB / 16;
  const chrBanks = chrRomKiB / 8;
  const hdr = new Uint8Array(16);
  hdr.set(INES_MAGIC, 0);
  hdr[4] = prgBanks & 0xff;
  hdr[5] = chrBanks & 0xff;
  hdr[6] = ((spec.mapper & 0x0f) << 4) | (mirroring === 'vertical' ? 0x01 : 0x00);
  hdr[7] = (spec.mapper & 0xf0) | 0x08; // NES 2.0 identifier
  hdr[8] = (spec.mapper >> 8) & 0x0f;
  hdr[9] = (((chrBanks >> 8) & 0x0f) << 4) | ((prgBanks >> 8) & 0x0f);
  hdr[10] = encodeShiftKiB(prgRamKiB);
  hdr[11] = encodeShiftKiB(chrRamKiB);
  hdr[12] = timing === 'pal' ? 1 : 0;
  return hdr;
}

export const NES_EXTENDED_PROFILES = Object.freeze({
  'nes-nrom-chrram': Object.freeze({
    profileId: 'nes-nrom-chrram',
    status: 'unqualified-p2-gate',
    mapper: 0,
    prgRomKiB: [16, 32],
    chrRomKiB: [0],
    chrRamKiB: [8],
    prgRamKiB: [0],
    prgBankKiB: 16,
    fixedWindowBase: 0xc000,
    switchableWindowBase: 0x8000,
    timings: ['ntsc', 'pal'],
  }),
  'nes-mmc1': Object.freeze({
    profileId: 'nes-mmc1',
    status: 'unqualified-p2-gate',
    mapper: 1,
    prgRomKiB: [64, 128, 256],
    chrRomKiB: [0, 8, 16, 32, 64, 128],
    chrRamKiB: [0, 8],
    prgRamKiB: [0, 8],
    prgBankKiB: 16,
    fixedWindowBase: 0xc000,
    switchableWindowBase: 0x8000,
    timings: ['ntsc', 'pal'],
  }),
  'nes-mmc3': Object.freeze({
    profileId: 'nes-mmc3',
    status: 'unqualified-p2-gate',
    mapper: 4,
    prgRomKiB: [128, 256, 512],
    chrRomKiB: [0, 64, 128, 256],
    chrRamKiB: [0, 8],
    prgRamKiB: [0, 8],
    prgBankKiB: 8,
    fixedWindowBase: 0xe000,
    switchableWindowBase: 0x8000,
    scanlineIrq: true,
    timings: ['ntsc', 'pal'],
  }),
});

export function getExtendedNesProfile(profileId) {
  if (typeof profileId === 'string' && /fds|famicom-disk/i.test(profileId)) {
    throw new Error(`FDS profile "${profileId}" refused: FDS BIOS/firmware and disk media rights are separate from NES-07`);
  }
  const spec = NES_EXTENDED_PROFILES[profileId];
  if (!spec) {
    throw new Error(`unknown or unapproved NES-07 profile "${profileId}"`);
  }
  return spec;
}

export function parseExtendedInes(rom, profileId, { expectedTiming = 'ntsc' } = {}) {
  const spec = getExtendedNesProfile(profileId);
  if (!spec.timings.includes(expectedTiming)) {
    throw new Error(`unsupported timing "${expectedTiming}" for ${profileId}`);
  }
  if (!(rom instanceof Uint8Array) || rom.length < 16) {
    throw new Error('malformed iNES image: missing 16-byte header');
  }
  for (let i = 0; i < 4; i++) {
    if (rom[i] !== INES_MAGIC[i]) throw new Error('malformed iNES header: invalid NES magic');
  }
  const flags6 = rom[6];
  const flags7 = rom[7];
  const flags8 = rom[8];
  const flags9 = rom[9];
  const flags10 = rom[10];
  const flags11 = rom[11];
  const flags12 = rom[12];
  if ((flags7 & 0x0c) !== 0x08) {
    throw new Error('malformed iNES header: expected NES 2.0 format identifier');
  }
  if ((flags6 & 0x04) !== 0) throw new Error('unsupported iNES trainer');

  const mapper = ((flags8 & 0x0f) << 8) | (flags7 & 0xf0) | (flags6 >> 4);
  if (mapper !== spec.mapper) {
    throw new Error(`mapper mismatch for ${profileId}: got ${mapper}, expected ${spec.mapper}`);
  }
  const prgRomKiB = (((flags9 & 0x0f) << 8) | rom[4]) * 16;
  const chrRomKiB = (((flags9 & 0xf0) << 4) | rom[5]) * 8;
  const prgRamKiB = decodeShiftKiB(flags10 & 0x0f) + decodeShiftKiB((flags10 >> 4) & 0x0f);
  const chrRamKiB = decodeShiftKiB(flags11 & 0x0f) + decodeShiftKiB((flags11 >> 4) & 0x0f);

  if (!spec.prgRomKiB.includes(prgRomKiB)) {
    throw new Error(`unsupported PRG-ROM ${prgRomKiB} KiB for ${profileId}`);
  }
  if (!spec.chrRomKiB.includes(chrRomKiB)) {
    throw new Error(`unsupported CHR-ROM ${chrRomKiB} KiB for ${profileId}`);
  }
  if (!spec.chrRamKiB.includes(chrRamKiB)) {
    throw new Error(`unsupported CHR-RAM ${chrRamKiB} KiB for ${profileId}`);
  }
  if (chrRomKiB === 0 && chrRamKiB === 0) {
    throw new Error(`invalid CHR geometry for ${profileId}: must declare CHR-ROM or CHR-RAM`);
  }
  if (chrRomKiB > 0 && chrRamKiB > 0) {
    throw new Error(`invalid CHR geometry for ${profileId}: cannot mix CHR-ROM and CHR-RAM in one profile`);
  }
  if (!spec.prgRamKiB.includes(prgRamKiB)) {
    throw new Error(`unsupported PRG-RAM ${prgRamKiB} KiB for ${profileId}`);
  }

  const timingCode = flags12 & 0x03;
  const timing = timingCode === 0 ? 'ntsc' : timingCode === 1 ? 'pal' : `other-${timingCode}`;
  if (timing !== expectedTiming) {
    throw new Error(`timing mismatch for ${profileId}: got ${timing}, expected ${expectedTiming}`);
  }

  const prgBytes = prgRomKiB * 1024;
  const chrBytes = chrRomKiB * 1024;
  const expectedTotal = 16 + prgBytes + chrBytes;
  if (rom.length !== expectedTotal) {
    throw new Error(`iNES length mismatch for ${profileId}: got ${rom.length}, expected ${expectedTotal}`);
  }

  const prg = rom.subarray(16, 16 + prgBytes);
  const word = (off) => prg[off] | (prg[off + 1] << 8);
  const vectors = {
    nmi: word(prgBytes - 6),
    reset: word(prgBytes - 4),
    irq: word(prgBytes - 2),
  };
  const fixedMin = spec.prgRomKiB.includes(32) && prgRomKiB === 32 && spec.mapper === 0 ? 0x8000 : spec.fixedWindowBase;
  for (const [name, addr] of Object.entries(vectors)) {
    if (addr < fixedMin || addr >= 0xfffa) {
      throw new Error(`invalid ${profileId} ${name} vector $${addr.toString(16).padStart(4, '0')} outside fixed bank $${fixedMin.toString(16)}-$fff9`);
    }
  }

  return {
    profileId,
    status: spec.status,
    format: 'ines2',
    mapper,
    timing,
    mirroring: (flags6 & 0x01) ? 'vertical' : 'horizontal',
    prgRomKiB,
    chrRomKiB,
    prgRamKiB,
    chrRamKiB,
    prgBankKiB: spec.prgBankKiB,
    prgBankCount: prgRomKiB / spec.prgBankKiB,
    fixedWindowBase: fixedMin,
    switchableWindowBase: spec.switchableWindowBase,
    prgBytes,
    chrBytes,
    totalBytes: rom.length,
    vectors,
  };
}

// Compute exact bank-qualified PRG-ROM and iNES offsets for LLVM-MOS 32-bit
// banked ELF addresses (upper 16 bits = PRG bank, lower 16 bits = CPU address).
export function classifyBankedAddress(value, ines) {
  if (value >= 0x01000000 && value < 0x01000000 + ines.chrBytes) {
    const chrOffset = value - 0x01000000;
    return { space: 'chr_rom', bank: 0, cpuAddress: null, prgOffset: null, inesOffset: 16 + ines.prgBytes + chrOffset };
  }
  const cpuAddress = value & 0xffff;
  const bank = (value >>> 16) & 0xff;
  if (bank === 0 && cpuAddress < 0x0100) {
    return { space: 'zp', bank: 0, cpuAddress, prgOffset: null, inesOffset: null };
  }
  if (bank === 0 && cpuAddress >= 0x0200 && cpuAddress < 0x0800) {
    return { space: 'ram', bank: 0, cpuAddress, prgOffset: null, inesOffset: null };
  }
  if (bank === 0 && ines.prgRamKiB > 0 && cpuAddress >= 0x6000 && cpuAddress < 0x6000 + ines.prgRamKiB * 1024) {
    return { space: 'prg_ram', bank: 0, cpuAddress, prgOffset: null, inesOffset: null };
  }
  if (cpuAddress >= 0x8000 && cpuAddress <= 0xffff) {
    const bankBytes = ines.prgBankKiB * 1024;
    if (cpuAddress >= ines.fixedWindowBase && bank === 0) {
      // Fixed last PRG bank at top of CPU address space
      const fixedBank = ines.prgBankCount - 1;
      const prgOffset = fixedBank * bankBytes + (cpuAddress - ines.fixedWindowBase);
      return { space: 'prg_rom_fixed', bank: fixedBank, cpuAddress, prgOffset, inesOffset: 16 + prgOffset };
    }
    if (bank < ines.prgBankCount) {
      const winOffset = (cpuAddress - ines.switchableWindowBase) % bankBytes;
      const prgOffset = bank * bankBytes + winOffset;
      return { space: 'prg_rom_banked', bank, cpuAddress, prgOffset, inesOffset: 16 + prgOffset };
    }
  }
  return { space: 'other', bank, cpuAddress, prgOffset: null, inesOffset: null };
}

export function extractBankedNesDebugMap(elfBytes, ines, { romSha256, elfSha256 } = {}) {
  const parsed = parseMosElf(elfBytes);
  const symbols = parsed.symbols.map((sym) => ({
    name: sym.name,
    value: sym.value,
    size: sym.size,
    section: sym.section,
    ...classifyBankedAddress(sym.value, ines),
  }));

  const debugLineSec = parsed.sections.find((s) => s.name === '.debug_line');
  const debugStrSec = parsed.sections.find((s) => s.name === '.debug_str');
  const debugLineStrSec = parsed.sections.find((s) => s.name === '.debug_line_str');
  const rawLines = debugLineSec?.data
    ? parseDwarfLineTable(debugLineSec.data, ines.fixedWindowBase, ines.prgBytes, {
        debugStr: debugStrSec?.data ?? null,
        debugLineStr: debugLineStrSec?.data ?? null,
      })
    : [];
  const lines = rawLines.map((r) => ({
    ...r,
    ...classifyBankedAddress(r.address, ines),
  }));

  return {
    schema: 'crispllvm-nes-banked-debug-map/1',
    profileId: ines.profileId,
    status: ines.status,
    romSha256: romSha256 ?? null,
    elfSha256: elfSha256 ?? null,
    capabilities: {
      symbols: symbols.length > 0,
      bankQualified: true,
      dwarfLine: lines.length > 0,
      sourceLineStep: lines.length > 0,
      variables: false,
    },
    symbols,
    lines,
  };
}

export function bankedSymbolAtAddress(debugMap, bank, cpuAddress) {
  const addr = cpuAddress & 0xffff;
  let best = null;
  for (const s of debugMap.symbols) {
    if (s.bank !== bank || s.cpuAddress === null || s.cpuAddress > addr) continue;
    if (s.size > 0 && addr >= s.cpuAddress + s.size) continue;
    if (!best || s.cpuAddress > best.cpuAddress) best = s;
  }
  return best ? { symbol: best, offset: addr - best.cpuAddress } : null;
}
