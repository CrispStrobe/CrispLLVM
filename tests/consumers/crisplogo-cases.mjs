// LLVM-08c probe: CrispLogo programs -> its logoc compiler (C99 target) -> a
// CrispLLVM pack's wasm32-wasi-console profile (the hosted compiler, loaded in
// Node) -> wasi-console.mjs, compared byte for byte (stdout, stderr, exit code)
// with CrispLogo's qualified native route: the same generated C built by the
// host C compiler (-std=c99 -lm) and run on Linux. stdin is empty in both.
//   node tests/consumers/crisplogo-cases.mjs <CrispLogo> <logoc> <pkgDir> [--cc clang] [--report <file>]
// The qualifying run belongs to CrispLogo (LLVM-08c) against a released pack.
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { loadPackage } from '../../packages/core/package-loader.mjs';
import { buildProject } from '../../packages/core/llvm-core.mjs';

const argv = process.argv.slice(2);
const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const [LOGO, LOGOC, PKG] = argv.slice(0, 3).map((p) => resolve(p));
const CC = opt('--cc', 'clang');
const reportPath = opt('--report', null);
const manifest = JSON.parse(readFileSync(join(PKG, 'manifest.json'), 'utf8'));
const tc = await loadPackage(manifest, {
  readBytes: async (p) => new Uint8Array(readFileSync(join(PKG, p))),
  importFactory: async (p) => import(pathToFileURL(join(PKG, p)).href),
});

const programs = [];
for (const dir of ['tests/fixtures/compiler', 'examples/portable', 'examples/compiler']) {
  if (!existsSync(join(LOGO, dir))) continue;
  for (const f of readdirSync(join(LOGO, dir)).filter((x) => x.endsWith('.lgo')).sort()) programs.push(`${dir}/${f}`);
}

const latin1 = (b) => Buffer.from(b).toString('latin1');
// The program runs in a worker thread so a non-terminating one ends at the same
// limit as the native run (a timeout is a result like any other).
const RUNNER = new URL('../../packages/runner/wasi-console.mjs', import.meta.url).href;
const runLimited = (bytes, ms) => new Promise((done) => {
  const w = new Worker(`import(${JSON.stringify(RUNNER)}).then(async ({ runWasiConsole }) => {
    const { parentPort, workerData } = await import('node:worker_threads');
    try { parentPort.postMessage(await runWasiConsole(workerData, { stdoutEncoding: 'latin1' })); }
    catch (e) { parentPort.postMessage({ error: String(e && e.message || e) }); }
  });`, { eval: true, workerData: bytes });
  const t = setTimeout(() => { w.terminate(); done({ timeout: true }); }, ms);
  w.once('message', (m) => { clearTimeout(t); w.terminate(); done(m); });
  w.once('error', (e) => { clearTimeout(t); done({ error: String(e.message || e) }); });
});
const results = [];
const work = mkdtempSync(join(tmpdir(), 'crisplogo-'));
try {
  for (const program of programs) {
    const c = join(work, `${basename(program, '.lgo')}.c`);
    const gen = spawnSync(LOGOC, [join(LOGO, program), '-o', c], { encoding: 'latin1' });
    if (gen.status !== 0) {
      // The compiler's own refusal (unsupported in the C99 profile): not a compiler-pack case.
      results.push({ program, skipped: 'logoc refused', detail: (gen.stderr || '').trim().slice(0, 200) });
      console.log(`SKIP  ${program}  logoc: ${(gen.stderr || '').trim().split('\n')[0]}`);
      continue;
    }
    const source = readFileSync(c, 'latin1');
    const exe = join(work, 'native');
    const nb = spawnSync(CC, ['-std=c99', '-O2', c, '-lm', '-o', exe], { encoding: 'latin1' });
    const native = nb.status === 0 ? spawnSync(exe, [], { input: '', timeout: 20000 }) : null;
    if (native && (native.error || native.signal)) {
      results.push({ program, skipped: 'native run did not finish', detail: String(native.error?.code || native.signal) });
      console.log(`SKIP  ${program}  native run: ${native.error?.code || native.signal}`);
      continue;
    }
    const r = await buildProject(tc, { target: 'wasm32-wasi-console', opt: '-O2', units: ['program.c'], exports: [],
      files: { 'program.c': source } });
    let wasm = null;
    let error = null;
    if (r.ok) {
      const m = await runLimited(r.artifact, 20000);
      if (m.timeout) error = 'timed out after 20 s';
      else if (m.error) error = m.error;
      else wasm = m;
    }
    const want = native && { stdout: latin1(native.stdout), stderr: latin1(native.stderr), exitCode: native.status };
    const pass = Boolean(want && wasm && wasm.stdout === want.stdout && wasm.stderr === want.stderr && wasm.exitCode === want.exitCode);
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
if (reportPath) writeFileSync(reportPath, `${JSON.stringify({ package: manifest.version, results }, null, 2)}\n`);
process.exit(passed === ran.length ? 0 : 1);
