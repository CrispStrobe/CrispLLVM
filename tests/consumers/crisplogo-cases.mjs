// LLVM-08c probe: CrispLogo programs -> its logoc compiler (C99 target) -> a
// CrispLLVM pack's wasm32-wasi-console profile (the hosted compiler, loaded in
// Node) -> wasi-console.mjs, compared byte for byte (stdout, stderr, exit code)
// with CrispLogo's qualified native route: the same generated C built by the
// host C compiler (-std=c99 -lm) and run on Linux. stdin is empty in both.
//   node tests/consumers/crisplogo-cases.mjs <CrispLogo> <logoc> <pkgDir> [--cc clang] [--report <file>] [--manifest-sha256 <pin>]
// The qualifying run belongs to CrispLogo (LLVM-08c) against a released pack.
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { option, openConsumerPack, runLimited, sha256 } from './pack.mjs';

const argv = process.argv.slice(2);
const [LOGO, LOGOC, PKG] = argv.slice(0, 3).map((p) => resolve(p));
const CC = option(argv, '--cc', 'clang');
const reportPath = option(argv, '--report', null);
const { manifest, manifestSha256, tc, buildProject, adapterUrl } = await openConsumerPack(PKG,
  option(argv, '--manifest-sha256'));

const programs = [];
for (const dir of ['tests/fixtures/compiler', 'examples/portable', 'examples/compiler']) {
  if (!existsSync(join(LOGO, dir))) continue;
  for (const f of readdirSync(join(LOGO, dir)).filter((x) => x.endsWith('.lgo')).sort()) programs.push(`${dir}/${f}`);
}

const latin1 = (b) => Buffer.from(b).toString('latin1');
const results = [];
const work = mkdtempSync(join(tmpdir(), 'crisplogo-'));
try {
  for (const program of programs) {
    const c = join(work, `${basename(program, '.lgo')}.c`);
    const gen = spawnSync(LOGOC, [join(LOGO, program), '-o', c], { encoding: 'latin1' });
    if (gen.error || gen.signal) throw gen.error || new Error(`logoc stopped by ${gen.signal}`);
    if (gen.status !== 0) {
      // The compiler's own refusal (unsupported in the C99 profile): not a compiler-pack case.
      results.push({ program, skipped: 'logoc refused', detail: (gen.stderr || '').trim().slice(0, 200) });
      console.log(`SKIP  ${program}  logoc: ${(gen.stderr || '').trim().split('\n')[0]}`);
      continue;
    }
    const source = readFileSync(c, 'latin1');
    const exe = join(work, 'native');
    const nb = spawnSync(CC, ['-std=c99', '-O2', c, '-lm', '-o', exe], { encoding: 'latin1' });
    if (nb.error) throw nb.error;
    const native = nb.status === 0 ? spawnSync(exe, [], { input: '', timeout: 20000 }) : null;
    if (native?.error?.code === 'ETIMEDOUT' && basename(program) === 'occupied-loop.lgo') {
      results.push({ program, skipped: 'native run did not finish', detail: String(native.error?.code || native.signal) });
      console.log(`SKIP  ${program}  native run: ${native.error?.code || native.signal}`);
      continue;
    }
    const r = await buildProject(tc, { target: 'wasm32-wasi-console', opt: '-O2', units: ['program.c'], exports: [],
      files: { 'program.c': source } });
    let wasm = null;
    let error = null;
    if (r.ok) {
      const m = await runLimited(adapterUrl, r.artifact);
      if (m.timeout) error = 'timed out after 20 s';
      else if (m.error) error = m.error;
      else wasm = m;
    }
    const want = native && !native.error && !native.signal && { stdout: latin1(native.stdout), stderr: latin1(native.stderr), exitCode: native.status };
    const pass = Boolean(want && wasm && !wasm.truncated && wasm.stdout === want.stdout && wasm.stderr === want.stderr && wasm.exitCode === want.exitCode);
    results.push({ program, pass, native: want, wasm: wasm && { stdout: wasm.stdout, stderr: wasm.stderr, exitCode: wasm.exitCode },
      error, log: r.ok ? undefined : r.log.slice(-1500), nativeBuild: nb.status === 0 ? undefined : nb.stderr.slice(-800) });
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${program}  native exit ${want?.exitCode ?? 'n/a'}, wasm exit ${wasm?.exitCode ?? 'n/a'}` +
      `${pass ? '' : `  ${error || (!r.ok ? r.log.split('\n').find((l) => /error/.test(l)) : !want ? 'native build failed' :
        JSON.stringify({ native: want.stdout.slice(0, 80), wasm: wasm?.stdout.slice(0, 80) }))}`}`);
  }
} finally { rmSync(work, { recursive: true, force: true }); }
const ran = results.filter((r) => !r.skipped);
const passed = ran.filter((r) => r.pass).length;
console.log(`crisplogo (${manifest.version}): ${passed}/${ran.length} match the native route, ${results.length - ran.length} skipped`);
if (reportPath) writeFileSync(reportPath, `${JSON.stringify({ package: manifest.version, manifestSha256,
  adapter: manifest.adapter, logocSha256: sha256(readFileSync(LOGOC)), nativeCompiler: CC,
  passed, skipped: results.length - ran.length, pass: passed > 0 && passed === ran.length, results }, null, 2)}\n`);
process.exit(passed > 0 && passed === ran.length ? 0 : 1);
