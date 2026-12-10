// LLVM-12 cases: hosted C (stdio, malloc, qsort, snprintf, math) -> wasm32-wasip1
// with the pack's wasi-libc, run on the minimal WASI console host.
import { runWasiConsole } from '../packages/runner/wasi-console.mjs';

export const WASI_FILES = ['main.c', 'stats.c', 'stats.h'];
export const WASI_STDOUT = 'sorted: -7 3 3 19 42 100\nmean=26.667 sd=36.344\nwasi/-9000000000/ff len=19 sqrt2=1.414214\nratio=42 err=18 \n';
const request = (files, opt, units = ['main.c', 'stats.c']) => ({ target: 'wasm32-wasi-console', opt, units, exports: [], files });

export async function qualifyWasi({ fixture, compile }) {
  const checks = [];
  const check = (name, pass, detail = {}) => checks.push({ name, pass: !!pass, ...detail });
  const edited = { ...fixture, 'stats.h': fixture['stats.h'].replace('#define SCALE 7', '#define SCALE 8') };
  const artifacts = {};
  for (const opt of ['-O0', '-O2']) {
    for (const [label, files, code] of [['original', fixture, 42], ['header-edited', edited, 48]]) {
      const r = await compile(request(files, opt));
      let run = null; let error = null;
      try { run = r.ok ? await runWasiConsole(r.artifact) : null; } catch (e) { error = e.message; }
      artifacts[`${label}${opt}`] = r.sha256;
      check(`wasi ${label} ${opt}: stdout, stderr and exit ${code}`,
        r.ok && run && run.exitCode === code && run.stdout === WASI_STDOUT && run.stderr === 'done\n',
        { run, error, bytes: r.artifact?.byteLength, sha256: r.sha256, log: r.ok ? undefined : r.log });
    }
  }
  const missing = await compile(request({ ...fixture, 'main.c': `#include <nope.h>\n${fixture['main.c']}` }, '-O0'));
  check('wasi missing header is a located missing-include', !missing.ok && missing.diagnostics.some((d) => d.code === 'missing-include' && d.file === 'main.c' && d.line === 1));
  const undef = await compile(request({ ...fixture,
    'main.c': fixture['main.c'].replace('return SCALE * 6;', 'return SCALE * 6 + missing_helper();')
      .replace('static int by_value', 'int missing_helper(void);\nstatic int by_value') }, '-O0'));
  check('wasi undefined symbol is a link error naming main.c', !undef.ok && !undef.artifact &&
    undef.diagnostics.some((d) => d.code === 'undefined-symbol' && d.symbol === 'missing_helper' && d.file === 'main.c'),
    { diagnostics: undef.diagnostics });
  // A program that needs an import the console does not provide is refused before it runs.
  const host = await compile(request({ 'h.c': '__attribute__((import_module("env"), import_name("beep"))) void beep(void);\nint main(void){ beep(); return 0; }\n' }, '-O0', ['h.c']));
  let refused = null;
  try { if (host.ok) await runWasiConsole(host.artifact); } catch (e) { refused = e.message; }
  check('wasi console refuses undeclared host imports', host.ok && /env\.beep/.test(refused || ''), { refused, log: host.ok ? undefined : host.log });
  return { pass: checks.every((c) => c.pass), checks, artifacts };
}
