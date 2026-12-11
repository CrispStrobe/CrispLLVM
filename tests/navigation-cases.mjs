// LLVM-13. The same cases run with the real Node-hosted compiler and in
// the installed single-file Worker, with the package origin stopped.
export async function qualifyNavigation(compile, runExport) {
  const checks = [];
  const check = (name, pass, detail = {}) => checks.push({ name, pass: !!pass, ...detail });
  const files = {
    'include/api.h': '#ifdef __riscv\nlong scale(long);\n#else\nint scale(int);\n#endif\n',
    'use.c': '#include <api.h>\r\nint answer(void) { /* α */ return scale(6); }\r\n',
    'calc.c': '#include <api.h>\nint scale(int v) { return v * 7; }\n',
  };
  const source = { documentId: 'doc', revision: 5 };
  const at = { file: 'use.c', line: 2, column: new TextEncoder().encode('int answer(void) { /* α */ return sc').length + 1 };
  const req = { target: 'wasm32-unknown-unknown', opt: '-O0', includeDirs: ['include'],
    units: ['calc.c', 'use.c'], files, sources: { 'use.c': source }, exports: ['answer'] };
  const hover = await compile({ ...req, operation: 'hover', at });
  const go = await compile({ ...req, operation: 'definition', at });
  const built = await compile(req);
  const value = built.ok ? await runExport(built.artifact, 'answer') : null;
  check('UTF-8 hover uses the actual header, cursor, source revision and type',
    hover.ok && !hover.artifact && hover.sha256 === null && hover.at?.column === at.column &&
    hover.request.sources['use.c']?.revision === 5 && hover.symbol?.type === 'int (int)' &&
    hover.symbol.range.column === at.column - 2 && hover.symbol.range.length === 5 &&
    hover.symbol.declaration.file === 'include/api.h' && hover.symbol.declaration.line === 4 &&
    hover.timings.compile.length === 1, { symbol: hover.symbol, diagnostics: hover.diagnostics });
  check('shared header links the call to the body that computes 42',
    go.ok && !go.artifact && !go.ambiguous && go.symbol?.name === 'scale' &&
    go.definition?.file === 'calc.c' && go.definition.line === 2 && go.definition.column === 5 &&
    go.timings.compile.length === 2 && go.timings.link === null &&
    go.request.digest === hover.request.digest && go.request.digest === built.request.digest && value === 42,
    { definition: go.definition, value, diagnostics: go.diagnostics });
  const edited = await compile({ ...req, operation: 'definition', at, files: { ...files, 'calc.c': '\n' + files['calc.c'] } });
  check('editing the implementation relocates the target and invalidates the old digest',
    edited.ok && edited.definition?.line === 3 && edited.request.digest !== go.request.digest);
  const rv = await compile({ ...req, target: 'riscv32-console', exports: [], operation: 'hover', at });
  check('RV32 target macros change the selected declaration and type',
    rv.ok && rv.symbol?.type === 'long (long)' && rv.symbol.declaration.line === 2 &&
    rv.request.digest !== hover.request.digest, { symbol: rv.symbol });
  const crowded = await compile({ ...req, operation: 'definition', at, units: [...req.units, 'other.c'],
    files: { ...files, 'other.c': files['calc.c'] } });
  check('conflicting external bodies give no arbitrary jump',
    crowded.ok && crowded.ambiguous && crowded.definition === null && crowded.symbol?.name === 'scale');
  const duplicate = await compile({ ...req, operation: 'definition', at,
    files: { ...files, 'use.c': files['use.c'] + 'int scale(int n) { return n; }' } });
  check('a body in the active unit does not hide a conflicting external body',
    duplicate.ok && duplicate.ambiguous && duplicate.definition === null);
  const relative = await compile({ ...req, sources: { 'src/use.c': source }, includeDirs: [], operation: 'definition',
    units: ['src/use.c', 'lib/calc.c'], at: { ...at, file: 'src/use.c' },
    files: { 'include/api.h': files['include/api.h'],
      'src/use.c': files['use.c'].replace('<api.h>', '"../include/api.h"'),
      'lib/calc.c': files['calc.c'].replace('<api.h>', '"../include/api.h"') } });
  check('two relative paths identify the same project header',
    relative.ok && relative.symbol?.declaration.file === 'include/api.h' && relative.definition?.file === 'lib/calc.c');
  const noBody = await compile({ ...req, operation: 'definition', at,
    files: { ...files, 'calc.c': 'static int scale(int n) { return n + 7; }' } });
  check('a prototype and a private namesake never become a definition',
    noBody.ok && noBody.symbol?.declaration.file === 'include/api.h' && noBody.definition === null && !noBody.ambiguous);
  const single = (text, token, cxx = false) => {
    const file = cxx ? 'main.cpp' : 'main.c';
    const fragment = text.slice(0, text.lastIndexOf(token)).split('\n');
    return compile({ target: cxx ? 'wasm32-wasi-console' : req.target, opt: '-O0', units: [file],
      operation: 'definition', at: { file, line: fragment.length, column: new TextEncoder().encode(fragment.at(-1)).length + 1 },
      files: { [file]: new TextEncoder().encode(text) } });
  };
  const local = await single('int val;\nint main(void){int val=2;\nreturn val;}', 'val');
  check('local shadows the global', local.ok && local.symbol?.kind === 'VarDecl' && local.definition?.line === 2);
  const tentative = await single('int x;\nint x=42;\nint x;\nint f(void){return x;}', 'x');
  check('C tentative definitions resolve to the initializer',
    tentative.ok && !tentative.ambiguous && tentative.definition?.line === 2);
  const cross = (header, expr, body, token, unit = 'impl.cpp') => {
    const line = 'int main(){return ' + expr + ';}';
    return compile({ target: 'wasm32-wasi-console', opt: '-O0', units: ['main.cpp', unit],
      operation: 'definition', at: { file: 'main.cpp', line: 2, column: line.indexOf(token) + 1 },
      files: { 'api.h': header, 'main.cpp': '#include "api.h"\n' + line, [unit]: '#include "api.h"\n' + body } });
  };
  const hidden = await cross('namespace { int secret(); }', 'sizeof(secret())',
    'namespace { int secret(){return 42;} }', 'secret');
  check('anonymous namespaces never share a function across units',
    hidden.ok && hidden.symbol?.name === 'secret' && hidden.definition === null);
  const hiddenType = await cross('namespace { struct S{}; }\nS get();', 'sizeof(get())', 'S get(){return {};}', 'get');
  check('functions returning anonymous namespace types stay private',
    hiddenType.ok && hiddenType.symbol?.name === 'get' && hiddenType.definition === null);
  const method = await cross('struct S { static int get(); };', 'S::get()', 'int S::get(){return 42;}', 'get');
  check('static class methods can have external definitions',
    method.ok && method.definition?.file === 'impl.cpp' && method.definition.line === 2);
  const member = await cross('struct S { static int x; };', 'S::x', 'int S::x=42;', 'x');
  check('a static data member declaration is not its out-of-class definition',
    member.ok && member.definition?.file === 'impl.cpp' && member.definition.line === 2);
  const bridge = await cross('#ifdef __cplusplus\nextern "C"\n#endif\nint get(void);', 'get()',
    'int get(void){return 42;}', 'get', 'impl.c');
  check('C++ calls a zero-argument C definition through the shared prototype',
    bridge.ok && bridge.symbol?.type === 'int ()' && bridge.definition?.file === 'impl.c');
  const field = await single('struct S { int score; };\nint test(struct S p) { return p.score; }', 'score');
  check('member access targets the field', field.ok && field.symbol?.kind === 'FieldDecl' && field.definition?.line === 1);
  const overload = await single('namespace n {\ndouble pick(double v) {return v;}\nint pick(int v) {return v;}\n}\nint main() {return n::pick(1);}', 'pick', true);
  check('qualified C++ call resolves the selected overload',
    overload.ok && overload.symbol?.type === 'int (int)' && overload.definition?.line === 3, { symbol: overload.symbol });
  const later = await single('int get(void);\nint get(void) {return 4;}\nint get(void);', 'get');
  check('same-unit redeclarations follow Clang IDs to the body', later.ok && later.definition?.line === 2);
  const macro = await single('#define NAME score\nint score;\nint test(void) { return NAME; }', 'NAME');
  check('macro expansion is not a physical symbol', macro.ok && !macro.symbol && !macro.definition);
  const blank = await single('int counter;\n// counter', 'counter');
  check('comments do not resolve', blank.ok && !blank.symbol && !blank.definition);
  const error = await single('int main(void) { return absent; }', 'absent');
  check('diagnostics suppress partial results', !error.ok && !error.symbol && !error.definition &&
    error.diagnostics.some((d) => d.severity === 'error' && d.file === 'main.c'));
  const samples = Object.fromEntries([['hover', hover], ['definition', go], ['build', built]].map(([name, r]) =>
    [name, { ...r.memory, totalMs: r.timings.totalMs }]));
  return { pass: checks.every((c) => c.pass), checks, samples };
}
