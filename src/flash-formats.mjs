// CrispLLVM flash image emitters and parsers (Apache-2.0).
// Zero-dependency, browser- and Node-safe helpers for:
//   - Intel HEX (I32HEX with Extended Linear Address 04 + Start Linear Address 05 + EOF 01)
//   - UF2 (512-byte blocks with standard magic numbers and MCU family IDs)
//   - Motorola S-Record (S0 header, S1/S2/S3 data, S5/S6 count, S7/S8/S9 termination)
//
// All encoders accept either a raw Uint8Array/ArrayBufferView (with optional
// baseAddress) or a list of { address, data } segments.

const HEX_CHARS = '0123456789ABCDEF';
const textDecoder = new TextDecoder();
const textEncoder = new TextEncoder();

export const UF2_BLOCK_SIZE = 512;
export const UF2_MAGIC_START0 = 0x0a324655; // "UF2\n"
export const UF2_MAGIC_START1 = 0x9e5d5157;
export const UF2_MAGIC_END = 0x0ab16f30;
export const UF2_MAX_PAYLOAD_SIZE = 476;
export const UF2_DEFAULT_PAYLOAD_SIZE = 256;

export const UF2_FLAG_NOT_MAIN_FLASH = 0x00000001;
export const UF2_FLAG_FILE_CONTAINER = 0x00001000;
export const UF2_FLAG_FAMILY_ID_PRESENT = 0x00002000;
export const UF2_FLAG_MD5_PRESENT = 0x00004000;
export const UF2_FLAG_EXTENSION_TAGS_PRESENT = 0x00008000;

// Official UF2 family IDs for CrispLLVM / CrispWright MCU targets.
export const UF2_FAMILY_IDS = Object.freeze({
  rp2040: 0xe48bff56,
  'rp2350-arm-s': 0xe48bff59,
  'rp2350-riscv': 0xe48bff5a,
  esp32: 0x1c5f21b0,
  esp32s2: 0xbfdd4eee,
  esp32s3: 0xc47e5767,
  esp32c3: 0xd42ba06c,
  stm32f1: 0x5ee21072,
  stm32f4: 0x57755a57,
  samd51: 0x55114460,
  nrf52833: 0x621e937a,
  nrf52840: 0xada52840,
  atmega32: 0x16573617,
});

const UF2_FAMILY_ALIASES = Object.freeze({
  'rp2040-pico': 'rp2040',
  'rp2040-console': 'rp2040',
  pico: 'rp2040',
  'esp32-xtensa': 'esp32',
  'esp32-c3': 'esp32c3',
  'esp32c3-console': 'esp32c3',
  'esp32-s2': 'esp32s2',
  'esp32-s3': 'esp32s3',
  'stm32-f103': 'stm32f1',
  'stm32f103': 'stm32f1',
  'stm32f103-console': 'stm32f1',
  'stm32f413': 'stm32f4',
  'stm32f413-console': 'stm32f4',
  'samd51-console': 'samd51',
  'nrf52833-console': 'nrf52833',
});

// --- shared helpers ---------------------------------------------------------

function toUint8Array(data, label = 'data') {
  if (data instanceof Uint8Array) return data;
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (Array.isArray(data)) {
    const out = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) {
      const b = data[i];
      if (!Number.isInteger(b) || b < 0 || b > 0xff) {
        throw new RangeError(`${label}[${i}] must be a byte (0..255)`);
      }
      out[i] = b;
    }
    return out;
  }
  throw new TypeError(`${label} must be a Uint8Array, ArrayBufferView, ArrayBuffer, or byte array`);
}

function assertUint32(value, label) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new RangeError(`${label} must be an unsigned 32-bit integer, got ${value}`);
  }
  return value >>> 0;
}

function hexByte(b) {
  return HEX_CHARS[(b >>> 4) & 0x0f] + HEX_CHARS[b & 0x0f];
}

function hexUint16(v) {
  return hexByte((v >>> 8) & 0xff) + hexByte(v & 0xff);
}

function hexUint24(v) {
  return hexByte((v >>> 16) & 0xff) + hexByte((v >>> 8) & 0xff) + hexByte(v & 0xff);
}

function hexUint32(v) {
  return hexByte((v >>> 24) & 0xff) + hexByte((v >>> 16) & 0xff) + hexByte((v >>> 8) & 0xff) + hexByte(v & 0xff);
}

function parseHexBytes(hex, label) {
  if (hex.length % 2 !== 0) {
    throw new Error(`${label}: odd number of hex digits`);
  }
  if (!/^[0-9a-fA-F]*$/.test(hex)) {
    throw new Error(`${label}: invalid hexadecimal characters`);
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function segmentsEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].address !== b[i].address) return false;
    if (!bytesEqual(a[i].data, b[i].data)) return false;
  }
  return true;
}

function totalByteLength(segments) {
  let total = 0;
  for (const seg of segments) total += seg.data.length;
  return total;
}

// Normalize raw bytes or a segment array into sorted, non-overlapping segments
// with optional coalescing of contiguous address ranges.
export function normalizeSegments(input, { baseAddress = 0, mergeContiguous = true } = {}) {
  const base = assertUint32(baseAddress, 'baseAddress');
  let raw;
  if (input instanceof Uint8Array || ArrayBuffer.isView(input) || input instanceof ArrayBuffer) {
    const bytes = toUint8Array(input, 'input');
    raw = bytes.length > 0 ? [{ address: base, data: bytes }] : [];
  } else if (Array.isArray(input)) {
    raw = [];
    for (let i = 0; i < input.length; i++) {
      const entry = input[i];
      if (!entry || typeof entry !== 'object') {
        throw new TypeError(`segments[${i}] must be an object with address and data`);
      }
      const addrVal = entry.address !== undefined ? entry.address : entry.addr;
      const address = assertUint32(addrVal, `segments[${i}].address`);
      const data = toUint8Array(entry.data, `segments[${i}].data`);
      if (address + data.length > 0x100000000) {
        throw new RangeError(`segments[${i}] exceeds 32-bit address space`);
      }
      if (data.length > 0) raw.push({ address, data });
    }
  } else {
    throw new TypeError('input must be a Uint8Array, ArrayBuffer, or segment array');
  }

  raw.sort((a, b) => a.address - b.address);

  const out = [];
  for (const seg of raw) {
    const prev = out[out.length - 1];
    if (prev) {
      const prevEnd = prev.address + prev.data.length;
      if (seg.address < prevEnd) {
        throw new RangeError(
          `overlapping segments at 0x${seg.address.toString(16)} (previous ends at 0x${prevEnd.toString(16)})`,
        );
      }
      if (mergeContiguous && seg.address === prevEnd) {
        const merged = new Uint8Array(prev.data.length + seg.data.length);
        merged.set(prev.data, 0);
        merged.set(seg.data, prev.data.length);
        prev.data = merged;
        continue;
      }
    }
    out.push({ address: seg.address, data: seg.data.slice() });
  }
  return out;
}

// Extract loadable PT_LOAD segments from an ELF32 binary (little- or big-endian).
export function extractElf32Segments(elfInput, { flashLimit = 0x100000000 } = {}) {
  const elf = toUint8Array(elfInput, 'elf');
  if (elf.length < 52) throw new Error('ELF32 image too short');
  const dv = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
  if (dv.getUint32(0, false) !== 0x7f454c46) throw new Error('invalid ELF magic');
  if (elf[4] !== 1) throw new Error('expected 32-bit ELF (EI_CLASS=1)');
  const littleEndian = elf[5] === 1;
  if (!littleEndian && elf[5] !== 2) throw new Error(`invalid ELF endianness ${elf[5]}`);

  const entry = dv.getUint32(24, littleEndian);
  const phoff = dv.getUint32(28, littleEndian);
  const phentsize = dv.getUint16(42, littleEndian);
  const phnum = dv.getUint16(44, littleEndian);
  if (phoff + phnum * phentsize > elf.length) {
    throw new Error('ELF32 program header table extends past end of file');
  }

  const chunks = [];
  for (let i = 0; i < phnum; i++) {
    const off = phoff + i * phentsize;
    const type = dv.getUint32(off, littleEndian);
    if (type !== 1) continue; // PT_LOAD
    const fileOffset = dv.getUint32(off + 4, littleEndian);
    const paddr = dv.getUint32(off + 12, littleEndian);
    const filesz = dv.getUint32(off + 16, littleEndian);
    if (fileOffset + filesz > elf.length) {
      throw new Error(`ELF32 PT_LOAD[${i}] extends past end of file`);
    }
    if (filesz > 0 && paddr < flashLimit) {
      chunks.push({ address: paddr, data: elf.subarray(fileOffset, fileOffset + filesz) });
    }
  }
  return {
    entry,
    segments: normalizeSegments(chunks, { mergeContiguous: true }),
  };
}

// --- Intel HEX (I32HEX) -----------------------------------------------------

function formatIntelHexRecord(type, address16, dataBytes) {
  const len = dataBytes.length;
  const hi = (address16 >>> 8) & 0xff;
  const lo = address16 & 0xff;
  let sum = len + hi + lo + type;
  let payload = '';
  for (let i = 0; i < len; i++) {
    const b = dataBytes[i];
    sum += b;
    payload += hexByte(b);
  }
  const checksum = (-sum) & 0xff;
  return `:${hexByte(len)}${hexUint16(address16)}${hexByte(type)}${payload}${hexByte(checksum)}`;
}

export function encodeIntelHex(input, options = {}) {
  const {
    baseAddress = 0,
    bytesPerLine = 16,
    startAddress = null,
    lineEnding = '\n',
    alwaysEmitEla = false,
  } = options;

  if (!Number.isInteger(bytesPerLine) || bytesPerLine < 1 || bytesPerLine > 255) {
    throw new RangeError(`bytesPerLine must be an integer in 1..255, got ${bytesPerLine}`);
  }
  const segments = normalizeSegments(input, { baseAddress, mergeContiguous: true });
  const lines = [];
  let currentUpper = alwaysEmitEla ? -1 : 0;

  for (const { address, data } of segments) {
    let offset = 0;
    while (offset < data.length) {
      const addr = (address + offset) >>> 0;
      const upper = (addr >>> 16) & 0xffff;
      const lower = addr & 0xffff;

      if (upper !== currentUpper) {
        currentUpper = upper;
        lines.push(formatIntelHexRecord(0x04, 0x0000, [(upper >>> 8) & 0xff, upper & 0xff]));
      }

      // Clamp to 64 KiB boundary so a single data record never wraps past 0xFFFF.
      const maxInBank = 0x10000 - lower;
      const chunkLen = Math.min(bytesPerLine, data.length - offset, maxInBank);
      lines.push(formatIntelHexRecord(0x00, lower, data.subarray(offset, offset + chunkLen)));
      offset += chunkLen;
    }
  }

  if (startAddress !== null && startAddress !== undefined) {
    const sa = assertUint32(startAddress, 'startAddress');
    lines.push(
      formatIntelHexRecord(0x05, 0x0000, [
        (sa >>> 24) & 0xff,
        (sa >>> 16) & 0xff,
        (sa >>> 8) & 0xff,
        sa & 0xff,
      ]),
    );
  }

  lines.push(':00000001FF');
  return `${lines.join(lineEnding)}${lineEnding}`;
}

export function parseIntelHex(input) {
  const text = typeof input === 'string' ? input : textDecoder.decode(toUint8Array(input, 'hex'));
  const rawLines = text.split(/\r?\n/);
  const chunks = [];
  let upperLinear = 0;
  let upperSegment = 0;
  let startAddress = null;
  let sawEof = false;
  let recordCount = 0;

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const line = rawLines[lineIdx].trim();
    if (!line) continue;
    const lineNo = lineIdx + 1;
    if (sawEof) {
      throw new Error(`Intel HEX line ${lineNo}: unexpected record after EOF`);
    }
    if (!line.startsWith(':')) {
      throw new Error(`Intel HEX line ${lineNo}: record must start with ':'`);
    }
    const body = parseHexBytes(line.slice(1), `Intel HEX line ${lineNo}`);
    if (body.length < 5) {
      throw new Error(`Intel HEX line ${lineNo}: record too short`);
    }
    const count = body[0];
    if (body.length !== count + 5) {
      throw new Error(`Intel HEX line ${lineNo}: byte count ${count} does not match ${body.length - 5} data bytes`);
    }
    let sum = 0;
    for (let i = 0; i < body.length; i++) sum += body[i];
    if ((sum & 0xff) !== 0) {
      throw new Error(`Intel HEX line ${lineNo}: checksum mismatch`);
    }

    const addr16 = (body[1] << 8) | body[2];
    const type = body[3];
    const data = body.subarray(4, 4 + count);
    recordCount++;

    switch (type) {
      case 0x00: { // Data
        const address = (upperLinear + upperSegment + addr16) >>> 0;
        if (count > 0) chunks.push({ address, data });
        break;
      }
      case 0x01: { // EOF
        if (count !== 0 || addr16 !== 0) {
          throw new Error(`Intel HEX line ${lineNo}: malformed EOF record`);
        }
        sawEof = true;
        break;
      }
      case 0x02: { // Extended Segment Address
        if (count !== 2 || addr16 !== 0) {
          throw new Error(`Intel HEX line ${lineNo}: malformed ESA (02) record`);
        }
        upperSegment = ((data[0] << 8) | data[1]) << 4;
        upperLinear = 0;
        break;
      }
      case 0x03: { // Start Segment Address
        if (count !== 4 || addr16 !== 0) {
          throw new Error(`Intel HEX line ${lineNo}: malformed SSA (03) record`);
        }
        const cs = (data[0] << 8) | data[1];
        const ip = (data[2] << 8) | data[3];
        startAddress = ((cs << 4) + ip) >>> 0;
        break;
      }
      case 0x04: { // Extended Linear Address
        if (count !== 2 || addr16 !== 0) {
          throw new Error(`Intel HEX line ${lineNo}: malformed ELA (04) record`);
        }
        upperLinear = (((data[0] << 8) | data[1]) << 16) >>> 0;
        upperSegment = 0;
        break;
      }
      case 0x05: { // Start Linear Address
        if (count !== 4 || addr16 !== 0) {
          throw new Error(`Intel HEX line ${lineNo}: malformed SLA (05) record`);
        }
        startAddress = (((data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3]) >>> 0);
        break;
      }
      default:
        throw new Error(`Intel HEX line ${lineNo}: unsupported record type 0x${hexByte(type)}`);
    }
  }

  if (!sawEof) {
    throw new Error('Intel HEX: missing EOF (01) record');
  }

  const segments = normalizeSegments(chunks, { mergeContiguous: true });
  return {
    format: 'ihex',
    segments,
    startAddress,
    recordCount,
    byteLength: totalByteLength(segments),
  };
}

export function verifyIntelHexRoundTrip(input, options = {}) {
  const expectedSegments = normalizeSegments(input, {
    baseAddress: options.baseAddress ?? 0,
    mergeContiguous: true,
  });
  const hex = encodeIntelHex(expectedSegments, { ...options, baseAddress: 0 });
  const parsed = parseIntelHex(hex);
  const expectedStart = options.startAddress ?? null;
  const ok = segmentsEqual(expectedSegments, parsed.segments) && parsed.startAddress === expectedStart;
  return { ok, hex, parsed, byteLength: parsed.byteLength };
}

// --- UF2 --------------------------------------------------------------------

export function resolveUf2FamilyId(family) {
  if (family === null || family === undefined) return null;
  if (typeof family === 'number') return assertUint32(family, 'familyId');
  if (typeof family === 'string') {
    const key = family.trim().toLowerCase();
    const canonical = UF2_FAMILY_ALIASES[key] ?? key;
    if (Object.prototype.hasOwnProperty.call(UF2_FAMILY_IDS, canonical)) {
      return UF2_FAMILY_IDS[canonical];
    }
    throw new RangeError(`unknown UF2 family "${family}"`);
  }
  throw new TypeError('familyId must be a uint32 number, family name string, or null');
}

export function encodeUf2(input, options = {}) {
  const {
    baseAddress = 0,
    familyId = null,
    payloadSize = UF2_DEFAULT_PAYLOAD_SIZE,
    flags = 0,
  } = options;

  if (!Number.isInteger(payloadSize) || payloadSize < 1 || payloadSize > UF2_MAX_PAYLOAD_SIZE) {
    throw new RangeError(`payloadSize must be in 1..${UF2_MAX_PAYLOAD_SIZE}, got ${payloadSize}`);
  }
  const resolvedFamily = resolveUf2FamilyId(familyId);
  const blockFlags = (assertUint32(flags, 'flags') | (resolvedFamily !== null ? UF2_FLAG_FAMILY_ID_PRESENT : 0)) >>> 0;
  const segments = normalizeSegments(input, { baseAddress, mergeContiguous: true });

  const chunks = [];
  for (const { address, data } of segments) {
    for (let offset = 0; offset < data.length; offset += payloadSize) {
      chunks.push({
        address: (address + offset) >>> 0,
        data: data.subarray(offset, Math.min(offset + payloadSize, data.length)),
      });
    }
  }

  const numBlocks = chunks.length;
  const out = new Uint8Array(numBlocks * UF2_BLOCK_SIZE);
  const dv = new DataView(out.buffer);

  for (let i = 0; i < numBlocks; i++) {
    const off = i * UF2_BLOCK_SIZE;
    const chunk = chunks[i];
    dv.setUint32(off + 0, UF2_MAGIC_START0, true);
    dv.setUint32(off + 4, UF2_MAGIC_START1, true);
    dv.setUint32(off + 8, blockFlags, true);
    dv.setUint32(off + 12, chunk.address, true);
    dv.setUint32(off + 16, chunk.data.length, true);
    dv.setUint32(off + 20, i, true);
    dv.setUint32(off + 24, numBlocks, true);
    dv.setUint32(off + 28, resolvedFamily ?? 0, true);
    out.set(chunk.data, off + 32);
    dv.setUint32(off + 508, UF2_MAGIC_END, true);
  }

  return out;
}

export function parseUf2(input) {
  const bytes = toUint8Array(input, 'uf2');
  if (bytes.length % UF2_BLOCK_SIZE !== 0) {
    throw new Error(`UF2 length ${bytes.length} is not a multiple of ${UF2_BLOCK_SIZE}`);
  }
  const blockCount = bytes.length / UF2_BLOCK_SIZE;
  if (blockCount === 0) {
    return {
      format: 'uf2',
      segments: [],
      blocks: [],
      numBlocks: 0,
      familyId: null,
      familyIds: [],
      byteLength: 0,
    };
  }

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const blocks = [];
  const chunks = [];
  const seenBlockNos = new Set();
  const familyIdSet = new Set();
  let declaredNumBlocks = null;

  for (let i = 0; i < blockCount; i++) {
    const off = i * UF2_BLOCK_SIZE;
    const magic0 = dv.getUint32(off + 0, true);
    const magic1 = dv.getUint32(off + 4, true);
    const flags = dv.getUint32(off + 8, true);
    const targetAddr = dv.getUint32(off + 12, true);
    const payloadSize = dv.getUint32(off + 16, true);
    const blockNo = dv.getUint32(off + 20, true);
    const numBlocks = dv.getUint32(off + 24, true);
    const fileSizeOrFamilyId = dv.getUint32(off + 28, true);
    const magicEnd = dv.getUint32(off + 508, true);

    if (magic0 !== UF2_MAGIC_START0 || magic1 !== UF2_MAGIC_START1) {
      throw new Error(`UF2 block ${i}: invalid start magic`);
    }
    if (magicEnd !== UF2_MAGIC_END) {
      throw new Error(`UF2 block ${i}: invalid end magic`);
    }
    if (payloadSize > UF2_MAX_PAYLOAD_SIZE) {
      throw new Error(`UF2 block ${i}: payloadSize ${payloadSize} exceeds ${UF2_MAX_PAYLOAD_SIZE}`);
    }
    if (numBlocks !== blockCount) {
      throw new Error(`UF2 block ${i}: numBlocks ${numBlocks} does not match file block count ${blockCount}`);
    }
    if (declaredNumBlocks === null) declaredNumBlocks = numBlocks;
    else if (numBlocks !== declaredNumBlocks) {
      throw new Error(`UF2 block ${i}: inconsistent numBlocks ${numBlocks}`);
    }
    if (blockNo >= numBlocks) {
      throw new Error(`UF2 block ${i}: blockNo ${blockNo} out of range 0..${numBlocks - 1}`);
    }
    if (seenBlockNos.has(blockNo)) {
      throw new Error(`UF2 block ${i}: duplicate blockNo ${blockNo}`);
    }
    seenBlockNos.add(blockNo);

    const hasFamily = (flags & UF2_FLAG_FAMILY_ID_PRESENT) !== 0;
    const blockFamilyId = hasFamily ? fileSizeOrFamilyId : null;
    if (hasFamily) familyIdSet.add(fileSizeOrFamilyId);

    const payload = bytes.slice(off + 32, off + 32 + payloadSize);
    blocks.push({
      blockNo,
      numBlocks,
      flags,
      address: targetAddr,
      payloadSize,
      familyId: blockFamilyId,
    });

    if ((flags & UF2_FLAG_NOT_MAIN_FLASH) === 0 && payloadSize > 0) {
      chunks.push({ address: targetAddr, data: payload });
    }
  }

  const segments = normalizeSegments(chunks, { mergeContiguous: true });
  const familyIds = [...familyIdSet];
  return {
    format: 'uf2',
    segments,
    blocks,
    numBlocks: blockCount,
    familyId: familyIds.length === 1 ? familyIds[0] : null,
    familyIds,
    byteLength: totalByteLength(segments),
  };
}

export function verifyUf2RoundTrip(input, options = {}) {
  const expectedSegments = normalizeSegments(input, {
    baseAddress: options.baseAddress ?? 0,
    mergeContiguous: true,
  });
  const uf2 = encodeUf2(expectedSegments, { ...options, baseAddress: 0 });
  const parsed = parseUf2(uf2);
  const expectedFamily = expectedSegments.length > 0 ? resolveUf2FamilyId(options.familyId ?? null) : null;
  const ok = segmentsEqual(expectedSegments, parsed.segments) && parsed.familyId === expectedFamily;
  return { ok, uf2, parsed, byteLength: parsed.byteLength };
}

// --- Motorola S-Record (.srec) ----------------------------------------------

function formatSrecRecord(typeChar, addrBytes, address, dataBytes) {
  const count = addrBytes + dataBytes.length + 1; // address + data + checksum
  if (count > 0xff) {
    throw new RangeError(`S-Record byte count ${count} exceeds 255`);
  }
  let sum = count;
  let addrHex = '';
  if (addrBytes === 2) {
    sum += ((address >>> 8) & 0xff) + (address & 0xff);
    addrHex = hexUint16(address);
  } else if (addrBytes === 3) {
    sum += ((address >>> 16) & 0xff) + ((address >>> 8) & 0xff) + (address & 0xff);
    addrHex = hexUint24(address);
  } else if (addrBytes === 4) {
    sum += ((address >>> 24) & 0xff) + ((address >>> 16) & 0xff) + ((address >>> 8) & 0xff) + (address & 0xff);
    addrHex = hexUint32(address);
  } else {
    throw new RangeError(`unsupported S-Record address width ${addrBytes}`);
  }

  let dataHex = '';
  for (let i = 0; i < dataBytes.length; i++) {
    const b = dataBytes[i];
    sum += b;
    dataHex += hexByte(b);
  }
  const checksum = (~sum) & 0xff;
  return `S${typeChar}${hexByte(count)}${addrHex}${dataHex}${hexByte(checksum)}`;
}

function chooseSrecWidth(segments, startAddress, requestedWidth) {
  let maxAddr = startAddress;
  for (const seg of segments) {
    const endAddr = seg.address + seg.data.length - 1;
    if (endAddr > maxAddr) maxAddr = endAddr;
  }

  if (requestedWidth === 'auto' || requestedWidth === undefined || requestedWidth === null) {
    if (maxAddr <= 0xffff) return 16;
    if (maxAddr <= 0xffffff) return 24;
    return 32;
  }
  if (requestedWidth !== 16 && requestedWidth !== 24 && requestedWidth !== 32) {
    throw new RangeError(`addressWidth must be 'auto', 16, 24, or 32, got ${requestedWidth}`);
  }
  const limit = requestedWidth === 16 ? 0xffff : requestedWidth === 24 ? 0xffffff : 0xffffffff;
  if (maxAddr > limit) {
    throw new RangeError(`address 0x${maxAddr.toString(16)} exceeds ${requestedWidth}-bit S-Record range`);
  }
  return requestedWidth;
}

export function encodeSrec(input, options = {}) {
  const {
    baseAddress = 0,
    bytesPerLine = 16,
    addressWidth = 'auto',
    startAddress = 0,
    header = null,
    includeCount = false,
    lineEnding = '\n',
  } = options;

  const sa = assertUint32(startAddress, 'startAddress');
  const segments = normalizeSegments(input, { baseAddress, mergeContiguous: true });
  const width = chooseSrecWidth(segments, sa, addressWidth);
  const addrBytes = width / 8;
  const maxDataPerLine = 255 - addrBytes - 1;
  if (!Number.isInteger(bytesPerLine) || bytesPerLine < 1 || bytesPerLine > maxDataPerLine) {
    throw new RangeError(`bytesPerLine must be in 1..${maxDataPerLine}, got ${bytesPerLine}`);
  }

  const dataType = width === 16 ? '1' : width === 24 ? '2' : '3';
  const termType = width === 16 ? '9' : width === 24 ? '8' : '7';
  const lines = [];

  if (header !== null && header !== undefined) {
    const headerBytes = typeof header === 'string' ? textEncoder.encode(header) : toUint8Array(header, 'header');
    lines.push(formatSrecRecord('0', 2, 0x0000, headerBytes));
  }

  let dataRecordCount = 0;
  for (const { address, data } of segments) {
    for (let offset = 0; offset < data.length; offset += bytesPerLine) {
      const addr = (address + offset) >>> 0;
      const chunk = data.subarray(offset, Math.min(offset + bytesPerLine, data.length));
      lines.push(formatSrecRecord(dataType, addrBytes, addr, chunk));
      dataRecordCount++;
    }
  }

  if (includeCount) {
    if (dataRecordCount <= 0xffff) {
      lines.push(formatSrecRecord('5', 2, dataRecordCount, new Uint8Array(0)));
    } else if (dataRecordCount <= 0xffffff) {
      lines.push(formatSrecRecord('6', 3, dataRecordCount, new Uint8Array(0)));
    } else {
      throw new RangeError(`S-Record count ${dataRecordCount} exceeds 24-bit S6 limit`);
    }
  }

  lines.push(formatSrecRecord(termType, addrBytes, sa, new Uint8Array(0)));
  return `${lines.join(lineEnding)}${lineEnding}`;
}

export function parseSrec(input) {
  const text = typeof input === 'string' ? input : textDecoder.decode(toUint8Array(input, 'srec'));
  const rawLines = text.split(/\r?\n/);
  const chunks = [];
  let header = null;
  let startAddress = null;
  let sawTermination = false;
  let dataRecordCount = 0;
  let addressWidth = 16;

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const line = rawLines[lineIdx].trim();
    if (!line) continue;
    const lineNo = lineIdx + 1;
    if (sawTermination) {
      throw new Error(`S-Record line ${lineNo}: unexpected record after termination`);
    }
    if (line.length < 10 || line[0] !== 'S') {
      throw new Error(`S-Record line ${lineNo}: invalid record prefix`);
    }
    const type = line[1];
    if (type < '0' || type > '9' || type === '4') {
      throw new Error(`S-Record line ${lineNo}: unsupported record type S${type}`);
    }
    const body = parseHexBytes(line.slice(2), `S-Record line ${lineNo}`);
    if (body.length < 4) {
      throw new Error(`S-Record line ${lineNo}: record too short`);
    }
    const count = body[0];
    if (body.length !== count + 1) {
      throw new Error(`S-Record line ${lineNo}: byte count ${count} does not match ${body.length - 1} payload bytes`);
    }
    let sum = 0;
    for (let i = 0; i < body.length; i++) sum += body[i];
    if ((sum & 0xff) !== 0xff) {
      throw new Error(`S-Record line ${lineNo}: checksum mismatch`);
    }

    const addrBytes =
      type === '0' || type === '1' || type === '5' || type === '9' ? 2
        : type === '2' || type === '6' || type === '8' ? 3
          : 4;
    if (count < addrBytes + 1) {
      throw new Error(`S-Record line ${lineNo}: byte count too small for S${type} address`);
    }

    let address = 0;
    for (let i = 0; i < addrBytes; i++) {
      address = ((address * 256) + body[1 + i]) >>> 0;
    }
    const data = body.subarray(1 + addrBytes, body.length - 1);

    switch (type) {
      case '0':
        header = textDecoder.decode(data);
        break;
      case '1':
      case '2':
      case '3': {
        addressWidth = Math.max(addressWidth, addrBytes * 8);
        if (data.length > 0) chunks.push({ address, data });
        dataRecordCount++;
        break;
      }
      case '5':
      case '6': {
        if (data.length !== 0) {
          throw new Error(`S-Record line ${lineNo}: S${type} count record must have no data`);
        }
        if (address !== dataRecordCount) {
          throw new Error(`S-Record line ${lineNo}: S${type} count ${address} != ${dataRecordCount} data records`);
        }
        break;
      }
      case '7':
      case '8':
      case '9': {
        if (data.length !== 0) {
          throw new Error(`S-Record line ${lineNo}: S${type} termination record must have no data`);
        }
        addressWidth = Math.max(addressWidth, addrBytes * 8);
        startAddress = address;
        sawTermination = true;
        break;
      }
      default:
        throw new Error(`S-Record line ${lineNo}: unsupported record type S${type}`);
    }
  }

  if (!sawTermination) {
    throw new Error('S-Record: missing termination (S7/S8/S9) record');
  }

  const segments = normalizeSegments(chunks, { mergeContiguous: true });
  return {
    format: 'srec',
    segments,
    startAddress,
    header,
    dataRecordCount,
    addressWidth,
    byteLength: totalByteLength(segments),
  };
}

export function verifySrecRoundTrip(input, options = {}) {
  const expectedSegments = normalizeSegments(input, {
    baseAddress: options.baseAddress ?? 0,
    mergeContiguous: true,
  });
  const srec = encodeSrec(expectedSegments, { ...options, baseAddress: 0 });
  const parsed = parseSrec(srec);
  const expectedStart = (options.startAddress ?? 0) >>> 0;
  const expectedHeader = options.header ?? null;
  const ok =
    segmentsEqual(expectedSegments, parsed.segments) &&
    parsed.startAddress === expectedStart &&
    parsed.header === expectedHeader;
  return { ok, srec, parsed, byteLength: parsed.byteLength };
}

// --- unified format dispatch ------------------------------------------------

function normalizeFormat(format) {
  if (typeof format !== 'string') throw new TypeError('format must be a string');
  switch (format.trim().toLowerCase()) {
    case 'hex':
    case 'ihex':
    case 'intel-hex':
      return 'ihex';
    case 'uf2':
      return 'uf2';
    case 'srec':
    case 's19':
    case 's28':
    case 's37':
    case 'mot':
      return 'srec';
    default:
      throw new RangeError(`unsupported flash image format "${format}"`);
  }
}

export function emitFlashImage(format, input, options = {}) {
  switch (normalizeFormat(format)) {
    case 'ihex':
      return encodeIntelHex(input, options);
    case 'uf2':
      return encodeUf2(input, options);
    case 'srec':
      return encodeSrec(input, options);
  }
}

export function parseFlashImage(format, image) {
  switch (normalizeFormat(format)) {
    case 'ihex':
      return parseIntelHex(image);
    case 'uf2':
      return parseUf2(image);
    case 'srec':
      return parseSrec(image);
  }
}
