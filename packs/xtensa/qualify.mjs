#!/usr/bin/env node
// Linux x86-64 native oracle. Only extract host tools from the vendor archive.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { loadLock, verifyFile } from '../../scripts/inputs.mjs';
import { assemble, compile, link } from './flags.mjs';
import { inspectElf } from './elf.mjs';
import { bootEsp32, loadSimulator } from './esp32.mjs';

const { compiler, oracle } = loadLock(new URL('./inputs.json', import.meta.url));
const { harness } = loadLock();
const work = mkdtempSync(join(tmpdir(), 'llvm-xtensa-'));
const output = resolve('.cache/xtensa-reference');
const bin = tool => join(work, 'esp-clang', 'bin', tool);
const options = { cwd: work, encoding: 'utf8', timeout: 30_000 };
const run = (tool, args) => execFileSync(bin(tool), args, options).trim();
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function prepare() {
  assert.equal(oracle.url, compiler.repository.slice(0, -4) + '/releases/download/' +
    compiler.tag + '/clang-' + compiler.tag + '-x86_64-linux-gnu.tar.xz');
  const name = basename(oracle.url);
  const archive = join(process.env.XTENSA_INPUTS || work, name);
  if (!process.env.XTENSA_INPUTS) {
    const res = await fetch(oracle.url, { signal: AbortSignal.timeout(300_000) });
    assert.ok(res.ok, name + ' HTTP ' + res.status);
    await pipeline(res.body, createWriteStream(archive));
  }
  const check = await verifyFile(oracle, archive);
  assert.ok(check.ok, name + ': ' + check.why);
  const tools = ['clang', 'clang-22', 'ld.lld', 'lld', 'llvm-nm', 'llvm-readelf', 'llvm-readobj'];
  execFileSync('tar', ['-xJf', resolve(archive), ...tools.map(t => 'esp-clang/bin/' + t)],
    { ...options, timeout: 180_000 });
  const clang = run('clang', ['--version']).split('\n')[0];
  const lld = run('ld.lld', ['--version']);
  assert.ok(clang.includes(compiler.tag), clang);
  assert.ok(lld.startsWith('Espressif LLD ' + compiler.tag.slice(4).split('_')[0] + ' '), lld);
  for (const file of ['main.c', 'boot.s', 'calc.c', 'esp32.ld']) {
    copyFileSync(new URL('./fixture/' + file, import.meta.url), join(work, file));
  }
  run('clang', assemble);
  return { clang, lld, bootSha256: hash(readFileSync(join(work, 'boot.o'))) };
}

// Compare our decoder with the independently shipped symbol and relocation tools.
function crossCheck({ symbols, relocations }) {
  const nm = run('llvm-nm', ['--defined-only', '--extern-only', 'program.elf']);
  for (const line of nm.split('\n')) {
    const [value, , name] = line.trim().split(/\s+/);
    assert.equal(symbols[name], parseInt(value, 16), 'llvm-nm mismatch: ' + name);
  }
  const rel = run('llvm-readelf', ['-r', 'program.elf']);
  for (const type of ['R_XTENSA_32', 'R_XTENSA_SLOT0_OP']) {
    assert.equal(rel.split(type).length - 1, relocations[type], 'llvm-readelf mismatch: ' + type);
  }
}

function refuse(tool, args, message) {
  const r = spawnSync(bin(tool), args, options);
  assert.equal(r.status, 1, r.error?.message || r.stderr);
  assert.match(r.stderr, message);
  return r.stderr.split('\n')[0];
}

function refusals() {
  const errors = { missing: refuse('ld.lld', link.filter(x => x !== 'calc.o'), /undefined symbol: calc/) };
  for (const [region, section, kib] of [['IRAM', '.text', 128], ['DRAM', '.bss', 188]]) {
    writeFileSync(join(work, 'large.s'), '.section ' + section + '\n.space ' + kib * 1024 + '\n');
    run('clang', assemble.map(x => x.replace('boot.', 'large.')));
    errors[region] = refuse('ld.lld', [...link, 'large.o'], new RegExp("region '" + region + "': overflowed"));
  }
  writeFileSync(join(work, 'invalid.c'), '#include <stdio.h>\n');
  errors.noSdk = refuse('clang', compile('invalid', '-Os'), /'stdio.h' file not found/);
  return errors;
}

try {
  mkdirSync(output, { recursive: true });
  for (const file of ['report.json', 'program.elf']) rmSync(join(output, file), { force: true });
  const board = harness['bw-board'].commit;
  assert.equal(loadLock('package-lock.json').packages['node_modules/bw-board'].resolved.split('#')[1], board);
  const Simulator = await loadSimulator();
  const tools = await prepare();
  const header = readFileSync(new URL('./fixture/calc.h', import.meta.url), 'utf8');
  const cases = [];
  for (const opt of ['-O0', '-Os', '-O2']) {
    for (const factor of [7, 8]) {
      writeFileSync(join(work, 'calc.h'), header.replace('#define FACTOR 7', '#define FACTOR ' + factor));
      for (const unit of ['main', 'calc']) run('clang', compile(unit, opt));
      run('ld.lld', link);
      const elf = readFileSync(join(work, 'program.elf'));
      const image = inspectElf(elf);
      crossCheck(image);
      const { iram, dram, symbols, relocations } = image;
      const boot = bootEsp32(Simulator, elf, symbols, factor);
      if (!cases.length) writeFileSync(join(output, 'program.elf'), elf);
      const result = { opt, factor, bytes: elf.length, sha256: hash(elf),
        iramBytes: iram.length, iramSha256: hash(iram), dramBytes: dram.length, dramSha256: hash(dram),
        symbols, relocations, ...boot };
      console.log(JSON.stringify(result));
      cases.push(result);
    }
    // A data-only edit must reach RAM without changing the code.
    assert.equal(cases.at(-2).iramSha256, cases.at(-1).iramSha256);
    assert.notEqual(cases.at(-2).dramSha256, cases.at(-1).dramSha256);
  }
  const errors = refusals();
  console.log(errors);
  const report = { pass: true, chip: 'esp32', abi: 'windowed', compiler, oracle, tools,
    board, engine: harness['labwired-wasm'].source, cases, errors };
  writeFileSync(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
} finally {
  rmSync(work, { recursive: true, force: true });
}
