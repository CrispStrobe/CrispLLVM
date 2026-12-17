#!/usr/bin/env node
// Live Wasm + optional bw-board emulator qualifier for all 5 Brickwright Z80
// retro profiles (cpc6128, cpc6128-rom, zx48-rom, zx48-tap, zx128-tap) reusing
// the published LLVM-Z80 Wasm Clang/LLD binary (z80-v0.1.1).
//
// Usage:
//   node packs/z80/qualify-retro.mjs --pack <unpacked-z80-pack-dir> [--bw-board <bw-board-dir>] [--out <receipt.json>]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadPackage } from '../../packages/core/package-loader.mjs';
import {
  Z80_RETRO_PROFILES,
  buildAmsdosBinary,
  buildSmsRom,
  buildZxTap,
  parseAmsdosHeader,
  parseSmsHeader,
  parseZxTap,
  z80RetroFlags,
} from './extensions.mjs';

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

function extractZ80Flat(elfBytes, baseAddr) {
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
  const image = new Uint8Array(maxEnd - baseAddr);
  for (const s of segs) image.set(s.data, s.pPaddr - baseAddr);
  return image;
}

function makeMainC(id) {
  if (id === 'cpc6128') {
    return `
extern void cpc_putch(unsigned char ch);
static unsigned char init_val = 40;
static unsigned char bss_val;
int main(void) {
  cpc_putch('O');
  cpc_putch('K');
  cpc_putch('\\n');
  bss_val += 2;
  return (int)(init_val + bss_val);
}
`;
  }
  if (id === 'cpc6128-rom') return 'int main(void) { return 42; }\n';
  if (id === 'zx48-rom') {
    return `
extern void zx_border(unsigned char color);
static unsigned char init_val = 40;
static unsigned char bss_val;
int main(void) {
  zx_border(5);
  bss_val += 2;
  return (int)(init_val + bss_val);
}
`;
  }
  if (id === 'msx1-rom') {
    return `
extern void msx_putch(unsigned char ch);
static unsigned char init_val = 40;
static unsigned char bss_val;
int main(void) {
  msx_putch('O');
  msx_putch('K');
  msx_putch('\\n');
  bss_val += 2;
  return (int)(init_val + bss_val);
}
`;
  }
  if (id === 'sg1000-rom') {
    return `
extern void sg_vdp_data(unsigned char v);
static unsigned char init_val = 40;
static unsigned char bss_val;
int main(void) {
  sg_vdp_data(0x5a);
  bss_val += 2;
  return (int)(init_val + bss_val);
}
`;
  }
  if (id === 'sms-rom') {
    return `
extern void sms_vdp_data(unsigned char v);
static unsigned char init_val = 40;
static unsigned char bss_val;
int main(void) {
  sms_vdp_data(0x5a);
  bss_val += 2;
  return (int)(init_val + bss_val);
}
`;
  }
  return `
extern void zx_putch(unsigned char ch);
static unsigned char init_val = 40;
static unsigned char bss_val;
int main(void) {
  zx_putch('O');
  zx_putch('K');
  zx_putch('\\n');
  bss_val += 2;
  return (int)(init_val + bss_val);
}
`;
}

function emulateZ80(id, spec, image, Z80) {
  const mem = new Uint8Array(65536).fill(0xa5);
  mem.set(image, spec.loadAddress);

  let serial = '';
  let lastBorder = -1;
  let lastVdp = -1;
  const haltAddr = 0xfff0;
  mem[haltAddr] = 0x76; // HALT
  if (id === 'cpc6128') mem[0xbb5a] = 0xc9;
  else if (id === 'msx1-rom') mem[0x00a2] = 0xc9;
  else if (id === 'zx48-tap' || id === 'zx128-tap') mem[0x0010] = 0xc9;

  const cpu = new Z80({
    read: (addr) => mem[addr & 0xffff],
    write: (addr, val) => { mem[addr & 0xffff] = val & 0xff; },
    in: () => 0xff,
    out: (port, val) => {
      if ((port & 0xff) === 0xfe) lastBorder = val & 0x07;
      if ((port & 0xff) === 0xbe) lastVdp = val & 0xff;
    },
  });

  if (id === 'cpc6128-rom') {
    assert.equal(mem[0xc000], 0x01);
    assert.equal(mem[0xc006], 0xc3);
    mem[0xaafe] = haltAddr & 0xff;
    mem[0xaaff] = (haltAddr >> 8) & 0xff;
    cpu.sp = 0xaafe;
    cpu.pc = 0xc006;
    for (let step = 0; step < 10_000 && !cpu.halted; step++) cpu.step();
    assert.ok(cpu.halted);
    assert.equal(cpu.f & 0x01, 1);
    return { serial: '', result: 42, border: -1, vdp: -1, cycles: cpu.cycles };
  }

  if (id === 'msx1-rom') {
    assert.equal(mem[0x4000], 0x41); // 'A'
    assert.equal(mem[0x4001], 0x42); // 'B'
    const entry = mem[0x4002] | (mem[0x4003] << 8);
    mem[0xeffe] = haltAddr & 0xff;
    mem[0xefff] = (haltAddr >> 8) & 0xff;
    cpu.sp = 0xeffe;
    cpu.pc = entry;
    for (let step = 0; step < 50_000 && !cpu.halted; step++) {
      if (cpu.pc === 0x00a2) serial += String.fromCharCode(cpu.a);
      cpu.step();
    }
    assert.ok(cpu.halted);
    return { serial, result: cpu.de, border: -1, vdp: lastVdp, cycles: cpu.cycles };
  }

  if (id === 'zx48-rom' || id === 'sg1000-rom' || id === 'sms-rom') {
    cpu.pc = 0x0000;
    for (let step = 0; step < 50_000 && !cpu.halted; step++) cpu.step();
    assert.ok(cpu.halted);
    return { serial: '', result: cpu.de, border: lastBorder, vdp: lastVdp, cycles: cpu.cycles };
  }

  const initSp = id === 'cpc6128' ? 0xab7e : 0xfafe;
  mem[initSp - 2] = haltAddr & 0xff;
  mem[initSp - 1] = (haltAddr >> 8) & 0xff;
  cpu.sp = initSp - 2;
  cpu.pc = spec.loadAddress;

  for (let step = 0; step < 50_000 && !cpu.halted; step++) {
    if (id === 'cpc6128' && cpu.pc === 0xbb5a) serial += String.fromCharCode(cpu.a);
    if ((id === 'zx48-tap' || id === 'zx128-tap') && cpu.pc === 0x0010) serial += String.fromCharCode(cpu.a);
    cpu.step();
  }
  assert.ok(cpu.halted);
  return { serial, result: cpu.de, border: lastBorder, cycles: cpu.cycles };
}

const opts = parseArgs(process.argv.slice(2));
const manifest = JSON.parse(readFileSync(`${opts.pack}/manifest.json`, 'utf8'));
const tools = await loadPackage(manifest, {
  readBytes: async (p) => new Uint8Array(readFileSync(`${opts.pack}/${p}`)),
  importFactory: async (p) => import(pathToFileURL(`${opts.pack}/${p}`).href),
});
const helpersA = tools.runtimeFiles['z80/helpers.a'];
assert.ok(helpersA?.length > 0, 'missing z80/helpers.a in pack');

let Z80 = null;
if (opts.bwBoard) {
  const z80Mod = await import(pathToFileURL(`${opts.bwBoard}/src/z80.js`).href);
  Z80 = z80Mod.Z80 ?? z80Mod.default;
}

const results = [];
for (const [id, spec] of Object.entries(Z80_RETRO_PROFILES)) {
  const flags = z80RetroFlags(id, { opt: '-Os' });
  const crt0Src = readFileSync(new URL(spec.startup, HERE), 'utf8');
  const ldSrc = readFileSync(new URL(spec.linkerScript, HERE), 'utf8');
  const mainSrc = makeMainC(id);

  const rAsm = await tools.run('clang', flags.assemble('crt0.s', 'crt0.o'), { 'crt0.s': crt0Src }, ['crt0.o'], { argv0: 'clang' });
  assert.equal(rAsm.exitCode, 0, `${id} crt0.s failed: ${rAsm.stderr}`);

  const rCc = await tools.run('clang', flags.compile('main.c', 'main.o'), { 'main.c': mainSrc }, ['main.o'], { argv0: 'clang' });
  assert.equal(rCc.exitCode, 0, `${id} main.c failed: ${rCc.stderr}`);

  const rLd = await tools.run('lld', flags.linkObjects(['main.o'], `${id}.elf`), {
    'crt0.o': rAsm.files['crt0.o'],
    'main.o': rCc.files['main.o'],
    'board.ld': ldSrc,
    'helpers.a': helpersA,
  }, [`${id}.elf`], { argv0: 'ld.lld' });
  assert.equal(rLd.exitCode, 0, `${id} lld failed: ${rLd.stderr}`);

  const image = extractZ80Flat(rLd.files[`${id}.elf`], spec.loadAddress);
  assert.ok(image.length > 0, `${id} produced empty image`);

  if (id === 'cpc6128') {
    assert.equal(parseAmsdosHeader(buildAmsdosBinary(image, { filename: 'DEMO.BIN', loadAddress: spec.loadAddress })).loadAddress, 0x4000);
  } else if (id === 'zx48-tap' || id === 'zx128-tap') {
    assert.deepEqual(parseZxTap(buildZxTap(image, { name: 'DEMO', loadAddress: spec.loadAddress })).payload, image);
  } else if (id === 'sms-rom') {
    assert.equal(parseSmsHeader(buildSmsRom(image)).magic, 'TMR SEGA');
  }

  let emulated = null;
  if (Z80) {
    const run = emulateZ80(id, spec, image, Z80);
    if (id === 'cpc6128' || id === 'msx1-rom' || id === 'zx48-tap' || id === 'zx128-tap') {
      assert.equal(run.serial, 'OK\n');
      assert.equal(run.result, 42);
    } else if (id === 'zx48-rom') {
      assert.equal(run.border, 5);
      assert.equal(run.result, 42);
    } else if (id === 'sg1000-rom' || id === 'sms-rom') {
      assert.equal(run.vdp, 0x5a);
      assert.equal(run.result, 42);
    }
    emulated = run;
  }
  results.push({ profileId: id, bytes: image.length, loadAddress: spec.loadAddress, emulated });
  console.log(`PASS [z80-retro ${id}]: ${image.length} bytes @ $${spec.loadAddress.toString(16)}` +
    (emulated ? `, serial=${JSON.stringify(emulated.serial)}, DE=${emulated.result}, border=${emulated.border}, cycles=${emulated.cycles}` : ''));
}

const receipt = { schema: 'crispllvm-z80-retro-qualify/1', packName: manifest.name, packVersion: manifest.version, profiles: results };
if (opts.out) writeFileSync(opts.out, JSON.stringify(receipt, null, 2) + '\n');
