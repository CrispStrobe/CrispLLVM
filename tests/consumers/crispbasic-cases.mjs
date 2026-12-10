#!/usr/bin/env node
// LLVM-08b probe: CrispBASIC's own case files (tests/*-cases.mjs: {name, source,
// output} with binary64 variants) -> CrispBASIC's exporter (target wasm32-wasi)
// -> C99 -> a Clang + wasm-ld + wasm32-wasi-console sysroot -> wasi-console.mjs,
// compared byte for byte with the case's binary64 anchor.
//   node tests/consumers/crispbasic-cases.mjs <crisp-basic checkout> <runtime dir> [--cc clang] [--ld wasm-ld]
// <runtime dir> is a pack's runtime/wasm32-wasi-console (sysroot/, lib/).
// The qualifying run belongs to CrispBASIC (LLVM-08b) against a released pack;
// this script is the supplier's evidence that the profile can carry it.
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { TARGETS } from '../../packages/core/llvm-core.mjs';
import { runWasiConsole } from '../../packages/runner/wasi-console.mjs';

const argv = process.argv.slice(2);
const [CB, RT] = argv.slice(0, 2).map((p) => resolve(p));
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const cc = opt('--cc', 'clang');
const ld = opt('--ld', 'wasm-ld');
const profile = TARGETS['wasm32-wasi-console'];
const map = (args) => args.map((a) => a.replace(/\/runtime\/wasm32-wasi-console\//g, `${RT}/`));
const { compileSource } = await import(join(CB, 'src/compiler/index.mjs'));
const tally = { pass: 0, fail: 0, refusedByExporter: 0, compile: 0, link: 0, run: 0, skipped: 0 };
const problems = [];
for (const f of readdirSync(join(CB, 'tests')).filter((x) => x.endsWith('-cases.mjs')).sort()) {
  const mod = await import(join(CB, 'tests', f));
  for (const [exp, list] of Object.entries(mod)) {
    if (!Array.isArray(list) || !list.every((c) => c && typeof c.source === 'string' && typeof c.output === 'string')) continue;
    for (const c of list) {
      if (c.input || c.files || c.args || c.stdin) { tally.skipped++; continue; }
      const label = `${f}:${exp}:${c.name}`;
      const src = c.binary64Source ?? c.source;
      const want = c.binary64Output ?? c.binary64?.output ?? c.output;
      const wantLine = c.binary64?.line ?? null;
      let C;
      try { C = compileSource(src, { filename: 'case.bas', target: 'wasm32-wasi' }).c; } catch { tally.refusedByExporter++; continue; }
      const dir = mkdtempSync(join(tmpdir(), 'cbq-'));
      try {
        writeFileSync(join(dir, 'p.c'), C);
        let r = spawnSync(cc, [...map(profile.clang), '-O2', '-c', 'p.c', '-o', 'p.o'], { cwd: dir, encoding: 'utf8' });
        if (r.status) { tally.compile++; problems.push([label, 'compile', r.stderr.slice(0, 200)]); continue; }
        r = spawnSync(ld, [...map(profile.lld), 'p.o', ...map(profile.lldAfter), '-o', 'p.wasm'], { cwd: dir, encoding: 'utf8' });
        if (r.status) { tally.link++; problems.push([label, 'link', r.stderr.slice(0, 200)]); continue; }
        let run;
        try { run = await runWasiConsole(new Uint8Array(readFileSync(join(dir, 'p.wasm'))), { stdoutEncoding: 'latin1' }); } catch (e) {
          tally.run++; problems.push([label, 'run', e.message.slice(0, 200)]); continue;
        }
        const lineOk = wantLine == null || new RegExp(`line ${wantLine}\\b`).test(run.stderr);
        if (run.stdout === want && lineOk) tally.pass++;
        else { tally.fail++; problems.push([label, 'output', JSON.stringify({ got: run.stdout.slice(0, 200), want: want.slice(0, 200), stderr: run.stderr.slice(0, 120) })]); }
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
  }
}
console.log(JSON.stringify(tally));
for (const p of problems) console.log(p.join(' | '));
process.exit(tally.compile + tally.link + tally.run === 0 ? 0 : 1);
