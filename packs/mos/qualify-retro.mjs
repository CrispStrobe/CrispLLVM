#!/usr/bin/env node
// Live Wasm + optional bw-board emulator qualifier for all 6 Brickwright 6502
// retro profiles (c64, kim1, kim1-expanded, electron, bbc-b, bbc-master) reusing
// the published LLVM-MOS Wasm Clang/LLD binary (mos-v0.1.1).
//
// Usage:
//   node packs/mos/qualify-retro.mjs --pack <unpacked-mos-pack-dir> [--bw-board <bw-board-dir>] [--out <receipt.json>]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadPackage } from '../../packages/core/package-loader.mjs';
import {
  MOS_RETRO_PROFILES,
  buildAcornInf,
  buildC64Prg,
  decodeIntelHex,
  encodeIntelHex,
  encodeKim1Papertape,
  mosRetroFlags,
  parseAtari2600Rom,
  parseC64Prg,
} from './extensions.mjs';
import { parseMosElf } from './nes/debug.mjs';

const HERE = new URL('./', import.meta.url);

function parseArgs(argv) {
  const opts = { pack: null, bwBoard: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--pack') opts.pack = resolve(argv[++i]);
    else if (argv[i] === '--bw-board') opts.bwBoard = resolve(argv[++i]);
    else if (argv[i] === '--out') opts.out = resolve(argv[++i]);
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (!opts.pack) throw new Error('usage: qualify-retro.mjs --pack <dir> [--bw-board <dir>] [--out <file>]');
  return opts;
}

function extractFlatImage(elfBytes, baseAddr, fixedSize = null) {
  const parsed = parseMosElf(elfBytes);
  // Use ELF program headers (PT_LOAD p_paddr) so LMA != VMA (e.g. Atari 2600 .data in ROM) lands at its ROM address.
  const v = new DataView(elfBytes.buffer, elfBytes.byteOffset, elfBytes.byteLength);
  const phoff = v.getUint32(28, true);
  const phentsize = v.getUint16(42, true);
  const phnum = v.getUint16(44, true);
  let maxEnd = baseAddr;
  const segs = [];
  for (let i = 0; i < phnum; i++) {
    const off = phoff + i * phentsize;
    const pType = v.getUint32(off, true);
    const pOffset = v.getUint32(off + 4, true);
    const pPaddr = v.getUint32(off + 12, true);
    const pFilesz = v.getUint32(off + 16, true);
    if (pType === 1 && pFilesz > 0) {
      segs.push({ pPaddr, data: elfBytes.subarray(pOffset, pOffset + pFilesz) });
      maxEnd = Math.max(maxEnd, pPaddr + pFilesz);
    }
  }
  const image = new Uint8Array(fixedSize ?? (maxEnd - baseAddr));
  for (const s of segs) image.set(s.data, s.pPaddr - baseAddr);
  return { image, symbols: parsed.symbols };
}

function makeMainC(profileId) {
  if (profileId === 'atari2600') {
    return `
extern void a2600_colubk(unsigned char color);
static unsigned char init_val = 40;
static unsigned char bss_val;
unsigned char main(void) {
  a2600_colubk(0x84);
  bss_val += 2;
  return init_val + bss_val;
}
`;
  }
  const fn = (profileId === 'c64' || profileId === 'vic20')
    ? 'c64_chrout'
    : profileId.startsWith('kim1')
      ? 'kim1_outch'
      : profileId === 'apple2'
        ? 'apple2_cout'
        : 'acorn_oswrch';
  return `
extern void ${fn}(unsigned char ch);
static unsigned char init_val = 40;
static unsigned char bss_val;
unsigned char main(void) {
  ${fn}('O');
  ${fn}('K');
  ${fn}('\\n');
  bss_val += 2;
  return init_val + bss_val;
}
`;
}

function emulate6502(profileId, spec, image, { NMOS6502, M6502Machine, EATER6502 }) {
  const mem = new Uint8Array(65536).fill(0xa5);
  mem.set(image, spec.loadAddress);

  if (profileId === 'atari2600') {
    let colubk = -1;
    const resetVec = mem[0xfffc] | (mem[0xfffd] << 8);
    const haltVec = mem[0xfffe] | (mem[0xffff] << 8);
    const cpu = new NMOS6502({
      read: (addr) => {
        const a = addr & 0x1fff; // 6507 13-bit address bus
        if (a >= 0x1000) return mem[0xf000 + (a - 0x1000)];
        if (a < 0x0200) return mem[a & 0xff]; // RIOT RAM mirrored in page 0/1
        return 0;
      },
      write: (addr, val) => {
        const a = addr & 0x1fff;
        if (a === 0x09) colubk = val & 0xff; // TIA COLUBK
        else if (a >= 0x80 && a <= 0x1ff) mem[a & 0xff] = val & 0xff;
      },
    });
    cpu.pc = resetVec;
    cpu.s = 0xff;
    let cycles = 0;
    for (let step = 0; step < 50_000; step++) {
      if (cpu.pc === haltVec) { cycles = cpu.cycles ?? step; break; }
      cpu.step();
    }
    return { serial: '', resultA: cpu.a, colubk, cycles };
  }

  const outVec = spec.firmwareVectors.chrout ?? spec.firmwareVectors.outch ?? spec.firmwareVectors.cout ?? spec.firmwareVectors.oswrch;
  const haltAddr = spec.firmwareVectors.monitorStart ?? 0xfff0;
  mem[outVec] = 0x60; // RTS
  mem[haltAddr] = 0x00; // BRK sentinel

  const retAddr = haltAddr - 1;
  mem[0x01ff] = (retAddr >> 8) & 0xff;
  mem[0x01fe] = retAddr & 0xff;

  let serial = '';
  let cycles = 0;
  let resultA = 0;

  if (spec.cpu === 'mosw65c02') {
    const machine = new M6502Machine(EATER6502);
    machine.mem.set(mem);
    machine.cpu.pc = spec.loadAddress;
    machine.cpu.s = 0xfd;
    for (let step = 0; step < 50_000; step++) {
      if (machine.cpu.pc === outVec) serial += String.fromCharCode(machine.cpu.a);
      if (machine.cpu.pc === haltAddr) {
        resultA = machine.cpu.a;
        cycles = machine.cycles;
        break;
      }
      machine.step();
    }
    for (let a = 0; a < 0x70; a++) assert.equal(machine.mem[a], 0xa5, `${profileId} clobbered ZP $${a.toString(16)}`);
    for (let a = 0x90; a <= 0xff; a++) assert.equal(machine.mem[a], 0xa5, `${profileId} clobbered ZP $${a.toString(16)}`);
  } else {
    const cpu = new NMOS6502({
      read: (addr) => mem[addr & 0xffff],
      write: (addr, val) => { mem[addr & 0xffff] = val & 0xff; },
    });
    cpu.pc = spec.loadAddress;
    cpu.s = 0xfd;
    for (let step = 0; step < 50_000; step++) {
      if (cpu.pc === outVec) {
        const ch = profileId === 'apple2' ? (cpu.a & 0x7f) : cpu.a;
        serial += String.fromCharCode(ch);
      }
      if (cpu.pc === haltAddr) {
        resultA = cpu.a;
        cycles = cpu.cycles ?? step;
        break;
      }
      cpu.step();
    }
    if (profileId === 'c64' || profileId === 'vic20') {
      for (let a = 0x90; a <= 0xff; a++) assert.equal(mem[a], 0xa5, `${profileId} clobbered KERNAL ZP $${a.toString(16)}`);
    } else if (profileId.startsWith('kim1')) {
      for (let a = 0xef; a <= 0xff; a++) assert.equal(mem[a], 0xa5, `${profileId} clobbered monitor ZP $${a.toString(16)}`);
    } else if (profileId === 'apple2') {
      for (let a = 0; a < 0x60; a++) assert.equal(mem[a], 0xa5, `apple2 clobbered Monitor ZP $${a.toString(16)}`);
      for (let a = 0x80; a <= 0xff; a++) assert.equal(mem[a], 0xa5, `apple2 clobbered Monitor ZP $${a.toString(16)}`);
    } else {
      for (let a = 0; a < 0x70; a++) assert.equal(mem[a], 0xa5, `${profileId} clobbered Acorn ZP $${a.toString(16)}`);
      for (let a = 0x90; a <= 0xff; a++) assert.equal(mem[a], 0xa5, `${profileId} clobbered Acorn ZP $${a.toString(16)}`);
    }
  }
  return { serial, resultA, cycles };
}

const opts = parseArgs(process.argv.slice(2));
const manifest = JSON.parse(readFileSync(`${opts.pack}/manifest.json`, 'utf8'));
const tools = await loadPackage(manifest, {
  readBytes: async (p) => new Uint8Array(readFileSync(`${opts.pack}/${p}`)),
  importFactory: async (p) => import(pathToFileURL(`${opts.pack}/${p}`).href),
});

let emu = null;
if (opts.bwBoard) {
  const nmosMod = await import(pathToFileURL(`${opts.bwBoard}/src/nmos6502.js`).href);
  const m6502Mod = await import(pathToFileURL(`${opts.bwBoard}/src/m6502-machine.js`).href);
  emu = {
    NMOS6502: nmosMod.NMOS6502 ?? nmosMod.default,
    M6502Machine: m6502Mod.M6502Machine,
    EATER6502: m6502Mod.EATER6502,
  };
}

const results = [];
for (const [id, spec] of Object.entries(MOS_RETRO_PROFILES)) {
  const flags = mosRetroFlags(id, { opt: '-Os', lto: false });
  const crt0Src = readFileSync(new URL(spec.startup, HERE), 'utf8');
  const ldSrc = readFileSync(new URL(spec.linkerScript, HERE), 'utf8');
  const mainSrc = makeMainC(id);

  const rPre = await tools.run('clang', [
    '--no-default-config', `--target=${spec.triple}`, `-mcpu=${spec.cpu}`, '-E', 'crt0.S', '-o', 'crt0.s',
  ], { 'crt0.S': crt0Src }, ['crt0.s'], { argv0: 'clang' });
  assert.equal(rPre.exitCode, 0, `${id} crt0 -E failed: ${rPre.stderr}`);

  const rAsm = await tools.run('clang', [
    '--no-default-config', `--target=${spec.triple}`, `-mcpu=${spec.cpu}`, '-c', 'crt0.s', '-o', 'crt0.o',
  ], { 'crt0.s': rPre.files['crt0.s'] }, ['crt0.o'], { argv0: 'clang' });
  assert.equal(rAsm.exitCode, 0, `${id} crt0 -c failed: ${rAsm.stderr}`);

  const rCc = await tools.run('clang', flags.compile('main.c', 'main.o'), { 'main.c': mainSrc }, ['main.o'], { argv0: 'clang' });
  assert.equal(rCc.exitCode, 0, `${id} main.c failed: ${rCc.stderr}`);

  const rLd = await tools.run('lld', flags.linkObjects(['main.o'], `${id}.elf`), {
    'crt0.o': rAsm.files['crt0.o'],
    'main.o': rCc.files['main.o'],
    'link.ld': ldSrc,
  }, [`${id}.elf`], { argv0: 'ld.lld' });
  assert.equal(rLd.exitCode, 0, `${id} lld failed: ${rLd.stderr}`);

  const { image } = extractFlatImage(rLd.files[`${id}.elf`], spec.loadAddress, spec.romSize ?? null);
  assert.ok(image.length > 0, `${id} produced empty image`);

  if (id === 'c64' || id === 'vic20') {
    const parsed = parseC64Prg(buildC64Prg(image, { loadAddress: spec.prgLoadAddress }));
    assert.equal(parsed.loadAddress, spec.prgLoadAddress);
    assert.equal(parsed.sysEntry, spec.loadAddress);
  } else if (id === 'atari2600') {
    assert.equal(parseAtari2600Rom(image).romBytes, 0x1000);
  } else if (id.startsWith('kim1')) {
    assert.deepEqual(decodeIntelHex(encodeIntelHex(image, spec.loadAddress)).bytes, image);
    assert.ok(encodeKim1Papertape(image, spec.loadAddress).startsWith(';'));
  } else if (id !== 'apple2') {
    assert.ok(buildAcornInf({ name: 'DEMO', loadAddress: spec.loadAddress, length: image.length }).startsWith('$.DEMO 001900'));
  }

  let emulated = null;
  if (emu) {
    const run = emulate6502(id, spec, image, emu);
    if (id === 'atari2600') {
      assert.equal(run.colubk, 0x84, 'atari2600 COLUBK mismatch');
      assert.equal(run.resultA, 42, 'atari2600 return mismatch');
    } else {
      assert.equal(run.serial, 'OK\n', `${id} serial mismatch`);
      assert.equal(run.resultA, 42, `${id} return mismatch`);
    }
    emulated = run;
  }
  results.push({ profileId: id, bytes: image.length, loadAddress: spec.loadAddress, emulated });
  console.log(`PASS [mos-retro ${id}]: ${image.length} bytes @ $${spec.loadAddress.toString(16)}` +
    (emulated ? `, serial=${JSON.stringify(emulated.serial)}, A=${emulated.resultA}, cycles=${emulated.cycles}` : ''));
}

const receipt = { schema: 'crispllvm-mos-retro-qualify/1', packName: manifest.name, packVersion: manifest.version, profiles: results };
if (opts.out) writeFileSync(opts.out, JSON.stringify(receipt, null, 2) + '\n');
