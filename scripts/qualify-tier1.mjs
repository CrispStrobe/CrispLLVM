#!/usr/bin/env node
// Tier 1 MCU compile + link qualification harness against the cached general
// native LLVM 23.1.7 toolchain (AVR, ARM, RISCV):
//   node scripts/qualify-tier1.mjs <nativeOutDir> <tier1RuntimeRoot>
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { elfToIntelHex } from '../packages/core/llvm-core.mjs';
import { TIER1_PROFILES } from '../packs/tier1-profiles.mjs';

const nativeDir = resolve(process.argv[2] || 'native-out');
const runtimeRoot = resolve(process.argv[3] || '.cache/tier1-runtime');
const clang = join(nativeDir, 'bin/clang');
const ldLld = join(nativeDir, 'bin/ld.lld');
const lld = existsSync(ldLld) ? ldLld : join(nativeDir, 'bin/lld');
const lldPrefix = existsSync(ldLld) ? [] : ['-flavor', 'gnu'];
const reportPath = resolve('.cache/tier1-reference.json');
mkdirSync('.cache', { recursive: true });

const expectedMachine = { AVR: 83, ARM: 40, RISCV: 243 };
const sha = (b) => createHash('sha256').update(b).digest('hex');

const calcH = (factor) => `#define FACTOR ${factor}\nint compute(int x);\n`;
const calcC = `#include "calc.h"\nstatic int seeded = 12;\nstatic int acc;\nint compute(int x) { acc += x * FACTOR; return acc + seeded - 12; }\n`;
const mainC = `#include "bw_console.h"\n#include "calc.h"\nint main(void) { int r = compute(6); bw_put_i32(r); bw_putc('\\n'); return r; }\n`;

const results = [];
for (const [id, spec] of Object.entries(TIER1_PROFILES)) {
  const rtDir = join(runtimeRoot, id);
  const mapPath = (arg) => arg.startsWith('/runtime/' + id + '/') ? join(rtDir, arg.slice(('/runtime/' + id + '/').length)) : arg;
  for (const opt of ['-O0', '-Os']) {
    for (const [factor, expected] of [[7, 42], [8, 48]]) {
      const dir = mkdtempSync(join(tmpdir(), `tier1-${id}-`));
      try {
        writeFileSync(join(dir, 'calc.h'), calcH(factor));
        writeFileSync(join(dir, 'calc.c'), calcC);
        writeFileSync(join(dir, 'main.c'), mainC);
        const cflags = spec.clang.map(mapPath);
        execFileSync(clang, [...cflags, opt, '-c', 'calc.c', '-o', 'calc.o'], { cwd: dir, timeout: 60_000 });
        execFileSync(clang, [...cflags, opt, '-c', 'main.c', '-o', 'main.o'], { cwd: dir, timeout: 60_000 });
        const ldArgs = [
          ...lldPrefix,
          ...spec.lld.map(mapPath),
          'main.o', 'calc.o',
          ...spec.lldAfter.map(mapPath),
          '-o', spec.output,
        ];
        execFileSync(lld, ldArgs, { cwd: dir, timeout: 60_000 });
        const elf = readFileSync(join(dir, spec.output));
        const dv = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
        assert.equal(dv.getUint32(0, false), 0x7f454c46, `${id}: invalid ELF magic`);
        assert.equal(elf[4], 1, `${id}: expected ELF32`);
        assert.equal(dv.getUint16(18, true), expectedMachine[spec.backend], `${id}: wrong e_machine`);
        let hexSha256 = null;
        if (spec.intelHex) {
          const hex = elfToIntelHex(elf);
          assert.ok(hex.startsWith(':') && hex.includes(':00000001FF'), `${id}: invalid Intel HEX`);
          hexSha256 = sha(hex);
        }
        const entry = {
          target: id,
          board: spec.board,
          backend: spec.backend,
          opt,
          factor,
          expected,
          elfBytes: elf.length,
          elfSha256: sha(elf),
          ...(hexSha256 ? { hexSha256 } : {}),
        };
        console.log(JSON.stringify(entry));
        results.push(entry);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }
}

const report = {
  schema: 'crispllvm-tier1-native/1',
  targets: Object.keys(TIER1_PROFILES),
  cases: results,
  bwBoardExecutionPending: true,
  pass: true,
};
writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(`Tier 1 native check passed: ${results.length} builds across ${Object.keys(TIER1_PROFILES).length} targets`);
