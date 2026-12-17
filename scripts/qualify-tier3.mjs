#!/usr/bin/env node
// Native compile & link qualification for Tier 3 optional targets
// (aarch64-console for Raspberry Pi 3/4/5; i386-console for 32-bit protected mode).
// Usage:
//   node scripts/qualify-tier3.mjs --clang <clang> --lld <ld.lld> --runtime-root <dir> [--out <receipt.json>]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { TIER3_PROFILES } from '../packs/tier3-profiles.mjs';

function parseArgs(argv) {
  const opts = { clang: null, lld: null, runtimeRoot: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--clang') opts.clang = resolve(argv[++i]);
    else if (argv[i] === '--lld') opts.lld = resolve(argv[++i]);
    else if (argv[i] === '--runtime-root') opts.runtimeRoot = resolve(argv[++i]);
    else if (argv[i] === '--out') opts.out = resolve(argv[++i]);
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (!opts.clang || !opts.lld || !opts.runtimeRoot) {
    throw new Error('usage: qualify-tier3.mjs --clang <bin> --lld <bin> --runtime-root <dir> [--out <file>]');
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const work = mkdtempSync(join(tmpdir(), 'crispllvm-tier3-'));
const mainC = `
#include "bw_console.h"
static int init_val = 40;
static int bss_val;
int main(void) {
  bw_puts("OK\\n");
  bss_val += 2;
  return init_val + bss_val;
}
`;

const EXPECTED_MACHINE = { 'aarch64-console': 183, 'i386-console': 3 };
const results = [];

try {
  writeFileSync(join(work, 'main.c'), mainC);
  for (const [id, spec] of Object.entries(TIER3_PROFILES)) {
    const rt = join(opts.runtimeRoot, id);
    const obj = join(work, `${id}.o`);
    const elf = join(work, `${id}.elf`);
    const cFlags = spec.clang.map((f) => f.replace(`/runtime/${id}`, rt));
    if (process.env.CLANG_HEADERS) cFlags.push('-isystem', process.env.CLANG_HEADERS);
    execFileSync(opts.clang, [...cFlags, '-Os', '-c', join(work, 'main.c'), '-o', obj], { stdio: 'pipe' });
    execFileSync(opts.lld, [
      '--gc-sections',
      '-T', join(rt, 'link.ld'),
      join(rt, 'crt0.o'),
      obj,
      join(rt, 'libbwconsole.a'),
      join(rt, 'libclang_rt.builtins.a'),
      '-o', elf,
    ], { stdio: 'pipe' });
    const bytes = readFileSync(elf);
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    assert.equal(v.getUint32(0, false), 0x7f454c46, `${id}: not ELF`);
    const eMachine = v.getUint16(18, true);
    assert.equal(eMachine, EXPECTED_MACHINE[id], `${id}: unexpected e_machine ${eMachine}`);
    const entry = id === 'aarch64-console' ? Number(v.getBigUint64(24, true)) : v.getUint32(24, true);
    results.push({ profileId: id, elfBytes: bytes.length, eMachine, entry });
    console.log(`PASS [tier3 ${id}]: elf=${bytes.length} bytes, e_machine=${eMachine}, entry=0x${entry.toString(16)}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (opts.out) {
  writeFileSync(opts.out, JSON.stringify({ schema: 'crispllvm-tier3-qualify/1', profiles: results }, null, 2) + '\n');
}
