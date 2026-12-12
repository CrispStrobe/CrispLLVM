#!/usr/bin/env node
// Linux x86-64 reference. All tools and runtime sources are verified before use.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { loadLock, sha256File, verifyFile } from '../../scripts/inputs.mjs';
import { compileZ80, runtimeMembers, target } from './compiler.mjs';
import { readZ80Image } from './image.mjs';
import { bootBench } from './bench.mjs';
import { bootCpm } from './cpm.mjs';

const { compiler, oracle, builtins } = loadLock(new URL('./inputs.json', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'llvm-z80-'));
const reportPath = resolve('.cache/z80-reference.json');
const runtime = resolve('.cache/z80-runtime');
const top = basename(oracle.url, '.tar.xz');
const bin = name => join(work, top, 'bin', name);
const cwd = { cwd: work, encoding: 'utf8', timeout: 30_000 };
const run = (tool, ...args) => execFileSync(bin(tool), args, cwd).trim();
const clang = ['--no-default-config', '--target=z80'];
const benchLink = ['-T', 'bench.ld', 'boot.o', 'main.o', 'calc.o', 'helpers.a'];
const cpmLink = ['-T', 'cpm.ld', 'cpm-start.o', 'cpm.o', 'calc.o', 'helpers.a'];
const helpers = Object.keys(builtins.files).filter(name => name.endsWith('.asm'));

async function obtain(entry) {
  const name = basename(entry.url);
  const dest = join(work, name);
  if (process.env.Z80_INPUTS) {
    copyFileSync(join(process.env.Z80_INPUTS, name), dest);
  } else {
    const res = await fetch(entry.url, { signal: AbortSignal.timeout(180_000) });
    if (!res.ok) throw new Error(name + ' HTTP ' + res.status);
    await pipeline(res.body, createWriteStream(dest));
  }
  const verified = await verifyFile(entry, dest);
  assert.ok(verified.ok, name + ': ' + verified.why);
}

async function prepare() {
  assert.ok(builtins.base.includes('/' + compiler.commit + '/'));
  assert.ok(oracle.url.includes('/' + compiler.tag + '/'));
  await obtain(oracle);
  for (const [file, digest] of Object.entries(builtins.files)) {
    await obtain({ url: builtins.base + file, ...digest });
  }
  const paths = ['bin/clang', 'bin/clang-23', 'bin/llvm-ar', 'bin/ld.lld', 'bin/lld',
    'bin/llvm-mc', 'bin/llvm-nm', 'bin/llvm-objcopy', 'lib/z80/z80_rt.a'];
  execFileSync('tar', ['-xJf', basename(oracle.url), ...paths.map(p => top + '/' + p)], { ...cwd, timeout: 120_000 });
  const version = run('clang', ...clang, '--version').split('\n')[0];
  assert.ok(version.includes(compiler.commit), version);
  const listing = spawnSync(bin('clang'), [...clang, '--print-supported-cpus'], cwd);
  assert.equal(listing.status, 0, listing.stderr);
  const cpus = [...(listing.stdout + listing.stderr).matchAll(/^[ \t]+([\w-]+)$/gm)].map(m => m[1]);
  assert.deepEqual(cpus, compiler.reportedCPUs);
  const objects = [];
  for (const file of helpers) {
    assert.ok(readFileSync(join(work, file), 'utf8').startsWith('; SPDX-License-Identifier: ' + builtins.license));
    const obj = basename(file, '.asm') + '.o';
    run('llvm-mc', '-triple=z80', '-filetype=obj', file, '-o', obj);
    const ref = execFileSync(bin('llvm-ar'), ['p', top + '/lib/z80/z80_rt.a', obj], { ...cwd, encoding: null });
    assert.deepEqual(readFileSync(join(work, obj)), ref, 'reference object mismatch for ' + obj);
    objects.push(obj);
  }
  run('llvm-ar', 'rcsD', 'helpers.a', ...objects);
  for (const file of ['main.c', 'calc.c', 'calc.h', 'boot.s', 'bench.ld', 'cpm.s', 'cpm.c', 'cpm.ld']) {
    copyFileSync(new URL('./fixture/' + file, import.meta.url), join(work, file));
  }
  run('llvm-mc', '-triple=z80', '-filetype=obj', 'boot.s', '-o', 'boot.o');
  run('llvm-mc', '-triple=z80', '-filetype=obj', 'cpm.s', '-o', 'cpm-start.o');
  return { version, cpus, objects };
}

function symbols(elf) {
  const syms = new Map();
  for (const line of run('llvm-nm', elf).split('\n')) {
    const m = /^([0-9a-f]+)\s+\S\s+(\S+)$/i.exec(line);
    if (m) syms.set(m[2], parseInt(m[1], 16));
  }
  return name => {
    assert.ok(syms.has(name), 'missing ELF symbol ' + name);
    return syms.get(name);
  };
}

function compile(opt, factor, header) {
  writeFileSync(join(work, 'calc.h'), header.replace('#define FACTOR 7', '#define FACTOR ' + factor));
  for (const unit of ['main', 'calc', 'cpm']) {
    run('clang', ...clang, opt, '-std=c11', '-ffreestanding', '-nostdinc', '-Wall', '-Wextra', '-Werror',
      '-c', unit + '.c', '-o', unit + '.o');
  }
}

function linkImage(link, entry, output) {
  // Invoke LLD directly so the driver's flat 64 KiB Z80 script is never added.
  const path = output + '.elf';
  run('ld.lld', ...link, '-o', path);
  const elf = readFileSync(join(work, path));
  assert.equal(elf.subarray(0, 6).toString('hex'), '7f454c460101'); // ELF32, little endian
  assert.equal(elf.readUInt16LE(16), 2); // ET_EXEC
  assert.equal(elf.readUInt16LE(18), 220); // EM_Z80
  assert.equal(elf.readUInt32LE(24), entry);
  run('llvm-objcopy', '-O', 'binary', path, output);
  const addr = symbols(path);
  assert.equal(addr('_start'), entry);
  return { addr, bytes: readFileSync(join(work, output)) };
}

// Run the exact project driver with the native tools as a second path.
// Each invocation has a fresh directory with only its declared input files,
// matching the isolated filesystem the Emscripten host gives the driver.
async function checkProject(profile, opt, output, addr) {
  const runtimeFiles = Object.fromEntries(runtimeMembers.map(name =>
    [target + '/' + name, readFileSync(join(work, name))]));
  const tc = {
    runtimeFiles,
    run(tool, args, inputs, [path], { argv0 }) {
      assert.equal(argv0, tool === 'lld' ? 'ld.lld' : 'clang');
      const dir = mkdtempSync(join(work, 'project-'));
      for (const [name, data] of Object.entries(inputs)) writeFileSync(join(dir, name), data);
      execFileSync(bin(argv0), args, { ...cwd, cwd: dir });
      return { exitCode: 0, files: { [path]: readFileSync(join(dir, path)) } };
    },
  };
  const files = ['calc.h', 'calc.c', profile === 'bench' ? 'main.c' : 'cpm.c'];
  const sources = Object.fromEntries(files.map(name => [name, readFileSync(join(work, name), 'utf8')]));
  const { elf } = await compileZ80(tc, sources, { profile, opt });
  const { bytes, symbols } = readZ80Image(elf, profile);
  assert.deepEqual(Buffer.from(bytes), output, profile + ' differs from native llvm-objcopy');
  const names = profile === 'bench'
    ? ['_start', '_calc', '_boot', '_halt', '___divhi3', '___udivhi3', '___mulhi3', '_scale', '_count',
      '__data_load', '__data_start', '__data_size', '__bss_start', '__bss_size']
    : ['_start', '_calc', '_result', '_scale', '_putch', '_exit', '__bss_start', '__bss_size'];
  for (const name of names) assert.equal(symbols[name], addr(name), name + ' differs from llvm-nm');
  return Object.fromEntries(names.map(name => [name, addr(name)]));
}

async function qualifyBench(opt, factor) {
  const { addr, bytes: rom } = linkImage(benchLink, 0, 'bench.bin');
  const symbols = await checkProject('bench', opt, rom, addr);
  const romPath = join(work, 'bench.bin');
  assert.equal(addr('__data_load') + addr('__data_size'), rom.length);
  assert.equal(addr('__data_start'), 0x8000);
  assert.ok(addr('__bss_start') >= 0x8000 + addr('__data_size'));
  assert.ok(addr('__bss_start') + addr('__bss_size') <= 0xfb00);
  const watch = { calc: addr('_calc'), div: addr('___divhi3'), udiv: addr('___udivhi3'), mul: addr('___mulhi3') };
  const { ram, ...boot } = bootBench(rom, { watch });
  const view = new DataView(ram.buffer, ram.byteOffset, ram.byteLength);
  assert.equal(boot.reset, addr('_boot'));
  assert.equal(boot.halt, addr('_halt'));
  assert.equal(boot.reads, 1);
  assert.equal(boot.result, 6 * factor);
  assert.equal(boot.latch, boot.result);
  assert.equal(view.getInt16(addr('_scale') - 0x8000, true), -factor);
  const vectors = view.getInt16(addr('_count') - 0x8000, true);
  assert.equal(vectors, 10);
  assert.deepEqual(boot.entries, { calc: 11, div: 11, udiv: 11, mul: 11 });
  assert.ok(boot.stackLow < boot.stackFinal);
  const result = { opt, factor, symbols, bytes: rom.length, sha256: await sha256File(romPath), vectors, ...boot };
  console.log(JSON.stringify(result));
  return result;
}

async function qualifyCpm(opt, factor) {
  const { addr, bytes: com } = linkImage(cpmLink, 0x100, 'probe.com');
  const symbols = await checkProject('cpm', opt, com, addr);
  const bss = addr('_result');
  assert.equal(bss, addr('__bss_start'));
  assert.ok(bss >= 0x100 + Math.ceil(com.length / 128) * 128);
  assert.ok(bss + addr('__bss_size') <= 0xdf00);
  assert.equal(com.readInt16LE(addr('_scale') - 0x100), -factor);
  const runs = bootCpm(com, ['6', '7', '0', '1'], { bss, calc: addr('_calc') });
  const expected = [
    [6 * factor, 6 * factor + '\r\n', 1, 6 * factor],
    [5 * factor, 5 * factor + '\r\n', 1, 5 * factor],
    [0xffff, '?', 0, 0], // Reject zero before division.
    [0xfffe, '!', 1, (37 * factor) & 255], // Outside this fixture's two-digit display.
  ];
  let before = 0xa5;
  for (const [i, r] of runs.entries()) {
    assert.equal(r.bssBefore, before);
    assert.deepEqual([r.result, r.output, r.calls, r.bssAfter], expected[i]);
    before = r.bssAfter;
  }
  const result = { opt, factor, symbols, bytes: com.length, sha256: await sha256File(join(work, 'probe.com')), runs };
  console.log(JSON.stringify(result));
  return result;
}

function overflow(link, region, section, size = 32768) {
  writeFileSync(join(work, 'overflow.s'), '.section ' + section + '\n.fill ' + size + '\n');
  run('llvm-mc', '-triple=z80', '-filetype=obj', 'overflow.s', '-o', 'overflow.o');
  const result = spawnSync(bin('ld.lld'), [...link, 'overflow.o', '-o', 'overflow.elf'], cwd);
  assert.equal(result.status, 1, result.error?.message);
  assert.match(result.stderr, new RegExp("region '" + region + "': overflowed"));
  return region;
}

try {
  mkdirSync('.cache', { recursive: true });
  rmSync(reportPath, { force: true });
  rmSync(runtime, { recursive: true, force: true });
  const board = loadLock().harness['bw-board'].commit;
  assert.equal(loadLock('package-lock.json').packages['node_modules/bw-board'].resolved.split('#')[1], board);
  const tools = await prepare();
  console.log(tools.version);
  const header = readFileSync(join(work, 'calc.h'), 'utf8');
  const cases = [];
  const cpm = [];
  for (const opt of ['-O0', '-Os', '-O2']) {
    for (const factor of [7, 8]) {
      compile(opt, factor, header);
      cases.push(await qualifyBench(opt, factor));
      cpm.push(await qualifyCpm(opt, factor));
    }
  }
  const refusals = [
    overflow(benchLink, 'RAM', '.bss,"aw",@nobits'),
    overflow(benchLink, 'ROM', '.text,"ax",@progbits'),
    overflow(cpmLink, 'TPA', '.bss,"aw",@nobits', 0xde00),
  ];
  // Publish only freshly assembled code and the two reviewed linker scripts.
  // The native tools and CP/M test machine files never enter this directory.
  mkdirSync(runtime);
  const runtimeHashes = {};
  for (const file of runtimeMembers) {
    copyFileSync(join(work, file), join(runtime, file));
    runtimeHashes[file] = await sha256File(join(runtime, file));
  }
  const report = { schema: 'crispllvm-z80-native/2', runtimeHashes, projectMatches: cases.length + cpm.length, ...tools, oracle: oracle.sha256,
    board, cases, cpm, refusals, pass: true };
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
} finally {
  rmSync(work, { recursive: true, force: true });
}
