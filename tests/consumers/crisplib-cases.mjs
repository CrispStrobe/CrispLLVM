// LLVM-08a probe: CrispLib's own C checks (tests/<name>-c/*.c, each a hosted C89
// program that prints "... OK" and exits 0) compiled with the library's core
// sources (c/core/*.c) and headers (include/crisp, via includeDirs) by a CrispLLVM
// pack's wasm32-wasi-console profile, then run on wasi-console.mjs.
//   node tests/consumers/crisplib-cases.mjs <CrispLib checkout> <pkgDir> [--report <file>]
// The qualifying run belongs to CrispLib (LLVM-08a) against a released pack; this
// is the supplier's evidence that the profile can carry it.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadPackage } from '../../packages/core/package-loader.mjs';
import { buildProject } from '../../packages/core/llvm-core.mjs';
import { runWasiConsole } from '../../packages/runner/wasi-console.mjs';

const argv = process.argv.slice(2);
const LIB = resolve(argv[0]);
const PKG = resolve(argv[1]);
const reportPath = argv.includes('--report') ? argv[argv.indexOf('--report') + 1] : null;
const manifest = JSON.parse(readFileSync(join(PKG, 'manifest.json'), 'utf8'));
const tc = await loadPackage(manifest, {
  readBytes: async (p) => new Uint8Array(readFileSync(join(PKG, p))),
  importFactory: async (p) => import(pathToFileURL(join(PKG, p)).href),
});

const walk = (dir, base = '') => readdirSync(join(dir, base), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(dir, join(base, e.name)) : [join(base, e.name)]);
// The library at its own paths (relative includes such as ../../vendor/inih/ini.c
// resolve as in CrispLib's builds): headers, core sources and vendored sources.
const library = {};
for (const top of ['include', 'c/core', 'vendor']) {
  if (!existsSync(join(LIB, top))) continue;
  for (const f of walk(join(LIB, top))) if (/\.[ch]$/.test(f)) library[`${top}/${f}`] = readFileSync(join(LIB, top, f), 'utf8');
}
const coreNames = new Set(Object.keys(library).filter((f) => /^c\/core\/[^/]+\.c$/.test(f)).map((f) => f.slice(7, -2)));

// CrispLib's recipes link a check with its own core source and the cores it calls;
// in effect: the directory's core plus every core whose <crisp/x.h> it includes.
// Headers are followed transitively (hd44780.h includes pcf8574.h).
const linkSet = (name, text) => {
  const set = new Set(coreNames.has(name) ? [name] : []);
  const seen = new Set();
  const visit = (source) => {
    for (const m of source.matchAll(/#\s*include\s*<crisp\/([A-Za-z0-9_]+)\.h>/g)) {
      if (seen.has(m[1])) continue;
      seen.add(m[1]);
      if (coreNames.has(m[1])) set.add(m[1]);
      const header = library[`include/crisp/${m[1]}.h`];
      if (header) visit(header);
    }
  };
  visit(text);
  return [...set].map((n) => `c/core/${n}.c`);
};

const results = [];
for (const dir of readdirSync(join(LIB, 'tests')).filter((d) => d.endsWith('-c')).sort()) {
  const name = dir.slice(0, -2).replace(/-/g, '_');
  for (const check of readdirSync(join(LIB, 'tests', dir)).filter((f) => f.endsWith('.c')).sort()) {
    const path = `tests/${dir}/${check}`;
    const text = readFileSync(join(LIB, path), 'utf8');
    const units = [path, ...linkSet(name, text)];
    // Headers and vendored sources, plus only the core sources this program links
    // (the whole library exceeds the pack's default 64-file request limit).
    const files = Object.fromEntries(Object.entries(library).filter(([f]) => !f.startsWith('c/core/') || units.includes(f) ||
      f.endsWith('.h')));
    const req = { target: 'wasm32-wasi-console', opt: '-O2', units, exports: [], files: { ...files, [path]: text },
      includeDirs: ['include'] };
    const r = await buildProject(tc, req);
    let run = null;
    let error = null;
    if (r.ok) {
      try { run = await runWasiConsole(r.artifact); } catch (e) { error = String(e.message || e); }
    }
    // CrispLib's own runners treat exit status 0 as success.
    const pass = r.ok && run?.exitCode === 0;
    results.push({ case: path, units, pass, exitCode: run?.exitCode ?? null, stdout: run?.stdout?.slice(0, 200), error,
      log: r.ok ? undefined : r.log.slice(-1500) });
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${path}${pass ? '' : `  ${error || (r.ok ? `exit ${run?.exitCode}: ${run?.stdout.slice(0, 120)}` :
      r.log.split('\n').find((l) => /error/.test(l)))}`}`);
  }
}
const passed = results.filter((r) => r.pass).length;
console.log(`crisplib (${manifest.version}): ${passed}/${results.length} checks pass`);
if (reportPath) writeFileSync(reportPath, `${JSON.stringify({ package: manifest.version, results }, null, 2)}\n`);
process.exit(passed === results.length ? 0 : 1);
