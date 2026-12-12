#!/usr/bin/env node
// Run the LLVM-01 cases against a package under Node, and against the native
// reference toolchain built from the same source revision.
//   node tests/node-qualify.mjs <pkgDir> [--native <nativeDir>] [--report <file>]
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync, readdirSync, realpathSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { loadPackage } from '../packages/core/package-loader.mjs';
import { buildProject, sha256Hex, TARGETS, debugFlagsFor, CXX_UNIT, objectName } from '../packages/core/llvm-core.mjs';
import { runExport } from '../packages/runner/freestanding-runner.mjs';
import { qualify, FIXTURE_FILES } from './cases.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const pkg = resolve(args[0]);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
// Clang resolves symlinks when locating resource headers. Map that same path
// in the DWARF so a toolchain reached through a symlink gives identical bytes.
const nativeDir = opt('--native') && realpathSync(opt('--native'));
const reportPath = opt('--report');

const fixture = Object.fromEntries(FIXTURE_FILES.map((f) => [f, readFileSync(join(ROOT, 'fixtures/two-file', f), 'utf8')]));
const manifestBytes = readFileSync(join(pkg, 'manifest.json'));
const manifest = JSON.parse(manifestBytes);
const tc = await loadPackage(manifest, {
  readBytes: async (p) => new Uint8Array(readFileSync(join(pkg, p))),
  importFactory: async (p) => import(pathToFileURL(join(pkg, p)).href),
});
const wasmHosted = await qualify({ fixture, compile: (r) => buildProject(tc, r), run: runExport });
const report = { host: `node ${process.version}`, package: manifest.version, manifestSha256: await sha256Hex(manifestBytes),
  loadMs: tc.loadMs, wasmHosted };
// LLVM-13: completion and checking through the same compiler and target headers.
const { qualifyAnalyze } = await import('./analyze-cases.mjs');
const analyze = await qualifyAnalyze({ compile: (r) => buildProject(tc, r), targets: Object.keys(manifest.targets || {}) });
report.analyze = analyze;
const { qualifyNavigation } = await import('./navigation-cases.mjs');
report.navigation = await qualifyNavigation((r) => buildProject(tc, r), runExport);

// LLVM-05: only for packs that declare the riscv32-console target.
const hasRv32 = Boolean(manifest.targets && manifest.targets['riscv32-console']);
let rv32 = null;
let rv32Fixture = null;
let qualifyRv32 = null;
let runRv32Elf = null;
if (hasRv32) {
  ({ qualifyRv32 } = await import('./rv32-cases.mjs'));
  ({ runRv32Elf } = await import('./rv32-runner.mjs'));
  const { RV32_FILES } = await import('./rv32-cases.mjs');
  rv32Fixture = Object.fromEntries(RV32_FILES.map((f) => [f, readFileSync(join(ROOT, 'fixtures/rv32', f), 'utf8')]));
  // Use exactly the same source and authored breakpoint as the LabWired test.
  rv32Fixture['debug.c'] = readFileSync(join(ROOT, 'fixtures/stm32/debug.c'), 'utf8');
  rv32 = await qualifyRv32({ fixture: rv32Fixture, compile: (r) => buildProject(tc, r) });
  report.rv32 = rv32;
}
// LLVM-12: only for packs that declare the wasm32-wasi-console target.
const hasWasi = Boolean(manifest.targets && manifest.targets['wasm32-wasi-console']);
const hostCxx = process.env.LIBCXX_CXX || 'clang++';
let wasiResult = null;
let cxxResult = null;
let cxxFixture = null;
let wasiFixture = null;
if (hasWasi) {
  const { qualifyWasi, WASI_FILES } = await import('./wasi-cases.mjs');
  wasiFixture = Object.fromEntries(WASI_FILES.map((f) => [f, readFileSync(join(ROOT, 'fixtures/wasi', f), 'utf8')]));
  wasiResult = await qualifyWasi({ fixture: wasiFixture, compile: (r) => buildProject(tc, r) });
  report.wasi = wasiResult;
  if (manifest.targets['wasm32-wasi-console'].stdin) {
    const { qualifyStdin } = await import('./wasi-input-cases.mjs');
    const { runWasiConsole } = await import('../packages/runner/wasi-console.mjs');
    report.stdin = await qualifyStdin(req => buildProject(tc, req), runWasiConsole);
  }
  // LLVM-12 C++ on the same profile, where the pack carries its runtime.
  if (manifest.files.some((f) => f.path === 'runtime/wasm32-wasi-console/lib/libcxxrt-lite.a')) {
    const { qualifyWasiCxx, CXX_FILES } = await import('./wasi-cxx-cases.mjs');
    cxxFixture = Object.fromEntries(CXX_FILES.map((f) => [f, readFileSync(join(ROOT, 'fixtures/wasi-cxx', f), 'utf8')]));
    cxxResult = await qualifyWasiCxx({ fixture: cxxFixture, compile: (r) => buildProject(tc, r) });
    report.cxx = cxxResult;
  }
  if (manifest.targets['wasm32-wasi-console'].libcxx) {
    const { LIBCXX_FILES, qualifyWasiLibcxx } = await import('./wasi-libcxx-cases.mjs');
    const { runWasiConsole } = await import('../packages/runner/wasi-console.mjs');
    report.libcxx = await qualifyWasiLibcxx({
      fixture: Object.fromEntries(LIBCXX_FILES.map((f) => [f, readFileSync(join(ROOT, 'fixtures/wasi-libcxx', f), 'utf8')])),
      compile: (r) => buildProject(tc, r),
      run: (artifact) => runWasiConsole(artifact, { stdoutEncoding: 'latin1' }),
      nativeBuild: nativeDir ? nativeBuild : null, hostReference,
    });
    if (nativeDir) report.libcxx.hostCompiler = spawnSync(hostCxx, ['--version'], { encoding: 'utf8' }).stdout?.trim();
    console.log('libc++ measurements', JSON.stringify(report.libcxx.measurements));
    console.log('libc++ reference', report.libcxx.hostCompiler);
  }
}
// LLVM-07: only for packs that declare the atmega328p-console target.
const hasAvr = Boolean(manifest.targets && manifest.targets['atmega328p-console']);
let avrResult = null;
let avrFixture = null;
let runAvrHex = null;
if (hasAvr) {
  const { qualifyAvr, AVR_FILES } = await import('./avr-cases.mjs');
  ({ runAvrHex } = await import('./avr-runner.mjs'));
  avrFixture = Object.fromEntries(AVR_FILES.map((f) => [f, readFileSync(join(ROOT, 'fixtures/avr', f), 'utf8')]));
  avrResult = await qualifyAvr({ fixture: avrFixture, compile: (r) => buildProject(tc, r) });
  report.avr = avrResult;
}

// LLVM-06: only for packs that declare the stm32f103-console target (LabWired engine: LABWIRED_WASM).
const hasStm32 = Boolean(manifest.targets && manifest.targets['stm32f103-console']);
let stm32Result = null;
let stm32Fixture = null;
let runStm32Elf = null;
if (hasStm32) {
  const { qualifyStm32, STM32_FILES } = await import('./stm32-cases.mjs');
  ({ runStm32Elf } = await import('./stm32-runner.mjs'));
  stm32Fixture = Object.fromEntries(STM32_FILES.map((f) => [f, readFileSync(join(ROOT, 'fixtures/stm32', f), 'utf8')]));
  stm32Result = await qualifyStm32({ fixture: stm32Fixture, compile: (r) => buildProject(tc, r) });
  report.stm32 = stm32Result;
}

// Independent native executable. Keep the console comparison byte-preserving
// (Latin-1 in both runners) and accept the fixture's deliberate nonzero exit.
function hostReference(req) {
  const dir = mkdtempSync(join(tmpdir(), 'crispllvm-libcxx-'));
  try {
    for (const [p, text] of Object.entries(req.files)) writeFileSync(join(dir, p), text);
    execFileSync(hostCxx, ['-stdlib=libc++', '-std=c++20', '-fno-exceptions', '-fno-rtti', '-fno-threadsafe-statics',
      req.opt, ...req.units, '-o', 'words'], { cwd: dir, stdio: 'pipe' });
    const result = spawnSync(join(dir, 'words'), [], { cwd: dir, encoding: 'latin1', timeout: 10000 });
    if (result.error) throw result.error;
    return { stdout: result.stdout, stderr: result.stderr, exitCode: result.status, signal: result.signal };
  } catch (e) {
    return { error: String(e.stderr || e.message).slice(0, 3000) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// Native reference: identical driver arguments, real subprocesses.
async function nativeBuild(req) {
  const dir = mkdtempSync(join(tmpdir(), 'crispllvm-native-'));
  try {
    for (const [p, t] of Object.entries(req.files)) writeFileSync(join(dir, p), t);
    const target = TARGETS[req.target];
    const cxx = req.cxxLibrary === 'libc++' ? target.libcxx : target.cxx;
    // Same profile arguments; /runtime/ is the native build's runtime directory.
    // Also inside options: --sysroot=/runtime/..., -L/runtime/...
    const mapRuntime = (args) => args.map((a) => a.replace(/^(--sysroot=|-L|)\/runtime\//, `$1${join(nativeDir, 'runtime')}/`));
    // A debug build records header paths: name them as the browser host does.
    const resourceDir = join(nativeDir, 'lib/clang', readdirSync(join(nativeDir, 'lib/clang'))[0]);
    const debugArgs = req.debug ? [...debugFlagsFor(target), `-fdebug-prefix-map=${join(nativeDir, 'runtime')}=/runtime`,
      `-fdebug-prefix-map=${resourceDir}=/resource`] : [];
    const objs = [];
    for (const u of req.units) {
      const o = objectName(u);
      execFileSync(join(nativeDir, 'bin/clang'), [...mapRuntime(target.clang), ...(CXX_UNIT.test(u) ? mapRuntime(cxx.flags) : []),
        ...(req.includeDirs || []).map((d) => `-I${d}`),
        '-fno-color-diagnostics', req.opt, ...debugArgs, '-c', u, '-o', o],
        { cwd: dir, stdio: 'pipe' });
      objs.push(o);
    }
    const linker = target.linker === 'wasm-ld' ? 'wasm-ld' : 'ld.lld';
    execFileSync(join(nativeDir, 'bin/lld'), ['-flavor', linker === 'wasm-ld' ? 'wasm' : 'gnu', ...mapRuntime(target.lld),
      ...req.exports.map((e) => `--export=${e}`), ...objs,
      ...(req.units.some((u) => CXX_UNIT.test(u)) ? mapRuntime(cxx.lldBefore) : []), ...mapRuntime(target.lldAfter), '-o', target.output],
      { cwd: dir, stdio: 'pipe' });
    const artifact = new Uint8Array(readFileSync(join(dir, target.output)));
    return { ok: true, artifact, sha256: await sha256Hex(artifact), diagnostics: [] };
  } catch (e) {
    return { ok: false, artifact: null, sha256: null, stage: 'native', log: String(e.stderr || e.message),
      diagnostics: [] };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

let pass = wasmHosted.pass && analyze.pass && report.navigation.pass && (!report.stdin || report.stdin.pass) &&
  (!rv32 || rv32.pass) && (!avrResult || avrResult.pass) && (!wasiResult || wasiResult.pass) &&
  (!stm32Result || stm32Result.pass) && (!cxxResult || cxxResult.pass) && (!report.libcxx || report.libcxx.pass);
if (nativeDir) {
  if (!existsSync(join(nativeDir, 'bin/clang'))) throw new Error(`no native toolchain in ${nativeDir}`);
  const native = { checks: [], artifacts: {} };
  if (report.stdin) {
    const { inputRequest } = await import('./wasi-input-cases.mjs');
    const reference = await nativeBuild(inputRequest());
    native.artifacts.stdin = reference.sha256;
    native.checks.push({ name: 'native WASI stdin bytes identical to wasm-hosted',
      pass: reference.ok && reference.sha256 === report.stdin.sha256, log: reference.log,
      native: reference.sha256, wasmHosted: report.stdin.sha256 });
  }
  const edited = { ...fixture, 'scale.h': fixture['scale.h'].replace('#define FACTOR 7', '#define FACTOR 8') };
  for (const optLevel of ['-O0', '-O2']) {
    for (const [label, files, want] of [['original', fixture, 42], ['header-edited', edited, 48]]) {
      const key = `${label}${optLevel}`;
      const r = await nativeBuild({ target: 'wasm32-unknown-unknown', opt: optLevel, units: ['main.c', 'scale.c'], exports: ['answer'], files });
      const got = r.ok ? await runExport(r.artifact, 'answer') : null;
      native.artifacts[key] = r.sha256;
      native.checks.push({ name: `native ${key} returns ${want}`, pass: got === want, got, log: r.log });
      native.checks.push({ name: `native ${key} result agrees with browser-hosted`, pass: got === want && wasmHosted.checks.some((c) => c.name === `${label} ${optLevel} returns ${want}` && c.got === got) });
      // Gated since run 48534236180: the browser-hosted and native compilers, built
      // from the same source, emit identical bytes for the fixture.
      native.checks.push({ name: `native ${key} bytes identical to wasm-hosted`,
        pass: r.sha256 === wasmHosted.artifacts[key], native: r.sha256, wasmHosted: wasmHosted.artifacts[key] });
    }
  }
  if (hasRv32) {
    const edited = { ...rv32Fixture, 'calc.h': rv32Fixture['calc.h'].replace('#define FACTOR 7', '#define FACTOR 8') };
    for (const optLevel of ['-O0', '-O2']) {
      for (const [label, files, want] of [['original', rv32Fixture, 42], ['header-edited', edited, 48]]) {
        const key = `${label}${optLevel}`;
        const r = await nativeBuild({ target: 'riscv32-console', opt: optLevel, units: ['main.c', 'calc.c'], exports: [], files });
        const run = r.ok ? runRv32Elf(r.artifact) : null;
        native.checks.push({ name: `native rv32 ${key} exits ${want}`, pass: run?.exitCode === want, exitCode: run?.exitCode, log: r.log });
        native.checks.push({ name: `native rv32 ${key} bytes identical to wasm-hosted`,
          pass: r.sha256 === rv32.artifacts[key], native: r.sha256, wasmHosted: rv32.artifacts[key] });
      }
    }
    const r = await nativeBuild({ target: 'riscv32-console', opt: '-O0', units: ['debug.c'], exports: [], debug: true,
      files: { 'debug.c': rv32Fixture['debug.c'] } });
    native.checks.push({ name: 'native rv32 debug-O0-g bytes identical to wasm-hosted (DWARF included)',
      pass: r.ok && r.sha256 === rv32.artifacts['debug-O0-g'], native: r.sha256, wasmHosted: rv32.artifacts['debug-O0-g'], log: r.log });
  }
  if (hasWasi) {
    const { runWasiConsole } = await import('../packages/runner/wasi-console.mjs');
    const edited = { ...wasiFixture, 'stats.h': wasiFixture['stats.h'].replace('#define SCALE 7', '#define SCALE 8') };
    for (const optLevel of ['-O0', '-O2']) {
      for (const [label, files, want] of [['original', wasiFixture, 42], ['header-edited', edited, 48]]) {
        const key = `${label}${optLevel}`;
        const r = await nativeBuild({ target: 'wasm32-wasi-console', opt: optLevel, units: ['main.c', 'stats.c'], exports: [], files });
        const run = r.ok ? await runWasiConsole(r.artifact) : null;
        native.checks.push({ name: `native wasi ${key} exits ${want}`, pass: run?.exitCode === want, exitCode: run?.exitCode, log: r.log });
        native.checks.push({ name: `native wasi ${key} bytes identical to wasm-hosted`,
          pass: r.sha256 === wasiResult.artifacts[key], native: r.sha256, wasmHosted: wasiResult.artifacts[key] });
      }
    }
  }
  if (cxxResult) {
    const edited = { ...cxxFixture, 'shapes.h': cxxFixture['shapes.h'].replace('#define SCALE 9', '#define SCALE 12') };
    for (const optLevel of ['-O0', '-O2']) {
      for (const [label, files, want] of [['original', cxxFixture, 42], ['header-edited', edited, 48]]) {
        const key = `${label}${optLevel}`;
        const r = await nativeBuild({ target: 'wasm32-wasi-console', opt: optLevel, units: ['main.cpp', 'shapes.cpp', 'legacy.c'],
          exports: [], files });
        const { runWasiConsole } = await import('../packages/runner/wasi-console.mjs');
        const run = r.ok ? await runWasiConsole(r.artifact) : null;
        native.checks.push({ name: `native c++ ${key} exits ${want}`, pass: run?.exitCode === want, exitCode: run?.exitCode, log: r.log });
        native.checks.push({ name: `native c++ ${key} bytes identical to wasm-hosted`,
          pass: r.sha256 === cxxResult.artifacts[key], native: r.sha256, wasmHosted: cxxResult.artifacts[key] });
      }
    }
  }
  if (hasAvr) {
    const { elfToIntelHex } = await import('../packages/core/llvm-core.mjs');
    const edited = { ...avrFixture, 'calc.h': avrFixture['calc.h'].replace('#define FACTOR 7', '#define FACTOR 8') };
    for (const optLevel of ['-O0', '-Os']) {
      for (const [label, files, want] of [['original', avrFixture, 42], ['header-edited', edited, 48]]) {
        const key = `${label}${optLevel}`;
        const r = await nativeBuild({ target: 'atmega328p-console', opt: optLevel, units: ['main.c', 'calc.c'], exports: [], files });
        const run = r.ok ? runAvrHex(elfToIntelHex(r.artifact)) : null;
        native.checks.push({ name: `native avr ${key} exits ${want}`, pass: run?.exitCode === want, exitCode: run?.exitCode, log: r.log });
        native.checks.push({ name: `native avr ${key} bytes identical to wasm-hosted`,
          pass: r.sha256 === avrResult.artifacts[key], native: r.sha256, wasmHosted: avrResult.artifacts[key] });
      }
    }
  }
  if (hasStm32) {
    const edited = { ...stm32Fixture, 'calc.h': stm32Fixture['calc.h'].replace('#define FACTOR 7', '#define FACTOR 8') };
    for (const optLevel of ['-O0', '-O2']) {
      for (const [label, files, want] of [['original', stm32Fixture, 42], ['header-edited', edited, 48]]) {
        const key = `${label}${optLevel}`;
        const r = await nativeBuild({ target: 'stm32f103-console', opt: optLevel, units: ['main.c', 'calc.c'], exports: [], files });
        const run = r.ok ? await runStm32Elf(r.artifact) : null;
        native.checks.push({ name: `native stm32 ${key} exits ${want}`, pass: run?.exitCode === want, exitCode: run?.exitCode, log: r.log });
        native.checks.push({ name: `native stm32 ${key} bytes identical to wasm-hosted`,
          pass: r.sha256 === stm32Result.artifacts[key], native: r.sha256, wasmHosted: stm32Result.artifacts[key] });
      }
    }
  }
  if (hasStm32) {
    const r = await nativeBuild({ target: 'stm32f103-console', opt: '-O0', units: ['debug.c'], exports: [], debug: true,
      files: { 'debug.c': stm32Fixture['debug.c'] } });
    native.checks.push({ name: 'native stm32 debug-O0-g bytes identical to wasm-hosted (DWARF included)',
      pass: r.ok && r.sha256 === stm32Result.artifacts['debug-O0-g'], native: r.sha256, wasmHosted: stm32Result.artifacts['debug-O0-g'], log: r.log });
  }
  native.version = readFileSync(join(nativeDir, 'VERSION.txt'), 'utf8').trim();
  report.native = native;
  pass = pass && native.checks.every((c) => c.pass || c.informational);
}

report.pass = pass;
if (reportPath) writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
for (const c of [...wasmHosted.checks, ...(rv32 ? rv32.checks : []), ...(avrResult ? avrResult.checks : []), ...(wasiResult ? wasiResult.checks : []),
  ...(stm32Result ? stm32Result.checks : []),
  ...(cxxResult ? cxxResult.checks : []),
  ...(report.libcxx?.checks || []),
  ...(report.stdin?.checks || []).map(c => ({ ...c, name: 'WASI stdin ' + c.name })),
  ...analyze.checks,
  ...report.navigation.checks,
  ...(report.native ? report.native.checks : [])]) {
  console.log(`${c.pass ? 'PASS' : c.informational ? 'INFO' : 'FAIL'}  ${c.name}`);
  if (!c.pass && !c.informational) console.log(JSON.stringify(c, null, 2));
}
console.log(pass ? 'node qualification: PASS' : 'node qualification: FAIL');
process.exit(pass ? 0 : 1);
