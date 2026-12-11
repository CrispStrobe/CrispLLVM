#!/usr/bin/env node
// LLVM-08b: CrispBASIC's own binary64 anchors -> wasm32-wasi C99 export ->
// the extracted pack's Clang + wasm-ld + WASI console. The alternate native
// reference route uses just the runtime, and is identified separately.
//   node tests/consumers/crispbasic-cases.mjs <CrispBASIC> <pkgDir> [--manifest-sha256 hex] [--report file]
//   node tests/consumers/crispbasic-cases.mjs <CrispBASIC> <pkgDir>/runtime/wasm32-wasi-console [--cc clang] [--ld wasm-ld]
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { TARGETS } from '../../packages/core/llvm-core.mjs';
import { option, openConsumerPack, runLimited } from './pack.mjs';

const argv = process.argv.slice(2);
const [CB, root] = argv.slice(0, 2).map((p) => resolve(p));
const reportPath = option(argv, '--report', null);
const target = 'wasm32-wasi-console';
const profile = TARGETS[target];
const native = existsSync(join(root, 'sysroot')) && !existsSync(join(root, 'manifest.json'));
if (!native && (argv.includes('--cc') || argv.includes('--ld'))) throw new Error('pass the runtime directory for native --cc/--ld');
if (native && argv.includes('--manifest-sha256')) throw new Error('a manifest pin requires the extracted pack');
const pack = native ? null : await openConsumerPack(root, option(argv, '--manifest-sha256'));
const adapterUrl = pack?.adapterUrl ?? new URL('../../packages/runner/wasi-console.mjs', import.meta.url).href;
const executable = (name) => name.includes('/') ? resolve(name) : name;
const cc = executable(option(argv, '--cc', 'clang'));
const ld = executable(option(argv, '--ld', 'wasm-ld'));

function nativeBuild(source) {
  const dir = mkdtempSync(join(tmpdir(), 'cbq-'));
  try {
    writeFileSync(join(dir, 'p.c'), source);
    const map = (args) => args.map((a) => a.replace(/\/runtime\/wasm32-wasi-console\//g, `${root}/`));
    for (const [stage, tool, args] of [
      ['compile', cc, [...map(profile.clang), '-O2', '-c', 'p.c', '-o', 'p.o']],
      ['link', ld, [...map(profile.lld), 'p.o', ...map(profile.lldAfter), '-o', 'p.wasm']],
    ]) {
      const r = spawnSync(tool, args, { cwd: dir, encoding: 'utf8' });
      if (r.error) throw r.error;
      if (r.status !== 0) return { ok: false, stage, log: r.stderr || r.signal || `exit ${r.status}` };
    }
    return { ok: true, artifact: new Uint8Array(readFileSync(join(dir, 'p.wasm'))) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const { compileSource, CompileError } = await import(pathToFileURL(join(CB, 'src/compiler/index.mjs')));
const tally = { pass: 0, fail: 0, expectedRefusal: 0, refusedByExporter: 0, compile: 0, link: 0, run: 0, skipped: 0 };
const results = [];
for (const f of readdirSync(join(CB, 'tests')).filter((x) => x.endsWith('-cases.mjs')).sort()) {
  const mod = await import(pathToFileURL(join(CB, 'tests', f)));
  const start = results.length;
  for (const [exp, list] of Object.entries(mod)) {
    if (!Array.isArray(list)) continue;
    for (const c of list) {
      // Several arrays mix cases with a fixed output and others needing a live
      // interpreter. Select anchors per case, including binary64-only fixtures.
      const input = c?.binary64Source ?? c?.source;
      const output = c?.binary64Output ?? c?.binary64?.output ?? c?.output;
      if (typeof input !== 'string' || typeof output !== 'string') continue;
      const label = `${f}:${exp}:${c.name}`;
      const record = (status, detail) => {
        tally[status]++;
        results.push({ case: label, status, ...detail });
      };
      if (c.input || c.files || c.args || c.stdin) { record('skipped'); continue; }
      // The interpreter accepts this computed GOTO. On compiled targets
      // CrispBASIC explicitly requires a terminal diagnostic and no output.
      const refusal = exp === 'elseTailOracleRefusals' && c.id === 'dynamic-entry';
      let source;
      try { source = compileSource(input, { filename: 'case.bas', target: 'wasm32-wasi' }).c; }
      catch (e) {
        if (!(e instanceof CompileError)) throw e;
        record(refusal ? 'fail' : 'refusedByExporter', { code: e.code, message: e.message });
        continue;
      }
      const r = native ? nativeBuild(source) : await pack.buildProject(pack.tc, {
        target, opt: '-O2', units: ['p.c'], exports: [], files: { 'p.c': source },
      });
      if (!r.ok) { record(r.stage === 'link' ? 'link' : 'compile', { stage: r.stage, log: r.log.slice(-1500) }); continue; }
      const run = await runLimited(adapterUrl, r.artifact);
      if (run.timeout || run.error) { record('run', { message: run.error || 'timed out after 20 s' }); continue; }
      const stdout = refusal ? '' : output;
      const line = c.binary64?.line ?? c.line;
      const stderr = refusal ? c.runtime : c.stderr;
      const exitCode = refusal || line != null || stderr ? 1 : 0;
      const diagnostic = stderr != null ? run.stderr === stderr :
        line != null ? run.stderr.startsWith(`BASIC line ${line}:`) : run.stderr === '';
      if (!run.truncated && run.exitCode === exitCode && run.stdout === stdout && diagnostic) {
        record(refusal ? 'expectedRefusal' : 'pass', { exitCode });
      } else {
        record('fail', { got: { exitCode: run.exitCode, stdout: run.stdout.slice(0, 200), stderr: run.stderr.slice(0, 200),
          truncated: run.truncated }, want: { exitCode, stdout: stdout.slice(0, 200), stderr, line } });
      }
    }
  }
  if (results.length > start) console.error(`${f}: ${results.length - start} cases, ${tally.pass} matches so far`);
}

const pass = tally.pass >= 1237 && tally.expectedRefusal === 1 && tally.fail + tally.compile + tally.link + tally.run === 0;
const report = { package: pack?.manifest.version ?? null, manifestSha256: pack?.manifestSha256 ?? null,
  adapter: pack?.manifest.adapter ?? null, host: native ? 'native' : 'wasm', target, tally, passed: tally.pass, pass, results };
if (reportPath) writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(tally));
for (const r of results) if (['fail', 'compile', 'link', 'run'].includes(r.status)) console.log(JSON.stringify(r));
process.exitCode = pass ? 0 : 1;
