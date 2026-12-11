// LLVM-13 cases: code completion and syntax checking from the pack's own Clang,
// with each target's real flags, include paths and runtime headers.
// compile(request) -> buildProject result (operation 'check' | 'complete').
export const ANALYZE_FILES = {
  'calc.h': '#define FACTOR 7\nint scale(int v);\nint scaled_sum(const int *v, int n);\n',
  'main.c': '#include "calc.h"\nstruct point { int x, y; };\nint main(void) {\n  struct point p = {1, 2};\n  return p.x + 0;\n}\n',
};
const base = (target, files, extra = {}) => ({ target, opt: '-O0', units: ['main.c'], exports: [], files, ...extra });
const withLine = (line, text) => ({ ...ANALYZE_FILES,
  'main.c': ANALYZE_FILES['main.c'].replace('  return p.x + 0;\n', `${text}\n  return p.x + 0;\n`) });

export async function qualifyAnalyze({ compile, targets }) {
  const checks = [];
  const check = (name, pass, detail = {}) => checks.push({ name, pass: !!pass, ...detail });
  const names = (r) => (r.items || []).map((i) => i.name);
  // Member completion after "p." on line 5.
  const member = await compile(base('wasm32-unknown-unknown', withLine(5, '  p.'), { operation: 'complete', at: { file: 'main.c', line: 5, column: 5 } }));
  check('complete: members of struct point', JSON.stringify(names(member)) === '["x","y"]' &&
    member.items.every((i) => i.returnType === 'int') && !member.artifact, { items: member.items, log: member.log });
  // Header functions with signatures, filtered by the typed prefix.
  const fn = await compile(base('wasm32-unknown-unknown', withLine(5, '  sca'), { operation: 'complete', at: { file: 'main.c', line: 5, column: 6 } }));
  const scale = (fn.items || []).find((i) => i.name === 'scale');
  check('complete: header functions by prefix, with signatures', JSON.stringify(names(fn).sort()) === '["scale","scaled_sum"]' &&
    scale?.signature === 'int scale(int v)' && JSON.stringify(scale.params) === '["int v"]', { items: fn.items });
  // Signature help uses Clang's active argument, independent of the ordinary completion list.
  const call = async (line) => compile(base('wasm32-unknown-unknown', withLine(5, line),
    { operation: 'complete', at: { file: 'main.c', line: 5, column: new TextEncoder().encode(line).length + 1 } }));
  const highlights = (result, signature, parameter) => result.signatures?.some((s) => s.signature === signature &&
    s.activeParameter === parameter && s.activeRange && s.signature.slice(...s.activeRange) === parameter);
  const first = await call('  scale(');
  check('complete: scale( highlights the first parameter', first.ok && !first.artifact && first.items.length > 0 &&
    highlights(first, 'int scale(int v)', 'int v'), { signatures: first.signatures, log: first.log });
  const second = await call('  /* Σ */ scaled_sum(&p.x, ');
  check('complete: the comma advances signature help', second.ok &&
    highlights(second, 'int scaled_sum(const int *v, int n)', 'int n'), { signatures: second.signatures, log: second.log });
  const macro = await compile(base('wasm32-unknown-unknown', withLine(5, '  FAC'), { operation: 'complete', at: { file: 'main.c', line: 5, column: 6 } }));
  check('complete: header macros', names(macro).includes('FACTOR') && macro.items.find((i) => i.name === 'FACTOR').kind === 'macro',
    { items: macro.items });
  // The target's runtime headers decide what exists.
  if (targets.includes('riscv32-console')) {
    const rv = await compile(base('riscv32-console', { 'main.c': '#include <bw_console.h>\nint main(void) {\n  bw_pu\n  return 0;\n}\n' },
      { operation: 'complete', at: { file: 'main.c', line: 3, column: 8 } }));
    check('complete: riscv32-console offers its runtime header (bw_puts, bw_putc)',
      names(rv).includes('bw_puts') && names(rv).includes('bw_putc'), { items: rv.items, log: rv.log });
  }
  if (targets.includes('wasm32-wasi-console')) {
    const overload = await compile(base('wasm32-wasi-console', {
      'main.cpp': 'int pick(int n); double pick(double d);\nint main() {\n  pick(\n}\n',
    }, { units: ['main.cpp'], operation: 'complete', at: { file: 'main.cpp', line: 3, column: 8 } }));
    check('complete: C++ overloads retain their own active parameter', overload.ok && !overload.signaturesTruncated &&
      highlights(overload, 'int pick(int n)', 'int n') && highlights(overload, 'double pick(double d)', 'double d'),
      { signatures: overload.signatures, log: overload.log });
    const src = { 'main.c': '#include <stdio.h>\nint main(void) {\n  snpr\n  return 0;\n}\n' };
    const wasi = await compile(base('wasm32-wasi-console', src, { operation: 'complete', at: { file: 'main.c', line: 3, column: 7 } }));
    const free = await compile(base('wasm32-unknown-unknown', src, { operation: 'complete', at: { file: 'main.c', line: 3, column: 7 } }));
    check('complete: wasi-libc declares snprintf; the freestanding profile has no <stdio.h>',
      names(wasi).includes('snprintf') && !names(free).includes('snprintf') &&
      free.diagnostics.some((d) => d.code === 'missing-include' && d.file === 'main.c' && d.line === 1),
      { wasi: names(wasi), free: free.diagnostics });
  }
  // check: diagnostics at their line, no artifact; a clean source checks clean.
  const bad = await compile(base('wasm32-unknown-unknown', withLine(5, '  int q = undefined_name;'), { operation: 'check' }));
  check('check: an error is located on its line and nothing is produced', !bad.ok && !bad.artifact &&
    bad.diagnostics.some((d) => d.severity === 'error' && d.file === 'main.c' && d.line === 5), { diagnostics: bad.diagnostics });
  const good = await compile(base('wasm32-unknown-unknown', ANALYZE_FILES, { operation: 'check' }));
  check('check: a clean source checks clean', good.ok && good.diagnostics.length === 0 && !good.artifact, { diagnostics: good.diagnostics });
  // Agreement with a real compile: the completed call builds.
  const used = await compile(base('wasm32-unknown-unknown', { ...ANALYZE_FILES, 'calc.c': '#include "calc.h"\nint scale(int v) { return v * FACTOR; }\nint scaled_sum(const int *v, int n) { int s = 0; while (n--) s += scale(*v++); return s; }\n',
    'main.c': '#include "calc.h"\nint main(void) {\n  return scale(6);\n}\n' }, { units: ['main.c', 'calc.c'], exports: ['main'] }));
  check('complete agrees with a real compile: the offered scale(int v) builds', used.ok && used.artifact, { log: used.log });
  // Stale results: the digest names the source state the result belongs to.
  const edited = await compile(base('wasm32-unknown-unknown', { ...withLine(5, '  sca'), 'calc.h': ANALYZE_FILES['calc.h'].replace('7', '8') },
    { operation: 'complete', at: { file: 'main.c', line: 5, column: 6 } }));
  check('complete: an edited header gives another request digest', fn.request?.digest && edited.request?.digest &&
    fn.request.digest !== edited.request.digest, { before: fn.request?.digest, after: edited.request?.digest });
  const nowhere = await compile(base('wasm32-unknown-unknown', ANALYZE_FILES, { operation: 'complete', at: { file: 'calc.h', line: 0, column: 1 } }));
  check('complete: a position outside a source unit is refused', !nowhere.ok && nowhere.stage === 'request', { log: nowhere.log });
  return { pass: checks.every((c) => c.pass), checks };
}
