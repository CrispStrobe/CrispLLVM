#!/usr/bin/env node
// NES-01 native Linux x86-64 oracle & runtime builder.
// Verifies the pinned LLVM-MOS compiler and SDK, compiles the Ricoh 2A03 / NROM
// runtime, builds the original 42->48 NMI/controller/tile fixture at all
// optimization modes and PRG-ROM geometries (16/32 KiB), checks direct ld.lld
// parity, validates Ricoh 2A03 nondecimal NMOS opcodes, extracts ELF/DWARF
// debug maps, and proves ZP/RAM/PRG-ROM/CHR-ROM budget overflow refusals.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { sha256File, verifyFile, verifyGit, loadLock } from '../../../scripts/inputs.mjs';
import { archiveName, flags, linkerArgs, modes, runtimeMembers, validateNesElfAndRom } from './compiler.mjs';
import { extractNesDebugMap, pcToSourceLine, sourceLineToPc, symbolByName } from './debug.mjs';
import { SUPPLIER_PROFILES, validateBuildReceipt } from '../../retro-contract.mjs';

const lock = loadLock(new URL('./inputs.json', import.meta.url));
const { compiler, oracle, sdk } = lock;
const work = mkdtempSync(join(tmpdir(), 'mos-nes-nrom-'));
const reportPath = resolve('.cache/mos-nes-reference.json');
mkdirSync('.cache', { recursive: true });
rmSync(reportPath, { force: true });
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: work, encoding: 'utf8', timeout: 90_000 }).trim();
const bin = (name) => join(work, 'llvm-mos/bin', name);
const fixture = (name) => new URL('./fixture/' + name, import.meta.url);
const runtime = resolve('.cache/mos-nes-runtime');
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

  // Stage startup entries with explicit non-colliding names (nes/ines.s vs nes-nrom/ines.s).
  const stagedNames = new Set();
  for (const { source, stage } of sdk.startup) {
    assert.ok(!stagedNames.has(stage), 'duplicate startup stage name ' + stage);
    stagedNames.add(stage);
    copyFileSync(join(work, 'sdk/mos-platform', source), join(work, stage));
  }
  for (const p of [...sdk.library, ...sdk.include, ...sdk.linker]) {
    const name = basename(p);
    assert.ok(!stagedNames.has(name), 'duplicate staged SDK file ' + name);
    stagedNames.add(name);
    copyFileSync(join(work, 'sdk/mos-platform', p), join(work, name));
  }
  for (const p of ['main.c', 'calc.c', 'calc.h', 'chr.c']) {
    copyFileSync(fixture(p), join(work, p));
  }
  return version;
}

function compile(srcName, opt = '-Os', lto = false, debug = false) {
  const obj = srcName + '.o';
  const isAsm = srcName.endsWith('.S') || srcName.endsWith('.s');
  const mode = isAsm ? '-Wa,-I.' : lto ? '-flto' : '-fno-lto';
  const dbg = !isAsm && debug ? ['-g', '-fdebug-compilation-dir=/src'] : [];
  run(bin('clang'), ...flags, opt, mode, ...dbg, '-c', srcName, '-o', obj);
  if (!isAsm && lto) {
    assert.equal(readFileSync(join(work, obj)).subarray(0, 4).toString('hex'), '4243c0de', 'expected LLVM bitcode');
  }
  return obj;
}

function checkOverflow(baseArgs) {
  const refusals = [];
  for (const [region, section, size] of [
    ['zp', '.zp.bss.overflow,"zawR",@nobits', 0xe1],
    ['ram', '.bss.overflow,"awR",@nobits', 0x0601],
    ['prg_rom', '.rodata.overflow,"aR",@progbits', 0x8001],
    ['chr_rom', '.chr_rom.overflow,"aR",@progbits', 0x2001],
  ]) {
    writeFileSync(join(work, 'overflow.S'), `.section ${section}\n.fill ${size}\n`);
    const args = [...baseArgs, compile('overflow.S'), '-o', 'overflow.nes'];
    const result = spawnSync(bin('clang'), args, { cwd: work, encoding: 'utf8', timeout: 30_000 });
    assert.equal(result.status, 1, result.error?.message || `unexpected linker status for ${region}`);
    assert.match(result.stderr, new RegExp(`region '${region}'.*overflow`));
    refusals.push(region);
  }
  console.log('Rejected overflow in', refusals.join(', '));
  return refusals;
}

try {
  const version = await inputs();
  const startup = sdk.startup.map(({ stage }) => compile(stage));
  const originalCalcH = readFileSync(fixture('calc.h'), 'utf8');
  const cases = [];
  let refusals;

  for (const { opt, lto } of modes) {
    const library = sdk.library.map((p) => compile(basename(p), '-Os', lto));
    const archive = archiveName(lto);
    run(bin('llvm-ar'), 'rcsD', archive, ...library);

    for (const prgRomKiB of [32, 16]) {
      for (const [factor, expected] of [[7, 42], [8, 48]]) {
        const debug = opt === '-O0' && !lto && prgRomKiB === 32 && factor === 7;
        writeFileSync(join(work, 'calc.h'), originalCalcH.replace('FACTOR 7', 'FACTOR ' + factor));
        const units = ['main.c', 'calc.c', 'chr.c'].map((p) => compile(p, opt, lto, debug));
        const modeFlags = lto ? ['-flto', '-mlto-zp=224'] : ['-fno-lto'];
        const defsyms = [
          `-Wl,--defsym=__prg_rom_size=${prgRomKiB}`,
          '-Wl,--defsym=__chr_rom_size=8',
          '-Wl,--defsym=__mirroring=1',
        ];
        const args = [
          ...flags, opt, ...modeFlags, '-nostdlib', '-L.', '-Tlink.ld', ...defsyms,
          ...startup, ...units, archive,
        ];
        run(bin('clang'), ...args, '-o', 'game.nes');

        const romPath = join(work, 'game.nes');
        const elfPath = join(work, 'game.nes.elf');
        const rom = readFileSync(romPath);
        const elf = readFileSync(elfPath);
        const romSha256 = await sha256File(romPath);
        const elfSha256 = await sha256File(elfPath);

        const { ines, validatedInstructions } = validateNesElfAndRom(rom, elf, {
          opt, lto, prgRomKiB, chrRomKiB: 8, mirroring: 'vertical', debug,
        });
        const debugMap = extractNesDebugMap(elf, ines, { romSha256, elfSha256 });
        assert.ok(debugMap.capabilities.symbols, 'expected ELF symbols');
        assert.ok(debugMap.symbols.some((s) => s.name === 'main' && s.space === 'prg_rom'));
        assert.ok(debugMap.symbols.some((s) => s.name === 'compute_signature' && s.space === 'prg_rom'));
        if (debug) {
          assert.ok(debugMap.capabilities.dwarfPresent, 'expected DWARF section for -g build');
          assert.ok(debugMap.capabilities.dwarfLine, 'expected decoded DWARF .debug_line rows');
          const mainLine = debugMap.lines.find((r) => /main\.c$/.test(r.file));
          assert.ok(mainLine, 'expected real decoded main.c filename in DWARF line table');
          const pcHit = sourceLineToPc(debugMap, 'main.c', mainLine.line);
          assert.ok(pcHit && pcHit.cpuAddress === mainLine.cpuAddress, 'sourceLineToPc roundtrip failed');
          const lineHit = pcToSourceLine(debugMap, mainLine.cpuAddress);
          assert.ok(lineHit && lineHit.line === mainLine.line, 'pcToSourceLine roundtrip failed');
          const mainSym = symbolByName(debugMap, 'main');
          assert.ok(mainSym && mainSym.space === 'prg_rom', 'symbolByName(main) failed');
        }

        // Verify direct ld.lld invocation matches Clang driver byte for byte.
        run(bin('ld.lld'), ...linkerArgs(sdk, { opt, lto, prgRomKiB, chrRomKiB: 8, mirroring: 'vertical', debug }, units, 'direct.nes'));
        assert.equal(await sha256File(join(work, 'direct.nes')), romSha256, 'direct LLD .nes disagrees with Clang');
        assert.equal(await sha256File(join(work, 'direct.nes.elf')), elfSha256, 'direct LLD .elf disagrees with Clang');

        const entry = {
          opt, lto, prgRomKiB, factor, expected, debug,
          romSha256, elfSha256,
          romBytes: rom.length,
          vectors: ines.vectors,
          validatedInstructions,
          debugCapabilities: debugMap.capabilities,
        };
        console.log(JSON.stringify(entry));
        cases.push(entry);

        if (!refusals && prgRomKiB === 32 && factor === 7) {
          refusals = checkOverflow(args);
        }
      }
    }
  }

  mkdirSync(runtime);
  for (const name of runtimeMembers(sdk)) copyFileSync(join(work, name), join(runtime, name));
  copyFileSync(join(work, 'sdk', sdk.notice), join(runtime, 'SDK-LICENSE'));

  const retroReceipt = {
    schema: 'crispllvm-retro-receipt/1',
    profile: SUPPLIER_PROFILES['nes-nrom'],
    sourceSha256: cases[0].romSha256,
    artifactSha256: cases[0].romSha256,
    elfSha256: cases[0].elfSha256,
    runtimeMembers: runtimeMembers(sdk),
  };
  validateBuildReceipt(retroReceipt, { expectedArtifactSha256: cases[0].romSha256 });

  const report = {
    schema: 'crispllvm-mos-nes-native/1',
    target: lock.target,
    compiler: version,
    oracle: oracle.sha256,
    sdk: sdk.commit,
    cases,
    refusals,
    retroReceipt,
    directLinkMatches: cases.length,
    bwBoardNesExecutionPending: true,
    pass: true,
  };
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
} finally {
  rmSync(work, { recursive: true, force: true });
}
