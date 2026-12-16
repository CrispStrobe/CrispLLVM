#!/usr/bin/env node
// AMIGA-06 native qualification harness.
// Requires a native LLVM 23.1.7 M68k build directory (from packs/m68k/build-native.sh):
//   node packs/m68k/qualify.mjs <nativeOutDir>
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { compileM68k, modes, target } from './compiler.mjs';
import { buildM68kDebugMap, m68kPcToSourceLine, m68kSourceLineToPc, m68kSymbolByName } from './debug.mjs';
import { SUPPLIER_PROFILES, validateBuildReceipt } from '../retro-contract.mjs';

const cliArgs = process.argv.slice(2);
const musashiIdx = cliArgs.indexOf('--musashi');
const musashiBin = musashiIdx >= 0 ? resolve(cliArgs[musashiIdx + 1]) : null;
const nativeArg = cliArgs.find((a, i) => a !== '--musashi' && (musashiIdx < 0 || i !== musashiIdx + 1));
const nativeDir = resolve(nativeArg || '.cache/m68k-native');
const clang = join(nativeDir, 'bin/clang');
const crt0 = readFileSync(join(nativeDir, 'runtime', target, 'crt0.o'));
const reportPath = resolve('.cache/m68k-reference.json');
mkdirSync('.cache', { recursive: true });
rmSync(reportPath, { force: true });

const readFixture = (name) => readFileSync(new URL('./fixture/' + name, import.meta.url), 'utf8');
const baseSources = {
  'main.c': readFixture('main.c'),
  'calc.c': readFixture('calc.c'),
  'arith.c': readFixture('arith.c'),
  'calc.h': readFixture('calc.h'),
};

const runtimeFiles = { [`${target}/crt0.o`]: crt0 };
const builtinsDir = join(nativeDir, 'runtime', target, 'builtins');
if (existsSync(builtinsDir)) {
  for (const name of readdirSync(builtinsDir).filter((f) => f.endsWith('.o')).sort()) {
    runtimeFiles[`${target}/builtins/${name}`] = readFileSync(join(builtinsDir, name));
  }
}

const tc = {
  runtimeFiles,
  async run(_tool, args, inputs, outputs) {
    const dir = mkdtempSync(join(tmpdir(), 'm68k-qual-'));
    try {
      for (const [k, v] of Object.entries(inputs)) writeFileSync(join(dir, k), v);
      const t0 = performance.now();
      execFileSync(clang, args, { cwd: dir, encoding: 'utf8', timeout: 60_000 });
      const files = Object.fromEntries(outputs.map((o) => [o, readFileSync(join(dir, o))]));
      return { exitCode: 0, aborted: false, stderr: '', runMs: performance.now() - t0, memoryBytes: 0, files };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
};

const version = execFileSync(clang, ['--version'], { encoding: 'utf8' }).split('\n')[0];
const cases = [];

for (const { opt } of modes) {
  for (const loadAddress of [0x00001000, 0x00020000]) {
    for (const [factor, expected] of [[7, 42], [8, 48]]) {
      const debug = opt === '-O0' && loadAddress === 0x00001000 && factor === 7;
      const sources = { ...baseSources, 'calc.h': baseSources['calc.h'].replace('FACTOR 7', 'FACTOR ' + factor) };
      const out = await compileM68k(tc, sources, { opt, loadAddress, debug });
      const imageSha256 = createHash('sha256').update(out.image).digest('hex');
      const elfSha256 = createHash('sha256').update(out.elf).digest('hex');
      const debugMap = buildM68kDebugMap(out, { imageSha256, elfSha256 });
      if (debug) {
        assert.equal(debugMap.capabilities.dwarfLine, true, 'expected decoded M68k DWARF .debug_line');
        const mainLine = debugMap.lines.find((r) => /main\.c$/.test(r.file));
        assert.ok(mainLine, 'expected real main.c filename in M68k DWARF');
        const pcHit = m68kSourceLineToPc(debugMap, 'main.c', mainLine.line);
        assert.ok(pcHit && pcHit.cpuAddress === mainLine.cpuAddress, 'm68kSourceLineToPc roundtrip failed');
        const lineHit = m68kPcToSourceLine(debugMap, mainLine.cpuAddress);
        assert.ok(lineHit && lineHit.line === mainLine.line, 'm68kPcToSourceLine roundtrip failed');
        const mainSym = m68kSymbolByName(debugMap, 'main');
        assert.ok(mainSym && mainSym.space === 'text', 'm68kSymbolByName(main) failed');
      }

      // Verify big-endian seeded_data = 0x11223344 in .data.
      const seededSym = debugMap.symbols.find((s) => s.name === 'seeded_data');
      assert.ok(seededSym && seededSym.space === 'data', 'missing seeded_data in .data');
      const dv = new DataView(out.image.buffer, out.image.byteOffset);
      assert.equal(dv.getUint32(seededSym.imageOffset, false), 0x11223344, 'big-endian .data mismatch');

      let guest = null;
      if (musashiBin) {
        const zeroSym = debugMap.symbols.find((s) => s.name === 'zero_bss');
        assert.ok(zeroSym && zeroSym.space === 'bss', 'missing zero_bss in .bss');
        const runDir = mkdtempSync(join(tmpdir(), 'm68k-musashi-'));
        try {
          const binPath = join(runDir, 'prog.bin');
          writeFileSync(binPath, out.image);
          const stackTop = ((loadAddress + out.layout.maxBytes) & ~3) >>> 0;
          const res = JSON.parse(execFileSync(musashiBin, [
            '--image', binPath,
            '--load', String(loadAddress),
            '--entry', String(out.entry),
            '--stack', String(stackTop),
            '--read32', String(zeroSym.address),
          ], { encoding: 'utf8', timeout: 30_000 }));
          assert.equal(res.stopped, true, 'Musashi did not reach STOP #$2700');
          assert.equal(res.faulted, false, 'Musashi faulted: ' + res.fault);
          assert.equal(res.d0, expected, `Musashi d0=${res.d0}, expected ${expected}`);
          assert.equal(res.read32, expected, `Musashi zero_bss=${res.read32}, expected ${expected}`);
          assert.equal(res.sp, stackTop, `Musashi sp=${res.sp}, expected ${stackTop}`);
          guest = { runner: 'musashi-68000', d0: res.d0, zeroBss: res.read32, insns: res.insns, cycles: res.cycles };
        } finally {
          rmSync(runDir, { recursive: true, force: true });
        }
      }

      const entry = {
        opt, loadAddress, factor, expected,
        entry: out.entry,
        imageBytes: out.image.length,
        imageSha256,
        elfBytes: out.elf.length,
        elfSha256,
        layout: out.layout,
        relocations: out.relocationsApplied.length,
        checkedEntries: out.isaCheck.checkedEntries,
        ...(guest ? { guest } : {}),
      };
      console.log(JSON.stringify(entry));
      cases.push(entry);
    }
  }
}

// Verify deliberate unsupported operations and RAM budget overflow refusals.
await assert.rejects(
  compileM68k(tc, baseSources, { opt: '-Os', loadAddress: 0x1000, maxBytes: 64 }),
  /exceeds budget/,
);
await assert.rejects(
  compileM68k(tc, { 'main.c': 'int missing_ext(void); int main(void) { return missing_ext(); }' }, { opt: '-Os', loadAddress: 0x1000 }),
  /unresolved M68k symbol missing_ext/,
);
await assert.rejects(
  compileM68k(tc, { 'main.c': 'int main(void) { __asm__ volatile(".short 0xf200"); return 0; }' }, { opt: '-O0', loadAddress: 0x1000 }),
  /Line-F.*FPU/,
);
await assert.rejects(
  compileM68k(tc, { 'main.cpp': 'int main() { return 0; }' }, { opt: '-O0', loadAddress: 0x1000 }),
  /does not support C\+\+/,
);
await assert.rejects(
  compileM68k(tc, baseSources, { opt: '-Os', loadAddress: 0x1000, format: 'hunk' }),
  /ACK AMIGA-03/,
);

// Verify pure .S + .inc assembly compilation through the two-step preprocess + assemble path.
const asmOut = await compileM68k(tc, {
  'defs.inc': '; shared M68k include\n.equ RET_VAL, 42\n',
  'main.S': '#define BASE 42\n.include "defs.inc"\n.globl main\nmain:\n  moveq #BASE, %d0\n  rts\n',
}, { opt: '-Os', loadAddress: 0x1000 });
assert.equal(asmOut.entry, 0x1000);

const sourceSha256 = createHash('sha256').update(JSON.stringify(baseSources)).digest('hex');
const retroReceipt = {
  schema: 'crispllvm-retro-receipt/1',
  profile: SUPPLIER_PROFILES['amiga-ocs-bare'],
  sourceSha256,
  artifactSha256: cases[0].imageSha256,
  elfSha256: cases[0].elfSha256,
  runtimeMembers: Object.keys(runtimeFiles).sort(),
};
validateBuildReceipt(retroReceipt, { expectedSourceSha256: sourceSha256, expectedArtifactSha256: cases[0].imageSha256 });

const report = {
  schema: 'crispllvm-m68k-native/1',
  target,
  compiler: version,
  cases,
  retroReceipt,
  musashiExecutionPending: !musashiBin,
  vAmigaExecutionPending: true,
  pass: true,
};
writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
