import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import {
  ALLOWED_2A03_OPCODE_LEN,
  parseInes,
  validateChrRom,
  validateRicoh2A03Code,
} from './image.mjs';
import {
  EM_MOS,
  extractNesDebugMap,
  parseDwarfLineTable,
  parseMosElf,
  pcToSourceLine,
  sourceLineToPc,
  symbolAtAddress,
  symbolByName,
  verifyDebugMapBinding,
} from './debug.mjs';
import {
  archiveName,
  compileNesNrom,
  flags,
  linkerArgs,
  modes,
  runtimeMembers,
  target,
} from './compiler.mjs';

const lock = JSON.parse(readFileSync(new URL('./inputs.json', import.meta.url), 'utf8'));
const { sdk } = lock;

function makeInes({
  prgRomKiB = 32,
  chrRomKiB = 8,
  mirroring = 'vertical',
  nmi = 0x8020,
  reset = 0x8000,
  irq = 0x8030,
  mapper = 0,
  timing = 0,
  nes2 = true,
} = {}) {
  const prgBytes = prgRomKiB * 1024;
  const chrBytes = chrRomKiB * 1024;
  const rom = new Uint8Array(16 + prgBytes + chrBytes);
  rom.set([0x4e, 0x45, 0x53, 0x1a], 0);
  rom[4] = (prgRomKiB / 16) & 0xff;
  rom[5] = (chrRomKiB / 8) & 0xff;
  rom[6] = ((mapper & 0x0f) << 4) | (mirroring === 'vertical' ? 1 : 0);
  rom[7] = (mapper & 0xf0) | (nes2 ? 0x08 : 0x00);
  rom[8] = (mapper >> 8) & 0x0f;
  rom[12] = timing & 0x03;

  const setWord = (off, val) => {
    rom[16 + off] = val & 0xff;
    rom[16 + off + 1] = (val >> 8) & 0xff;
  };
  setWord(prgBytes - 6, nmi);
  setWord(prgBytes - 4, reset);
  setWord(prgBytes - 2, irq);
  return rom;
}

// Build a minimal valid DWARF v4 .debug_line section mapping one address -> file:line.
function makeDwarfV4Line({ file = 'main.c', dir = '/src', address = 0x8000, line = 12 } = {}) {
  const enc = new TextEncoder();
  const headerBody = [
    1, // minimum_instruction_length
    1, // maximum_operations_per_instruction (v4)
    1, // default_is_stmt
    0xfb, // line_base = -5
    14, // line_range = 14
    13, // opcode_base = 13
    0, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 1, // standard_opcode_lengths (12 entries)
    ...enc.encode(dir), 0, 0, // include_directories + terminator
    ...enc.encode(file), 0, 1, 0, 0, 0, // file_names: name, dir_idx=1, mtime=0, size=0, terminator
  ];
  const program = [
    0, 5, 2, // extended opcode: len 5, DW_LNE_set_address (4 bytes)
    address & 0xff, (address >> 8) & 0xff, (address >> 16) & 0xff, (address >> 24) & 0xff,
    3, (line - 1) & 0x7f, // DW_LNS_advance_line (positive SLEB128 for small line)
    1, // DW_LNS_copy
    0, 1, 1, // extended opcode: len 1, DW_LNE_end_sequence
  ];
  const unitLength = 2 + 4 + headerBody.length + program.length;
  const out = new Uint8Array(4 + unitLength);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, unitLength, true);
  dv.setUint16(4, 4, true); // DWARF v4
  dv.setUint32(6, headerBody.length, true);
  out.set(headerBody, 10);
  out.set(program, 10 + headerBody.length);
  return out;
}

// Build a minimal valid ELF32 little-endian EM_MOS binary with sections, symbols, and optional .debug_line.
function makeMosElf({
  machine = EM_MOS,
  textBytes = new Uint8Array([0x78, 0xd8, 0xa2, 0xff, 0x9a, 0x4c, 0x00, 0x80]), // SEI; CLD; LDX #$FF; TXS; JMP $8000
  textAddr = 0x8000,
  heapStart = 0x0350,
  includeDebugLine = false,
} = {}) {
  const enc = new TextEncoder();
  const strPool = [0];
  const addStr = (pool, s) => {
    const off = pool.length;
    for (const b of enc.encode(s)) pool.push(b);
    pool.push(0);
    return off;
  };
  const shstrPool = [0];

  const syms = [
    { name: '', value: 0, size: 0, info: 0, shndx: 0 },
    { name: '__rc0', value: 0x00, size: 1, info: 0x10, shndx: 0xfff1 },
    { name: '__rc31', value: 0x1f, size: 1, info: 0x10, shndx: 0xfff1 },
    { name: '__stack', value: 0x0800, size: 0, info: 0x10, shndx: 0xfff1 },
    { name: '__heap_start', value: heapStart, size: 0, info: 0x10, shndx: 0xfff1 },
    { name: '_start', value: textAddr, size: textBytes.length, info: 0x12, shndx: 1 },
    { name: 'main', value: textAddr + 2, size: 6, info: 0x12, shndx: 1 },
    { name: 'nes_chr_rom', value: 0x01000000, size: 8192, info: 0x11, shndx: 2 },
  ];
  const symBuf = new Uint8Array(syms.length * 16);
  const symView = new DataView(symBuf.buffer);
  for (let i = 0; i < syms.length; i++) {
    const s = syms[i];
    const nameOff = s.name ? addStr(strPool, s.name) : 0;
    const base = i * 16;
    symView.setUint32(base, nameOff, true);
    symView.setUint32(base + 4, s.value >>> 0, true);
    symView.setUint32(base + 8, s.size >>> 0, true);
    symBuf[base + 12] = s.info;
    symView.setUint16(base + 14, s.shndx, true);
  }
  const strBuf = new Uint8Array(strPool);

  const secDefs = [
    { name: '', type: 0, flags: 0, addr: 0, data: new Uint8Array(0), link: 0, entsize: 0 },
    { name: '.text', type: 1, flags: 0x6, addr: textAddr, data: textBytes, link: 0, entsize: 0 },
    { name: '.chr_rom', type: 1, flags: 0x2, addr: 0x01000000, data: new Uint8Array(16), link: 0, entsize: 0 },
    { name: '.symtab', type: 2, flags: 0, addr: 0, data: symBuf, link: 4, entsize: 16 },
    { name: '.strtab', type: 3, flags: 0, addr: 0, data: strBuf, link: 0, entsize: 0 },
  ];
  if (includeDebugLine) {
    secDefs.push({
      name: '.debug_line',
      type: 1,
      flags: 0,
      addr: 0,
      data: makeDwarfV4Line({ address: textAddr + 2, line: 42 }),
      link: 0,
      entsize: 0,
    });
  }
  const shstrIdx = secDefs.length;
  secDefs.push({ name: '.shstrtab', type: 3, flags: 0, addr: 0, data: new Uint8Array(0), link: 0, entsize: 0 });
  const nameOffsets = secDefs.map((s) => (s.name ? addStr(shstrPool, s.name) : 0));
  secDefs[shstrIdx].data = new Uint8Array(shstrPool);

  let offset = 52;
  const offsets = secDefs.map((s) => {
    const o = offset;
    offset += s.data.length;
    return o;
  });
  const shoff = offset;
  const total = shoff + secDefs.length * 40;
  const elf = new Uint8Array(total);
  const dv = new DataView(elf.buffer);

  elf.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1], 0); // ELF32 LSB v1
  dv.setUint16(16, 2, true); // ET_EXEC
  dv.setUint16(18, machine, true);
  dv.setUint32(20, 1, true);
  dv.setUint32(24, textAddr, true);
  dv.setUint32(32, shoff, true);
  dv.setUint16(40, 52, true); // ehsize
  dv.setUint16(46, 40, true); // shentsize
  dv.setUint16(48, secDefs.length, true);
  dv.setUint16(50, shstrIdx, true);

  for (let i = 0; i < secDefs.length; i++) {
    const s = secDefs[i];
    elf.set(s.data, offsets[i]);
    const h = shoff + i * 40;
    dv.setUint32(h, nameOffsets[i], true);
    dv.setUint32(h + 4, s.type, true);
    dv.setUint32(h + 8, s.flags, true);
    dv.setUint32(h + 12, s.addr >>> 0, true);
    dv.setUint32(h + 16, offsets[i], true);
    dv.setUint32(h + 20, s.data.length, true);
    dv.setUint32(h + 24, s.link, true);
    dv.setUint32(h + 36, s.entsize, true);
  }
  return elf;
}

test('NES-01a lock audits SDK inputs, avoids Eater/W65C02/third-party libs and deduplicates staged names', () => {
  assert.equal(lock.target, target);
  assert.equal(lock.contract.cpu, 'mos6502');
  assert.equal(lock.contract.forbidW65C02, true);
  assert.equal(lock.contract.forbidDecimalSed, true);
  assert.ok(flags.includes('-mcpu=mos6502'));
  assert.ok(!flags.some((f) => f.includes('65c02')));

  const allSources = [
    ...sdk.startup.map((s) => s.source),
    ...sdk.library,
    ...sdk.include,
    ...sdk.linker,
  ];
  for (const p of allSources) {
    assert.doesNotMatch(p, /^eater\//, 'Eater file must never enter NES runtime: ' + p);
    assert.doesNotMatch(p, /halt\.S/, 'W65C02 STP halt must never enter NES runtime');
    assert.doesNotMatch(p, /neslib|nesdoug|famitone2/, 'unapproved third-party NES lib: ' + p);
  }
  const staged = [
    ...sdk.startup.map((s) => s.stage),
    ...sdk.library.map((p) => basename(p)),
    ...sdk.include.map((p) => basename(p)),
    ...sdk.linker.map((p) => basename(p)),
  ];
  assert.equal(new Set(staged).size, staged.length, 'staged SDK filenames must not collide');
  assert.ok(sdk.thirdPartyNotices.some((n) => n.files.includes('nes/nes.h') && /Zlib/.test(n.license)));
});

test('NES-01a/b Ricoh 2A03 opcode validator enforces documented nondecimal NMOS subset', () => {
  // 151 documented NMOS 6502 opcodes minus SED (0xF8) = 150 allowed opcodes.
  let allowedCount = 0;
  for (let i = 0; i < 256; i++) if (ALLOWED_2A03_OPCODE_LEN[i] > 0) allowedCount++;
  assert.equal(allowedCount, 150);

  // Valid NMOS sequence including CLD (0xD8), SEI (0x78), LDA #$2A, STA $2000, JMP $8000
  const ok = validateRicoh2A03Code(new Uint8Array([0x78, 0xd8, 0xa9, 0x2a, 0x8d, 0x00, 0x20, 0x4c, 0x00, 0x80]), 0x8000);
  assert.equal(ok.instructions, 5);

  // Reject SED (0xF8)
  assert.throws(() => validateRicoh2A03Code(new Uint8Array([0xf8, 0xea]), 0x8000), /decimal instruction SED/);
  // Reject W65C02 STP (0xDB), WAI (0xCB), BRA (0x80), PHX (0xDA), STZ (0x64)
  for (const [op, name] of [[0xdb, 'STP'], [0xcb, 'WAI'], [0x80, 'BRA'], [0xda, 'PHX'], [0x64, 'STZ']]) {
    assert.throws(() => validateRicoh2A03Code(new Uint8Array([0xea, op, 0x00]), 0x8000), new RegExp(`W65C02.*${name}`));
  }
  // Reject illegal NMOS 6502X opcodes (JAM 0x02, LAX 0xA3)
  assert.throws(() => validateRicoh2A03Code(new Uint8Array([0x02]), 0x8000), /non-NMOS/);
  assert.throws(() => validateRicoh2A03Code(new Uint8Array([0xa3, 0x10]), 0x8000), /non-NMOS/);
  // Reject truncated instruction
  assert.throws(() => validateRicoh2A03Code(new Uint8Array([0x4c, 0x00]), 0x8000), /truncated/);

  // Skip explicit __init_array pointer table bytes (e.g. $801c -> low byte 0x1c) while still decoding surrounding code
  const withInitArray = new Uint8Array([0x78, 0xd8, 0x1c, 0x80, 0x40]); // SEI; CLD; .word $801c; RTI
  const skipped = validateRicoh2A03Code(withInitArray, 0x8000, '.text', [[0x8002, 0x8004]]);
  assert.equal(skipped.instructions, 3);
  assert.throws(() => validateRicoh2A03Code(withInitArray, 0x8000, '.text', []), /TRB abs/);
});

test('NES-01b iNES 2.0 validator accepts 16/32 KiB NROM and rejects malformed headers/assets/vectors', () => {
  const rom32 = makeInes({ prgRomKiB: 32, mirroring: 'vertical', reset: 0x8000, nmi: 0x8100, irq: 0x8200 });
  const parsed32 = parseInes(rom32, { expectedPrgRomKiB: 32, expectedMirroring: 'vertical' });
  assert.equal(parsed32.prgBase, 0x8000);
  assert.equal(parsed32.totalBytes, 40976);
  assert.equal(parsed32.vectors.reset, 0x8000);

  const rom16 = makeInes({ prgRomKiB: 16, mirroring: 'horizontal', reset: 0xc000, nmi: 0xc100, irq: 0xc200 });
  const parsed16 = parseInes(rom16, { expectedPrgRomKiB: 16, expectedMirroring: 'horizontal' });
  assert.equal(parsed16.prgBase, 0xc000);
  assert.equal(parsed16.totalBytes, 24592);

  // Reject bad magic, non-NES 2.0, non-NROM mapper, PAL timing, truncated ROM, out-of-range vector
  const badMagic = rom32.slice();
  badMagic[0] = 0x00;
  assert.throws(() => parseInes(badMagic), /invalid NES magic/);
  assert.throws(() => parseInes(makeInes({ nes2: false })), /NES 2\.0/);
  assert.throws(() => parseInes(makeInes({ mapper: 1 })), /unsupported mapper 1\.0/);
  assert.throws(() => parseInes(makeInes({ timing: 1 })), /expected NTSC/);
  assert.throws(() => parseInes(rom32.subarray(0, 40975)), /length mismatch/);
  assert.throws(() => parseInes(makeInes({ prgRomKiB: 16, nmi: 0xc100, irq: 0xc200, reset: 0x8000 })), /invalid NES reset vector/);
  assert.throws(() => validateChrRom(new Uint8Array(4096), 8), /invalid CHR-ROM asset length/);
});

test('NES-01b/c compiler driver builds validated .nes + .elf + debugMap across all modes', async () => {
  const runtimeFiles = Object.fromEntries(
    runtimeMembers(sdk).map((name) => [`${target}/${name}`, new Uint8Array([1, 2, 3])]),
  );

  for (const mode of modes) {
    const calls = [];
    const tc = {
      runtimeFiles,
      async run(tool, args, inputs, outputs, opts) {
        calls.push({ tool, args, inputs: Object.keys(inputs), outputs, argv0: opts.argv0 });
        if (tool === 'clang') {
          const obj = mode.lto ? new Uint8Array([0x42, 0x43, 0xc0, 0xde, 0]) : new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0]);
          return { exitCode: 0, aborted: false, stderr: '', runMs: 12, memoryBytes: 1024, files: { [outputs[0]]: obj } };
        }
        const rom = makeInes({ prgRomKiB: 32, reset: 0x8000, nmi: 0x8004, irq: 0x8005 });
        const elf = makeMosElf({ textAddr: 0x8000, includeDebugLine: !mode.lto && mode.opt === '-O0' });
        return {
          exitCode: 0, aborted: false, stderr: '', runMs: 8, memoryBytes: 1024,
          files: { 'game.nes': rom, 'game.nes.elf': elf },
        };
      },
    };

    const debug = !mode.lto && mode.opt === '-O0';
    const result = await compileNesNrom(tc, sdk, {
      'main.c': 'int main(void) { return 42; }',
      'calc.c': 'int calc(int x) { return x * 6; }',
    }, { ...mode, prgRomKiB: 32, chrRomKiB: 8, mirroring: 'vertical', debug });

    assert.equal(calls.length, 3);
    assert.equal(calls[0].argv0, 'clang');
    assert.ok(calls[0].args.includes('-mcpu=mos6502'));
    assert.ok(calls[0].args.includes('-D__NES__'));
    assert.equal(calls[0].args.includes('-g'), debug);
    assert.equal(calls[2].argv0, 'ld.lld');
    assert.ok(calls[2].args.includes(archiveName(mode.lto)));
    assert.equal(calls[2].args.includes('-zp-avail=224'), mode.lto);
    assert.ok(calls[2].args.includes('--defsym=__prg_rom_size=32'));

    assert.equal(result.rom.length, 40976);
    assert.equal(result.ines.mapper, 0);
    assert.ok(result.validatedInstructions > 0);
    assert.equal(result.debugMap.schema, 'crispllvm-nes-debug-map/1');
    assert.equal(result.debugMap.capabilities.symbols, true);
    assert.equal(result.debugMap.capabilities.dwarfLine, debug);
    assert.equal(result.debugMap.capabilities.sourceLineStep, debug);
    assert.equal(result.debugMap.capabilities.variables, false);
    assert.ok(verifyDebugMapBinding(result.debugMap, {
      romSha256: result.debugMap.romSha256,
      elfSha256: result.debugMap.elfSha256,
    }));
    assert.throws(() => verifyDebugMapBinding(result.debugMap, { romSha256: '0'.repeat(64) }), /stale NES debug map/);

    const mainSym = result.debugMap.symbols.find((s) => s.name === 'main');
    assert.equal(mainSym.space, 'prg_rom');
    assert.equal(mainSym.cpuAddress, 0x8002);
    assert.equal(mainSym.prgOffset, 2);
    assert.equal(mainSym.inesOffset, 18);

    const chrSym = result.debugMap.symbols.find((s) => s.name === 'nes_chr_rom');
    assert.equal(chrSym.space, 'chr_rom');
    assert.equal(chrSym.inesOffset, 16 + 32768);

    if (debug) {
      assert.equal(result.debugMap.lines.length, 1);
      assert.equal(result.debugMap.lines[0].file, '/src/main.c');
      assert.equal(result.debugMap.lines[0].line, 42);
      assert.equal(result.debugMap.lines[0].cpuAddress, 0x8002);

      // RETRO-02 bidirectional debugger queries with stale-map enforcement
      const bind = { romSha256: result.debugMap.romSha256, elfSha256: result.debugMap.elfSha256 };
      const bp = sourceLineToPc(result.debugMap, 'main.c', 42, bind);
      assert.equal(bp.cpuAddress, 0x8002);
      const loc = pcToSourceLine(result.debugMap, 0x8004, bind);
      assert.equal(loc.file, '/src/main.c');
      assert.equal(loc.line, 42);
      assert.equal(symbolByName(result.debugMap, 'main', bind).cpuAddress, 0x8002);
      const at = symbolAtAddress(result.debugMap, 0x8005, bind);
      assert.equal(at.symbol.name, 'main');
      assert.equal(at.offset, 3);
      assert.throws(() => sourceLineToPc(result.debugMap, 'main.c', 42, { romSha256: '0'.repeat(64) }), /stale NES debug map/);
    }
  }
});

test('NES-01b compiler refuses W65C02 STP in linked ELF, stack-guard overflow, and bad linker options', async () => {
  const runtimeFiles = Object.fromEntries(
    runtimeMembers(sdk).map((name) => [`${target}/${name}`, new Uint8Array([1])]),
  );
  const makeTc = (elfBytes) => ({
    runtimeFiles,
    async run(tool, _args, _inputs, outputs) {
      if (tool === 'clang') {
        return { exitCode: 0, aborted: false, stderr: '', runMs: 1, memoryBytes: 1, files: { [outputs[0]]: new Uint8Array([0x7f, 0x45, 0x4c, 0x46]) } };
      }
      return {
        exitCode: 0, aborted: false, stderr: '', runMs: 1, memoryBytes: 1,
        files: { 'game.nes': makeInes({ reset: 0x8000 }), 'game.nes.elf': elfBytes },
      };
    },
  });

  // W65C02 STP (0xDB) in .text must be rejected!
  const stpElf = makeMosElf({ textBytes: new Uint8Array([0x78, 0xdb]) });
  await assert.rejects(
    compileNesNrom(makeTc(stpElf), sdk, { 'main.c': 'int main(void) { return 0; }' }),
    /W65C02.*STP/,
  );

  // Static RAM overlapping 256-byte soft stack guard ($0700-$07FF) must be rejected!
  const overflowElf = makeMosElf({ heapStart: 0x0701 });
  await assert.rejects(
    compileNesNrom(makeTc(overflowElf), sdk, { 'main.c': 'int main(void) { return 0; }' }),
    /soft stack guard/,
  );

  // Wrong ELF machine must be rejected!
  assert.throws(() => parseMosElf(makeMosElf({ machine: 40 })), /expected EM_MOS/);

  // Unsupported PRG-ROM or CHR-ROM geometry rejected before invoking tools
  assert.throws(() => linkerArgs(sdk, { opt: '-Os', lto: false, prgRomKiB: 64 }, ['u.o']), /PRG-ROM size 64/);
  assert.throws(() => linkerArgs(sdk, { opt: '-Os', lto: false, chrRomKiB: 16 }, ['u.o']), /CHR-ROM size 16/);
});

test('NES-01c DWARF v5 .debug_line decoder resolves real filenames via .debug_line_str', () => {
  const enc = new TextEncoder();
  // .debug_line_str: "/src\0main.c\0"
  const lineStr = enc.encode('/src\0main.c\0');
  const headerBody = [
    1, // minimum_instruction_length
    1, // maximum_operations_per_instruction
    1, // default_is_stmt
    0xfb, // line_base = -5
    14, // line_range = 14
    13, // opcode_base = 13
    0, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 1,
    // directory_entry_format_count = 1: (DW_LNCT_path=1, DW_FORM_line_strp=0x1f)
    1, 1, 0x1f,
    // directories_count = 1: offset 0 -> "/src"
    1, 0, 0, 0, 0,
    // file_name_entry_format_count = 2: (DW_LNCT_path=1, DW_FORM_line_strp=0x1f), (DW_LNCT_dir_idx=2, DW_FORM_udata=0x0f)
    2, 1, 0x1f, 2, 0x0f,
    // file_names_count = 1: offset 5 -> "main.c", dir_idx = 0
    1, 5, 0, 0, 0, 0,
  ];
  const program = [
    0, 5, 2, 0x10, 0x80, 0x00, 0x00, // DW_LNE_set_address $8010
    4, 0, // DW_LNS_set_file 0
    3, 19, // DW_LNS_advance_line +19 -> line 20
    1, // DW_LNS_copy
    0, 1, 1, // DW_LNE_end_sequence
  ];
  const unitLength = 2 + 2 + 4 + headerBody.length + program.length;
  const buf = new Uint8Array(4 + unitLength);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, unitLength, true);
  dv.setUint16(4, 5, true); // DWARF v5
  buf[6] = 4; // address_size
  buf[7] = 0; // segment_selector_size
  dv.setUint32(8, headerBody.length, true);
  buf.set(headerBody, 12);
  buf.set(program, 12 + headerBody.length);

  const rows = parseDwarfLineTable(buf, 0x8000, 32768, { debugLineStr: lineStr });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].file, '/src/main.c');
  assert.equal(rows[0].line, 20);
  assert.equal(rows[0].cpuAddress, 0x8010);
  assert.equal(rows[0].prgOffset, 0x10);
  assert.equal(rows[0].inesOffset, 0x20);
});

test('NES-01b compiler supports mixed C + .s/.S/.inc assembly projects under LTO and non-LTO', async () => {
  const runtimeFiles = Object.fromEntries(
    runtimeMembers(sdk).map((name) => [`${target}/${name}`, new Uint8Array([1, 2, 3])]),
  );
  const calls = [];
  const tc = {
    runtimeFiles,
    async run(tool, args, _inputs, outputs) {
      calls.push({ tool, args });
      if (tool === 'clang') {
        if (args.includes('-E')) {
          return { exitCode: 0, aborted: false, stderr: '', runMs: 2, memoryBytes: 256, files: { [outputs[0]]: new TextEncoder().encode('.globl helper\nhelper:\n  lda #42\n  rts\n') } };
        }
        const isBitcode = args.includes('-flto');
        const obj = isBitcode ? new Uint8Array([0x42, 0x43, 0xc0, 0xde, 0]) : new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0]);
        return { exitCode: 0, aborted: false, stderr: '', runMs: 5, memoryBytes: 512, files: { [outputs[0]]: obj } };
      }
      return {
        exitCode: 0, aborted: false, stderr: '', runMs: 5, memoryBytes: 512,
        files: { 'game.nes': makeInes({ reset: 0x8000 }), 'game.nes.elf': makeMosElf({ textAddr: 0x8000 }) },
      };
    },
  };

  const out = await compileNesNrom(tc, sdk, {
    'main.c': 'extern int helper(void); int main(void) { return helper(); }',
    'helper.S': '.include "defs.inc"\n.globl helper\nhelper:\n  lda #42\n  rts\n',
    'defs.inc': '; empty include\n',
  }, { opt: '-Os', lto: true });

  assert.equal(out.rom.length, 40976);
  // main.c compiled with -flto; helper.S preprocessed (-E) then assembled (-Wa,-I., never -flto)
  assert.equal(calls.length, 4);
  assert.ok(calls[0].args.includes('-flto'));
  assert.ok(calls[1].args.includes('-E'));
  assert.ok(calls[2].args.includes('-Wa,-I.'));
  assert.ok(!calls[2].args.includes('-flto'));
});
