#!/usr/bin/env node
// LLVM-09 native oracle. Run from the repository root on Linux x86-64.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { sha256File, verifyFile, verifyGit, loadLock } from '../../scripts/inputs.mjs';
import { archiveName, flags, linkerArgs, modes, runtimeMembers } from './compiler.mjs';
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
const runtime = resolve('.cache/mos-runtime');
rmSync(runtime, { force: true, recursive: true });

async function inputs() {
  const archive = join(work, 'oracle.tar.xz');
  const response = await fetch(oracle.url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`oracle download HTTP ${response.status}`);
  await pipeline(response.body, createWriteStream(archive));
  const checked = await verifyFile(oracle, archive);
  assert.ok(checked.ok, checked.why);
  run('tar', '-xJf', archive, 'llvm-mos/bin', 'llvm-mos/lib/clang');
  const version = run(bin('clang'), '--no-default-config', '--version').split('\n')[0];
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

function compile(path, opt = '-Os', lto = false) {
  const src = basename(path);
  const obj = src + '.o';
  const as = src.endsWith('.S');
  const mode = as ? '-Wa,-I.' : lto ? '-flto' : '-fno-lto';
  run(bin('clang'), ...flags, opt, mode, '-c', src, '-o', obj);
  if (!as && lto) {
    assert.equal(readFileSync(join(work, obj)).subarray(0, 4).toString('hex'), '4243c0de', 'expected LLVM bitcode');
  }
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
  assert.ok(value('__heap_start') <= 0x3b00, 'static data overlaps stack guard');
  assert.ok(value('calc') >= 0x8000 && value('calc') < 0xfffa);
  return { staticEnd: value('__heap_start'), reset: value('_start') };
}

// Use retained sections to exercise the linker regions, independently of
// the C optimizer. Require the relevant region and an explicit overflow.
function checkOverflow(baseArgs) {
  const refusals = [];
  for (const [region, section, size] of [
    ['zp', '.zp.bss.overflow,"zawR",@nobits', 0xe1],
    ['ram', '.bss.overflow,"awR",@nobits', 0x3e01],
    ['rom', '.rodata.overflow,"aR",@progbits', 0x7ffb],
  ]) {
    writeFileSync(join(work, 'overflow.S'), `.section ${section}\n.fill ${size}\n`);
    const args = [...baseArgs, compile('overflow.S'), '-o', 'overflow.bin'];
    const result = spawnSync(bin('clang'), args, { cwd: work, encoding: 'utf8', timeout: 30_000 });
    assert.equal(result.status, 1, result.error?.message || `unexpected linker status for ${region}`);
    assert.match(result.stderr, new RegExp(`region '${region}'.*overflow`));
    refusals.push(region);
  }
  console.log('Rejected overflow in', refusals.join(', '));
  return refusals;
}

try {
  const board = loadLock().harness['bw-board'].commit;
  assert.equal(loadLock('package-lock.json').packages['node_modules/bw-board'].resolved.split('#')[1], board);
  const version = await inputs();
  const startup = [...sdk.startup, 'halt.S'].map(p => compile(p));
  const original = readFileSync(fixture('calc.h'), 'utf8');
  const cases = [];
  let refusals;
  for (const { opt, lto } of modes) {
    const library = sdk.library.map(p => compile(p, '-Os', lto));
    const archive = archiveName(lto);
    run(bin('llvm-ar'), 'rcsD', archive, ...library);
    for (const [factor, expected] of [[7, 42], [8, 48]]) {
      writeFileSync(join(work, 'calc.h'), original.replace('FACTOR 7', 'FACTOR ' + factor));
      const units = ['main.c', 'calc.c'].map(p => compile(p, opt, lto));
      // Eater reserves 6 of the 224 allocatable ZP bytes for serial + timer.
      const mode = lto ? ['-flto', '-mlto-zp=218'] : ['-fno-lto'];
      const args = [...flags, opt, ...mode, '-nostdlib', '-L.', '-Tlink.ld', ...startup, ...units, archive];
      run(bin('clang'), ...args, '-o', 'eater.bin');
      const map = symbols();
      const image = join(work, 'eater.bin');
      const result = bootEater(readFileSync(image));
      const entry = { opt, lto, factor, sha256: await sha256File(image), ...map, ...result };
      // A browser cannot execute a child linker. Verify the explicit invocation
      // against the driver before using it with the Emscripten LLD.
      run(bin('ld.lld'), ...linkerArgs(sdk, { opt, lto }, units, 'direct.bin'));
      assert.equal(await sha256File(join(work, 'direct.bin')), entry.sha256, 'direct LLD disagrees with Clang');
      console.log(JSON.stringify(entry));
      assert.equal(result.vectors.reset, map.reset);
      assert.equal(result.result, expected);
      assert.equal(result.serial, expected + '\n');
      assert.deepEqual(result.acia, { cmd: 9, ctrl: 31 });
      assert.equal(result.hardwareStackFinal, 0xff);
      assert.equal(result.softwareStackFinal, 0x4000);
      assert.ok(result.irqEntries > 0, 'no VIA timer IRQ');
      cases.push(entry);
      if (!refusals) refusals = checkOverflow(args);
    }
  }
  // Only startup, SDK archives and linker scripts enter the offline test pack.
  // No fixture object, linked ROM or Linux tool is staged.
  mkdirSync(runtime);
  for (const name of runtimeMembers(sdk)) copyFileSync(join(work, name), join(runtime, name));
  copyFileSync(join(work, 'sdk', sdk.notice), join(runtime, 'SDK-LICENSE'));
  const report = { schema: 'crispllvm-mos-native/1', compiler: version, oracle: oracle.sha256, sdk: sdk.commit,
    board, cases, refusals, directLinkMatches: cases.length, pass: true };
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
} finally {
  rmSync(work, { recursive: true, force: true });
}
