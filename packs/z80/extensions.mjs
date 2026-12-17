// Brickwright Z80 retro machine profiles reusing the pinned LLVM-Z80 Wasm
// Clang/LLD binary (z80-v0.1.1) — zero new compiler binaries required.
// Covers Amstrad CPC 6128 (RAM + AMSDOS and 16 KiB upper ROM) and ZX Spectrum
// 48K/128K (standalone reset ROM + .tap CODE blocks).

export const Z80_RETRO_PROFILES = Object.freeze({
  cpc6128: Object.freeze({
    profileId: 'cpc6128',
    board: 'Amstrad CPC 6128 (RAM executable on open-cpc-firmware)',
    brickwrightDevice: 'cpc6128',
    status: 'profile-scaffold',
    triple: 'z80-unknown-elf',
    loadAddress: 0x4000,
    himem: 0xab7f,
    hostBlock: 0xb580,
    startup: 'extensions/cpc6128-crt0.s',
    linkerScript: 'extensions/cpc6128.ld',
    outputFormat: 'amsdos-bin',
    firmwareVectors: Object.freeze({
      txtOutput: 0xbb5a,
      kmWaitChar: 0xbb06,
      scrSetMode: 0xbc0e,
      klRomWalk: 0xbccb,
    }),
  }),
  'cpc6128-rom': Object.freeze({
    profileId: 'cpc6128-rom',
    board: 'Amstrad CPC 6128 (16 KiB upper ROM slot 0-7)',
    brickwrightDevice: 'cpc6128',
    status: 'profile-scaffold',
    triple: 'z80-unknown-elf',
    loadAddress: 0xc000,
    romSize: 0x4000,
    startup: 'extensions/cpc6128-rom-crt0.s',
    linkerScript: 'extensions/cpc6128-rom.ld',
    outputFormat: 'cpc-rom',
    firmwareVectors: Object.freeze({
      txtOutput: 0xbb5a,
      klRomWalk: 0xbccb,
    }),
  }),
  'zx48-rom': Object.freeze({
    profileId: 'zx48-rom',
    board: 'ZX Spectrum 48K (standalone 16 KiB reset ROM + ULA)',
    brickwrightDevice: 'zx48',
    status: 'profile-scaffold',
    triple: 'z80-unknown-elf',
    loadAddress: 0x0000,
    romSize: 0x4000,
    ulaScreenStart: 0x4000,
    ulaScreenEnd: 0x5aff,
    ramStart: 0x5b00,
    startup: 'extensions/zx48-rom-crt0.s',
    linkerScript: 'extensions/zx48-rom.ld',
    outputFormat: 'raw-rom',
  }),
  'zx48-tap': Object.freeze({
    profileId: 'zx48-tap',
    board: 'ZX Spectrum 48K (RAM executable in .tap CODE container)',
    brickwrightDevice: 'zx48',
    status: 'profile-scaffold',
    triple: 'z80-unknown-elf',
    loadAddress: 0x8000,
    ramEnd: 0xfaff,
    startup: 'extensions/zx-tap-crt0.s',
    linkerScript: 'extensions/zx-tap.ld',
    outputFormat: 'tap',
    firmwareVectors: Object.freeze({
      rstPrint: 0x0010,
    }),
  }),
  'zx128-tap': Object.freeze({
    profileId: 'zx128-tap',
    board: 'ZX Spectrum 128K (RAM executable in .tap CODE container)',
    brickwrightDevice: 'zx128',
    status: 'profile-scaffold',
    triple: 'z80-unknown-elf',
    loadAddress: 0x8000,
    ramEnd: 0xfaff,
    startup: 'extensions/zx-tap-crt0.s',
    linkerScript: 'extensions/zx-tap.ld',
    outputFormat: 'tap',
    firmwareVectors: Object.freeze({
      rstPrint: 0x0010,
    }),
  }),
  'msx1-rom': Object.freeze({
    profileId: 'msx1-rom',
    board: 'MSX1 (32 KiB cartridge ROM at 0x4000, TMS9918 + AY-3-8910)',
    brickwrightDevice: 'msx1',
    status: 'profile-scaffold',
    triple: 'z80-unknown-elf',
    loadAddress: 0x4000,
    romSize: 0x8000,
    ramStart: 0xc000,
    startup: 'extensions/msx1-rom-crt0.s',
    linkerScript: 'extensions/msx1-rom.ld',
    outputFormat: 'msx-rom',
    firmwareVectors: Object.freeze({
      chput: 0x00a2,
    }),
  }),
  'sg1000-rom': Object.freeze({
    profileId: 'sg1000-rom',
    board: 'Sega SG-1000 (32 KiB cartridge ROM at 0x0000, 1 KiB RAM)',
    brickwrightDevice: 'sg1000',
    status: 'profile-scaffold',
    triple: 'z80-unknown-elf',
    loadAddress: 0x0000,
    romSize: 0x8000,
    ramStart: 0xc000,
    startup: 'extensions/sg1000-rom-crt0.s',
    linkerScript: 'extensions/sg1000-rom.ld',
    outputFormat: 'raw-rom',
  }),
  'sms-rom': Object.freeze({
    profileId: 'sms-rom',
    board: 'Sega Master System (32 KiB cartridge ROM with TMR SEGA header)',
    brickwrightDevice: 'sms',
    status: 'profile-scaffold',
    triple: 'z80-unknown-elf',
    loadAddress: 0x0000,
    romSize: 0x8000,
    ramStart: 0xc000,
    startup: 'extensions/sms-rom-crt0.s',
    linkerScript: 'extensions/sms-rom.ld',
    outputFormat: 'sms-rom',
  }),
});

export function getZ80RetroProfile(profileId) {
  if (profileId === 'bench' || profileId === 'cpm' || profileId === 'cpm-z80') {
    throw new Error(`"${profileId}" is already shipped in packs/z80/compiler.mjs (z80-v0.1.1)`);
  }
  if (typeof profileId === 'string' && /^(?:sm83|lr35902|gb|gbc|gameboy)$/i.test(profileId)) {
    throw new Error(`"${profileId}" uses Sharp SM83 (not binary-compatible with Z80 — missing IX/IY and shadow registers); cannot reuse LLVM-Z80`);
  }
  const spec = Z80_RETRO_PROFILES[profileId];
  if (!spec) {
    throw new Error(`unknown Z80 retro profile "${profileId}"`);
  }
  return spec;
}

export function z80RetroFlags(profileId, { opt = '-Os' } = {}) {
  const spec = getZ80RetroProfile(profileId);
  return {
    spec,
    assemble: (source = 'crt0.s', output = 'crt0.o') => [
      '-cc1as', '-triple', spec.triple, '-filetype', 'obj', source, '-o', output,
    ],
    compile: (source, output = source.replace(/\.c$/, '.o')) => [
      '-cc1', '-triple', spec.triple, '-ffreestanding', '-nostdsysteminc', '-nobuiltininc',
      '-std=c11', '-Wall', '-Wextra', '-Werror', '-emit-obj', opt, source, '-o', output,
    ],
    linkObjects: (objects, output = `${spec.profileId}.elf`) => [
      '-T', 'board.ld', 'crt0.o', ...objects, 'helpers.a', '-o', output,
    ],
  };
}

// Build a 128-byte AMSDOS header prepended to a CPC binary payload.
// Byte 67-68 holds the little-endian 16-bit sum of bytes 0..66.
export function buildAmsdosBinary(payload, {
  filename = 'PROG.BIN',
  loadAddress = 0x4000,
  execAddress = loadAddress,
  fileType = 2, // 2 = binary
  userNumber = 0,
} = {}) {
  if (!(payload instanceof Uint8Array) || payload.length === 0 || payload.length > 0xffff) {
    throw new Error('AMSDOS payload must be 1..65535 bytes');
  }
  const match = /^([A-Za-z0-9]{1,8})(?:\.([A-Za-z0-9]{1,3}))?$/.exec(filename);
  if (!match) {
    throw new Error(`invalid AMSDOS 8.3 filename "${filename}"`);
  }
  const base = match[1].toUpperCase().padEnd(8, ' ');
  const ext = (match[2] ?? 'BIN').toUpperCase().padEnd(3, ' ');
  const hdr = new Uint8Array(128);
  hdr[0] = userNumber & 0xff;
  for (let i = 0; i < 8; i++) hdr[1 + i] = base.charCodeAt(i);
  for (let i = 0; i < 3; i++) hdr[9 + i] = ext.charCodeAt(i);
  hdr[18] = fileType & 0xff;
  // Load address (21..22), logical length (24..25), exec address (26..27), file length (64..66)
  hdr[21] = loadAddress & 0xff;
  hdr[22] = (loadAddress >> 8) & 0xff;
  hdr[24] = payload.length & 0xff;
  hdr[25] = (payload.length >> 8) & 0xff;
  hdr[26] = execAddress & 0xff;
  hdr[27] = (execAddress >> 8) & 0xff;
  hdr[64] = payload.length & 0xff;
  hdr[65] = (payload.length >> 8) & 0xff;
  hdr[66] = 0;
  let sum = 0;
  for (let i = 0; i <= 66; i++) sum += hdr[i];
  hdr[67] = sum & 0xff;
  hdr[68] = (sum >> 8) & 0xff;

  const out = new Uint8Array(128 + payload.length);
  out.set(hdr, 0);
  out.set(payload, 128);
  return out;
}

export function parseAmsdosHeader(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 129) {
    throw new Error('malformed AMSDOS binary: expected 128-byte header + payload');
  }
  let sum = 0;
  for (let i = 0; i <= 66; i++) sum += bytes[i];
  const stored = bytes[67] | (bytes[68] << 8);
  if ((sum & 0xffff) !== stored) {
    throw new Error(`AMSDOS header checksum mismatch: computed 0x${(sum & 0xffff).toString(16)}, stored 0x${stored.toString(16)}`);
  }
  const name = String.fromCharCode(...bytes.subarray(1, 9)).trim();
  const ext = String.fromCharCode(...bytes.subarray(9, 12)).trim();
  const loadAddress = bytes[21] | (bytes[22] << 8);
  const length = bytes[24] | (bytes[25] << 8);
  const execAddress = bytes[26] | (bytes[27] << 8);
  return { filename: `${name}.${ext}`, fileType: bytes[18], loadAddress, execAddress, length };
}

// Build a ZX Spectrum .TAP file containing a CODE header block + data block.
export function buildZxTap(payload, { name = 'PROG', loadAddress = 0x8000 } = {}) {
  if (!(payload instanceof Uint8Array) || payload.length === 0 || payload.length > 0xffff) {
    throw new Error('ZX .tap payload must be 1..65535 bytes');
  }
  if (typeof name !== 'string' || name.length === 0 || name.length > 10) {
    throw new Error(`invalid ZX Spectrum tape name "${name}" (1..10 ASCII chars)`);
  }
  const padded = name.padEnd(10, ' ');
  // Header block: flag(0x00) + type(3=CODE) + 10-byte name + len(2) + start(2) + param2(32768)(2) + xor(1) = 19 bytes
  const hdrBlock = new Uint8Array(19);
  hdrBlock[0] = 0x00;
  hdrBlock[1] = 0x03; // CODE
  for (let i = 0; i < 10; i++) hdrBlock[2 + i] = padded.charCodeAt(i);
  hdrBlock[12] = payload.length & 0xff;
  hdrBlock[13] = (payload.length >> 8) & 0xff;
  hdrBlock[14] = loadAddress & 0xff;
  hdrBlock[15] = (loadAddress >> 8) & 0xff;
  hdrBlock[16] = 0x00;
  hdrBlock[17] = 0x80; // 32768 (unused for CODE)
  let hdrXor = 0;
  for (let i = 0; i < 18; i++) hdrXor ^= hdrBlock[i];
  hdrBlock[18] = hdrXor;

  // Data block: flag(0xFF) + payload + xor(1)
  const dataBlock = new Uint8Array(payload.length + 2);
  dataBlock[0] = 0xff;
  dataBlock.set(payload, 1);
  let dataXor = 0xff;
  for (let i = 0; i < payload.length; i++) dataXor ^= payload[i];
  dataBlock[dataBlock.length - 1] = dataXor;

  const tap = new Uint8Array(2 + hdrBlock.length + 2 + dataBlock.length);
  tap[0] = hdrBlock.length & 0xff;
  tap[1] = (hdrBlock.length >> 8) & 0xff;
  tap.set(hdrBlock, 2);
  const dataOff = 2 + hdrBlock.length;
  tap[dataOff] = dataBlock.length & 0xff;
  tap[dataOff + 1] = (dataBlock.length >> 8) & 0xff;
  tap.set(dataBlock, dataOff + 2);
  return tap;
}

export function parseZxTap(tap) {
  if (!(tap instanceof Uint8Array) || tap.length < 24) {
    throw new Error('malformed ZX .tap image');
  }
  const hdrLen = tap[0] | (tap[1] << 8);
  if (hdrLen !== 19) throw new Error(`unexpected ZX .tap header block length ${hdrLen}`);
  const hdr = tap.subarray(2, 2 + hdrLen);
  let hdrXor = 0;
  for (let i = 0; i < 18; i++) hdrXor ^= hdr[i];
  if (hdrXor !== hdr[18]) throw new Error('ZX .tap header checksum mismatch');
  const dataOff = 2 + hdrLen;
  const dataLen = tap[dataOff] | (tap[dataOff + 1] << 8);
  const data = tap.subarray(dataOff + 2, dataOff + 2 + dataLen);
  let dataXor = 0;
  for (let i = 0; i < data.length - 1; i++) dataXor ^= data[i];
  if (dataXor !== data[data.length - 1]) throw new Error('ZX .tap data checksum mismatch');
  return {
    type: hdr[1],
    name: String.fromCharCode(...hdr.subarray(2, 12)).trim(),
    length: hdr[12] | (hdr[13] << 8),
    loadAddress: hdr[14] | (hdr[15] << 8),
    payload: data.subarray(1, data.length - 1),
  };
}

// Build a 32 KiB Sega Master System cartridge ROM with the 16-byte "TMR SEGA"
// header at 0x7FF0 and little-endian 16-bit checksum over bytes 0x0000..0x7FEF.
export function buildSmsRom(payload, { regionCode = 4, version = 0 } = {}) {
  if (!(payload instanceof Uint8Array) || payload.length === 0 || payload.length > 0x7ff0) {
    throw new Error('SMS 32 KiB ROM payload must be 1..32752 bytes');
  }
  const rom = new Uint8Array(0x8000);
  rom.set(payload, 0);
  const magic = 'TMR SEGA';
  for (let i = 0; i < 8; i++) rom[0x7ff0 + i] = magic.charCodeAt(i);
  rom[0x7ff8] = 0x00;
  rom[0x7ff9] = 0x00;
  let sum = 0;
  for (let i = 0; i < 0x7ff0; i++) sum = (sum + rom[i]) & 0xffff;
  rom[0x7ffa] = sum & 0xff;
  rom[0x7ffb] = (sum >> 8) & 0xff;
  // Product code (0x7FFC..0x7FFE) = 0, version in low nibble of 0x7FFE
  rom[0x7ffe] = version & 0x0f;
  // Region (high nibble: 4 = SMS Export) + ROM size code (low nibble: 0xC = 32 KiB)
  rom[0x7fff] = ((regionCode & 0x0f) << 4) | 0x0c;
  return rom;
}

export function parseSmsHeader(rom) {
  if (!(rom instanceof Uint8Array) || rom.length !== 0x8000) {
    throw new Error('expected a 32 KiB SMS ROM');
  }
  const magic = String.fromCharCode(...rom.subarray(0x7ff0, 0x7ff8));
  if (magic !== 'TMR SEGA') throw new Error(`missing TMR SEGA header: got "${magic}"`);
  let sum = 0;
  for (let i = 0; i < 0x7ff0; i++) sum = (sum + rom[i]) & 0xffff;
  const stored = rom[0x7ffa] | (rom[0x7ffb] << 8);
  if (sum !== stored) throw new Error(`SMS ROM checksum mismatch: computed 0x${sum.toString(16)}, stored 0x${stored.toString(16)}`);
  return {
    magic,
    checksum: stored,
    regionCode: (rom[0x7fff] >> 4) & 0x0f,
    sizeCode: rom[0x7fff] & 0x0f,
  };
}
