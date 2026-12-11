#!/usr/bin/env node
// LLVM-09 native oracle. Run from the repository root on Linux x86-64.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { sha256File, verifyFile, verifyGit, loadLock } from '../../scripts/inputs.mjs';
import { bootEater } from './eater.mjs';

const lock = loadLock(new URL('./inputs.json', import.meta.url));
const { compiler, oracle, sdk } = lock;
const work = mkdtempSync(join(tmpdir(), 'mos-eater-'));
const reportPath = resolve('.cache/mos-reference.json');
mkdirSync('.cache', { recursive: true });
rmSync(reportPath, { force: true });
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: work, encoding: 'utf8', timeout: 90_000 }).trim();
const bin = (name) => join(work, 'llvm-mos/bin', name);
const fixture = (name) => new URL('./fixture/' + name, import.meta.url);
const flags = ['--no-default-config', '--target=mos', '-mcpu=mosw65c02', '-ffreestanding',
  '-fno-lto', '-ffunction-sections', '-fdata-sections', '-I.', '-Wa,-I.'];

async function inputs() {
  const archive = join(work, 'oracle.tar.xz');
  const response = await fetch(oracle.url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`oracle download HTTP ${response.status}`);
  await pipeline(response.body, createWriteStream(archive));
  const checked = await verifyFile(oracle, archive);
  assert.ok(checked.ok, checked.why);
  run('tar', '-xJf', archive, 'llvm-mos/bin', 'llvm-mos/lib/clang');
  const version = run(bin('clang'), '--no-default-config', '--version');
  console.log(version);
  assert.ok(version.includes(compiler.commit), 'compiler revision mismatch');

  run('git', 'init', '-q', 'sdk');
  run('git', '-C', 'sdk', 'fetch', '-q', '--depth=1', sdk.repository, sdk.commit);
  run('git', '-C', 'sdk', 'checkout', '-q', '--detach', 'FETCH_HEAD');
  const result = verifyGit(sdk, join(work, 'sdk'));
  assert.ok(result.ok, result.why);
  console.log('Verified SDK', result.digest);
  // Flatten only the selected sources, headers and linker includes. No SDK
  // CMake bootstrap, installed platform configs or precompiled SDK archives.
  const selected = [...sdk.startup, ...sdk.library, ...sdk.include, ...sdk.linker];
  assert.equal(new Set(selected.map((p) => basename(p))).size, selected.length);
  for (const p of selected) copyFileSync(join(work, 'sdk/mos-platform', p), join(work, basename(p)));
  for (const p of ['main.c', 'calc.c', 'calc.h', 'halt.S']) copyFileSync(fixture(p), join(work, p));
  return version;
}

function compile(path, opt = '-Os') {
  const src = basename(path);
  const obj = src + '.o';
  run(bin('clang'), ...flags, opt, '-c', src, '-o', obj);
  return obj;
}

function symbols() {
  const names = new Map();
  for (const line of run(bin('llvm-nm'), 'eater.bin.elf').split('\n')) {
    const m = /^([\da-fA-F]+)\s+\S\s+(\S+)$/.exec(line);
    if (m) names.set(m[2], parseInt(m[1], 16));
  }
  const value = (name) => {
    assert.ok(names.has(name), 'missing ELF symbol ' + name);
    return names.get(name);
  };
  assert.equal(value('__rc0'), 0xe0);
  assert.equal(value('__rc31'), 0xff);
  assert.equal(value('__stack'), 0x4000);
  assert.ok(value('__heap_start') <= 0x3c00, 'less than 1 KiB reserved for stack');
  assert.ok(value('calc') >= 0x8000);
  return { staticEnd: value('__heap_start'), reset: value('_start') };
}

try {
  const version = await inputs();
  const startup = [...sdk.startup, 'halt.S'].map(p => compile(p));
  const library = sdk.library.map(p => compile(p));
  run(bin('llvm-ar'), 'rcsD', 'libeater.a', ...library);
  const original = readFileSync(fixture('calc.h'), 'utf8');
  const cases = [];
  for (const opt of ['-O0', '-Os']) {
    for (const [factor, expected] of [[7, 42], [8, 48]]) {
      writeFileSync(join(work, 'calc.h'), original.replace('FACTOR 7', 'FACTOR ' + factor));
      const units = ['main.c', 'calc.c'].map(p => compile(p, opt));
      run(bin('clang'), ...flags, opt, '-nostdlib', '-L.', '-Tlink.ld', ...startup, ...units, 'libeater.a', '-o', 'eater.bin');
      const map = symbols();
      const image = join(work, 'eater.bin');
      const result = bootEater(readFileSync(image));
      const entry = { opt, factor, sha256: await sha256File(image), ...map, ...result };
      console.log(JSON.stringify(entry));
      assert.equal(result.vectors.reset, map.reset);
      assert.equal(result.result, expected);
      assert.equal(result.serial, expected + '\n');
      assert.deepEqual(result.acia, { cmd: 9, ctrl: 31 });
      assert.equal(result.hardwareStackFinal, 0xff);
      assert.equal(result.softwareStackFinal, 0x4000);
      assert.ok(result.irqEntries > 0, 'no VIA timer IRQ');
      cases.push(entry);
    }
  }
  const report = { schema: 'crispllvm-mos-native/1', compiler: version, oracle: oracle.sha256, sdk: sdk.commit,
    board: loadLock().harness['bw-board'].commit, cases, pass: true };
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
} finally {
  rmSync(work, { recursive: true, force: true });
}
