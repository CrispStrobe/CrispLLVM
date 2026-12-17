// Brickwright 6502 retro machine profiles reusing the pinned LLVM-MOS Wasm
// Clang/LLD binary (mos-v0.1.1) — zero new compiler binaries required.
// Covers Commodore 64 (Pascuals-BASIC/KERNAL), MOS KIM-1 (stock + expanded),
// and Acorn Electron / BBC Micro (Model B + Master 65C02).

export const MOS_RETRO_PROFILES = Object.freeze({
  c64: Object.freeze({
    profileId: 'c64',
    board: 'Commodore 64 (MOS 6510 + open KERNAL)',
    brickwrightDevice: 'c64',
    status: 'profile-scaffold',
    triple: 'mos',
    cpu: 'mos6502',
    loadAddress: 0x080d,
    prgLoadAddress: 0x0801,
    ramEnd: 0x9fff,
    zpStart: 0x0002,
    zpLength: 0x008e,
    startup: 'extensions/c64-crt0.S',
    linkerScript: 'extensions/c64.ld',
    outputFormat: 'prg',
    firmwareVectors: Object.freeze({
      chrout: 0xffd2,
      chrin: 0xffcf,
      stop: 0xffe1,
      plot: 0xfff0,
    }),
  }),
  kim1: Object.freeze({
    profileId: 'kim1',
    board: 'MOS KIM-1 (stock 1 KiB RAM + 6530 monitor)',
    brickwrightDevice: 'kim1',
    status: 'profile-scaffold',
    triple: 'mos',
    cpu: 'mos6502',
    loadAddress: 0x0200,
    ramEnd: 0x03ff,
    zpStart: 0x0000,
    zpLength: 0x00ee,
    startup: 'extensions/kim1-crt0.S',
    linkerScript: 'extensions/kim1.ld',
    outputFormat: 'ihex',
    firmwareVectors: Object.freeze({
      outch: 0x1ea0,
      getch: 0x1e5a,
      scands: 0x1f1f,
      getkey: 0x1f6a,
      monitorStart: 0x1c4f,
    }),
  }),
  'kim1-expanded': Object.freeze({
    profileId: 'kim1-expanded',
    board: 'MOS KIM-1 (8 KiB expanded RAM + 6530 monitor)',
    brickwrightDevice: 'kim1',
    status: 'profile-scaffold',
    triple: 'mos',
    cpu: 'mos6502',
    loadAddress: 0x2000,
    ramEnd: 0x3fff,
    zpStart: 0x0000,
    zpLength: 0x00ee,
    startup: 'extensions/kim1-crt0.S',
    linkerScript: 'extensions/kim1-expanded.ld',
    outputFormat: 'ihex',
    firmwareVectors: Object.freeze({
      outch: 0x1ea0,
      getch: 0x1e5a,
      scands: 0x1f1f,
      getkey: 0x1f6a,
      monitorStart: 0x1c4f,
    }),
  }),
  electron: Object.freeze({
    profileId: 'electron',
    board: 'Acorn Electron (NMOS 6502 + Acorn MOS)',
    brickwrightDevice: 'electron',
    status: 'profile-scaffold',
    triple: 'mos',
    cpu: 'mos6502',
    loadAddress: 0x1900,
    ramEnd: 0x5fff,
    zpStart: 0x0070,
    zpLength: 0x0020,
    startup: 'extensions/acorn-crt0.S',
    linkerScript: 'extensions/acorn.ld',
    outputFormat: 'acorn-bin',
    firmwareVectors: Object.freeze({
      oswrch: 0xffee,
      osnewl: 0xffe7,
      osrdch: 0xffe0,
      osbyte: 0xfff4,
      osword: 0xfff1,
    }),
  }),
  'bbc-b': Object.freeze({
    profileId: 'bbc-b',
    board: 'BBC Micro Model B (NMOS 6502 + Acorn MOS)',
    brickwrightDevice: 'electron',
    status: 'profile-scaffold',
    triple: 'mos',
    cpu: 'mos6502',
    loadAddress: 0x1900,
    ramEnd: 0x5fff,
    zpStart: 0x0070,
    zpLength: 0x0020,
    startup: 'extensions/acorn-crt0.S',
    linkerScript: 'extensions/acorn.ld',
    outputFormat: 'acorn-bin',
    firmwareVectors: Object.freeze({
      oswrch: 0xffee,
      osnewl: 0xffe7,
      osrdch: 0xffe0,
      osbyte: 0xfff4,
      osword: 0xfff1,
    }),
  }),
  'bbc-master': Object.freeze({
    profileId: 'bbc-master',
    board: 'BBC Master 128 (W65C02 + Acorn MOS)',
    brickwrightDevice: 'electron',
    status: 'profile-scaffold',
    triple: 'mos',
    cpu: 'mosw65c02',
    loadAddress: 0x1900,
    ramEnd: 0x5fff,
    zpStart: 0x0070,
    zpLength: 0x0020,
    startup: 'extensions/acorn-crt0.S',
    linkerScript: 'extensions/acorn.ld',
    outputFormat: 'acorn-bin',
    firmwareVectors: Object.freeze({
      oswrch: 0xffee,
      osnewl: 0xffe7,
      osrdch: 0xffe0,
      osbyte: 0xfff4,
      osword: 0xfff1,
    }),
  }),
  vic20: Object.freeze({
    profileId: 'vic20',
    board: 'Commodore VIC-20 (unexpanded NMOS 6502 + KERNAL)',
    brickwrightDevice: 'vic20',
    status: 'profile-scaffold',
    triple: 'mos',
    cpu: 'mos6502',
    loadAddress: 0x100d,
    prgLoadAddress: 0x1001,
    ramEnd: 0x1dff,
    zpStart: 0x0002,
    zpLength: 0x008e,
    startup: 'extensions/c64-crt0.S',
    linkerScript: 'extensions/vic20.ld',
    outputFormat: 'prg',
    firmwareVectors: Object.freeze({
      chrout: 0xffd2,
      chrin: 0xffcf,
      stop: 0xffe1,
    }),
  }),
  atari2600: Object.freeze({
    profileId: 'atari2600',
    board: 'Atari 2600 (MOS 6507, 4 KiB ROM + 128 B RIOT RAM)',
    brickwrightDevice: 'atari2600',
    status: 'profile-scaffold',
    triple: 'mos',
    cpu: 'mos6502',
    loadAddress: 0xf000,
    romSize: 0x1000,
    zpStart: 0x0080,
    zpLength: 0x0060,
    startup: 'extensions/atari2600-crt0.S',
    linkerScript: 'extensions/atari2600.ld',
    outputFormat: 'atari2600-rom',
  }),
  apple2: Object.freeze({
    profileId: 'apple2',
    board: 'Apple II (NMOS 6502 + Monitor ROM)',
    brickwrightDevice: 'apple2',
    status: 'profile-scaffold',
    triple: 'mos',
    cpu: 'mos6502',
    loadAddress: 0x0803,
    ramEnd: 0x95ff,
    zpStart: 0x0060,
    zpLength: 0x0020,
    startup: 'extensions/apple2-crt0.S',
    linkerScript: 'extensions/apple2.ld',
    outputFormat: 'raw-bin',
    firmwareVectors: Object.freeze({
      cout: 0xfded,
      rdkey: 0xfd0c,
    }),
  }),
});

export function getMosRetroProfile(profileId) {
  if (profileId === 'eater6502' || profileId === 'mos-eater-w65c02') {
    throw new Error(`"${profileId}" is the shipped Ben Eater W65C02 profile; use packs/mos/compiler.mjs`);
  }
  if (typeof profileId === 'string' && /^nes\b/i.test(profileId)) {
    throw new Error(`"${profileId}" is handled by the dedicated NES 2A03 pack in packs/mos/nes/`);
  }
  const spec = MOS_RETRO_PROFILES[profileId];
  if (!spec) {
    throw new Error(`unknown MOS retro profile "${profileId}"`);
  }
  return spec;
}

export function mosRetroFlags(profileId, { opt = '-Os', lto = false } = {}) {
  const spec = getMosRetroProfile(profileId);
  const compileBase = [
    '--no-default-config',
    `--target=${spec.triple}`,
    `-mcpu=${spec.cpu}`,
    '-ffreestanding',
    '-ffunction-sections',
    '-fdata-sections',
    '-I.',
    opt,
    ...(lto ? ['-flto'] : []),
  ];
  return {
    spec,
    compile: (source, output = source.replace(/\.c$/, '.o')) => [
      ...compileBase, '-c', source, '-o', output,
    ],
    linkObjects: (objects, output = `${spec.profileId}.elf`) => [
      '--gc-sections',
      '--sort-section=alignment',
      'crt0.o',
      ...objects,
      `-plugin-opt=mcpu=${spec.cpu}`,
      opt === '-O0' ? '-plugin-opt=O0' : '-plugin-opt=O2',
      '-L.',
      '-Tlink.ld',
      '-o',
      output,
    ],
  };
}

// Build a Commodore 64 .PRG file: 2-byte little-endian load address + optional
// BASIC `10 SYS <entry>` stub + machine code payload.
export function buildC64Prg(payload, {
  loadAddress = 0x0801,
  basicSysStub = true,
  lineNumber = 10,
} = {}) {
  if (!(payload instanceof Uint8Array) || payload.length === 0) {
    throw new Error('C64 PRG payload must be a non-empty Uint8Array');
  }
  if (!Number.isInteger(loadAddress) || loadAddress < 0x0801 || loadAddress > 0xcfff) {
    throw new Error(`invalid C64 PRG load address $${loadAddress.toString(16)}`);
  }
  let stub = new Uint8Array(0);
  if (basicSysStub) {
    // Compute entry address right after: [nextPtr:2][lineNo:2][0x9E SYS][ASCII digits][0x00][nextPtr=0x0000:2]
    // Estimate length with 4 digits (e.g. 2061) or 5 digits (>= 10000).
    let entry = loadAddress + 12;
    let digits = String(entry);
    if (digits.length > 4) {
      entry = loadAddress + 8 + digits.length;
      digits = String(entry);
    }
    const nextLineAddr = loadAddress + 6 + digits.length; // points to the 2 zero terminator bytes
    stub = new Uint8Array(8 + digits.length);
    stub[0] = nextLineAddr & 0xff;
    stub[1] = (nextLineAddr >> 8) & 0xff;
    stub[2] = lineNumber & 0xff;
    stub[3] = (lineNumber >> 8) & 0xff;
    stub[4] = 0x9e; // Commodore BASIC v2 SYS token
    for (let i = 0; i < digits.length; i++) {
      stub[5 + i] = digits.charCodeAt(i);
    }
    stub[5 + digits.length] = 0x00; // end of BASIC line
    stub[6 + digits.length] = 0x00; // end of BASIC program (next ptr = 0)
    stub[7 + digits.length] = 0x00;
  }
  const endAddr = loadAddress + stub.length + payload.length - 1;
  if (endAddr > 0xffff) {
    throw new Error(`C64 PRG image exceeds 64 KiB address space (ends at $${endAddr.toString(16)})`);
  }
  const prg = new Uint8Array(2 + stub.length + payload.length);
  prg[0] = loadAddress & 0xff;
  prg[1] = (loadAddress >> 8) & 0xff;
  prg.set(stub, 2);
  prg.set(payload, 2 + stub.length);
  return prg;
}

export function parseC64Prg(prg) {
  if (!(prg instanceof Uint8Array) || prg.length < 3) {
    throw new Error('malformed C64 PRG: expected at least 3 bytes');
  }
  const loadAddress = prg[0] | (prg[1] << 8);
  const body = prg.subarray(2);
  let sysEntry = null;
  if (body.length >= 10 && body[4] === 0x9e) {
    let digits = '';
    for (let i = 5; i < body.length && body[i] !== 0x00; i++) {
      digits += String.fromCharCode(body[i]);
    }
    if (/^\d+$/.test(digits)) {
      sysEntry = Number.parseInt(digits, 10);
    }
  }
  return { loadAddress, sysEntry, bodyBytes: body.length, totalBytes: prg.length };
}

// Standard Intel HEX encoder/decoder for KIM-1 and 6502 board loaders.
export function encodeIntelHex(bytes, baseAddress, recordSize = 16) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    throw new Error('Intel HEX input must be a non-empty Uint8Array');
  }
  if (!Number.isInteger(baseAddress) || baseAddress < 0 || baseAddress + bytes.length > 0x10000) {
    throw new Error(`Intel HEX range $${baseAddress.toString(16)}..+$${bytes.length.toString(16)} exceeds 16-bit address space`);
  }
  const hex2 = (n) => (n & 0xff).toString(16).toUpperCase().padStart(2, '0');
  const hex4 = (n) => (n & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  const lines = [];
  for (let off = 0; off < bytes.length; off += recordSize) {
    const chunk = bytes.subarray(off, Math.min(off + recordSize, bytes.length));
    const addr = baseAddress + off;
    let sum = chunk.length + ((addr >> 8) & 0xff) + (addr & 0xff);
    let data = '';
    for (const b of chunk) {
      sum += b;
      data += hex2(b);
    }
    const cksum = (-sum) & 0xff;
    lines.push(`:${hex2(chunk.length)}${hex4(addr)}00${data}${hex2(cksum)}`);
  }
  lines.push(':00000001FF');
  return lines.join('\n') + '\n';
}

export function decodeIntelHex(text) {
  const lines = text.trim().split(/\r?\n/);
  const chunks = [];
  let minAddr = Infinity;
  let maxAddr = 0;
  let sawEof = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (!line.startsWith(':')) throw new Error(`malformed Intel HEX line: ${line}`);
    const count = Number.parseInt(line.slice(1, 3), 16);
    const addr = Number.parseInt(line.slice(3, 7), 16);
    const type = Number.parseInt(line.slice(7, 9), 16);
    const data = new Uint8Array(count);
    let sum = count + ((addr >> 8) & 0xff) + (addr & 0xff) + type;
    for (let i = 0; i < count; i++) {
      data[i] = Number.parseInt(line.slice(9 + i * 2, 11 + i * 2), 16);
      sum += data[i];
    }
    const cksum = Number.parseInt(line.slice(9 + count * 2, 11 + count * 2), 16);
    if (((sum + cksum) & 0xff) !== 0) throw new Error(`Intel HEX checksum mismatch at $${addr.toString(16)}`);
    if (type === 1) { sawEof = true; break; }
    if (type === 0) {
      chunks.push({ addr, data });
      minAddr = Math.min(minAddr, addr);
      maxAddr = Math.max(maxAddr, addr + count);
    }
  }
  if (!sawEof) throw new Error('Intel HEX missing EOF record');
  const out = new Uint8Array(maxAddr - minAddr);
  for (const { addr, data } of chunks) out.set(data, addr - minAddr);
  return { baseAddress: minAddr, bytes: out };
}

// MOS Technology KIM-1 paper-tape format (`;LLAAAADD...CCCC`, `;00NNNNCCCC` EOF).
export function encodeKim1Papertape(bytes, baseAddress, recordSize = 24) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    throw new Error('KIM-1 papertape input must be a non-empty Uint8Array');
  }
  if (!Number.isInteger(baseAddress) || baseAddress < 0 || baseAddress + bytes.length > 0x10000) {
    throw new Error('KIM-1 papertape address exceeds 16-bit space');
  }
  const hex2 = (n) => (n & 0xff).toString(16).toUpperCase().padStart(2, '0');
  const hex4 = (n) => (n & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  const lines = [];
  let records = 0;
  for (let off = 0; off < bytes.length; off += recordSize) {
    const chunk = bytes.subarray(off, Math.min(off + recordSize, bytes.length));
    const addr = baseAddress + off;
    let sum = chunk.length + ((addr >> 8) & 0xff) + (addr & 0xff);
    let data = '';
    for (const b of chunk) {
      sum += b;
      data += hex2(b);
    }
    lines.push(`;${hex2(chunk.length)}${hex4(addr)}${data}${hex4(sum)}`);
    records++;
  }
  const eofSum = ((records >> 8) & 0xff) + (records & 0xff);
  lines.push(`;00${hex4(records)}${hex4(eofSum)}`);
  return lines.join('\n') + '\n';
}

// Standard Acorn DFS/tape `.inf` sidecar line (`$.NAME 001900 001900 000010`).
export function buildAcornInf({ name, loadAddress = 0x1900, execAddress = loadAddress, length }) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9_$-]{1,7}$/.test(name)) {
    throw new Error(`invalid Acorn DFS filename "${name}" (1-7 ASCII chars)`);
  }
  if (!Number.isInteger(length) || length < 1 || length > 0xffff) {
    throw new Error(`invalid Acorn binary length ${length}`);
  }
  const hex6 = (n) => (n & 0xffffff).toString(16).toUpperCase().padStart(6, '0');
  return `$.${name.toUpperCase()} ${hex6(loadAddress)} ${hex6(execAddress)} ${hex6(length)}\n`;
}

// Validate an Atari 2600 4 KiB cartridge ROM ($F000-$FFFF) and its 6507 vectors.
export function parseAtari2600Rom(rom) {
  if (!(rom instanceof Uint8Array) || rom.length !== 0x1000) {
    throw new Error(`expected a 4096-byte Atari 2600 ROM, got ${rom?.length ?? 0}`);
  }
  const word = (off) => rom[off] | (rom[off + 1] << 8);
  const vectors = { nmi: word(0x0ffa), reset: word(0x0ffc), irq: word(0x0ffe) };
  for (const [name, addr] of Object.entries(vectors)) {
    if (addr < 0xf000 || addr >= 0xfffa) {
      throw new Error(`invalid Atari 2600 ${name} vector $${addr.toString(16)}`);
    }
  }
  return { romBytes: rom.length, vectors };
}
