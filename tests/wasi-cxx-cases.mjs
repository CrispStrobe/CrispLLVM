// LLVM-12 C++ cases: C++20 without exceptions, RTTI or a C++ standard library on
// the wasm32-wasi-console profile (wasi-libc + CrispLLVM's cxxrt): classes and
// virtual dispatch, templates, lambdas, constexpr, global and function-local
// statics, new/delete/new[], a C unit through extern "C". The expected output is
// the same sources built natively (clang++ -std=c++20 -fno-exceptions -fno-rtti,
// x86-64 Linux) — an independent reference for the language semantics.
import { runWasiConsole } from '../packages/runner/wasi-console.mjs';

export const CXX_FILES = ['main.cpp', 'shapes.cpp', 'shapes.h', 'legacy.c'];
const UNITS = ['main.cpp', 'shapes.cpp', 'legacy.c'];
export const CXX_STDOUT = (scale) => {
  const total = 16 + 2 * (2 + scale) + 4;
  return ['ctor first', 'ctor second', 'square 16', `rect ${2 * (2 + scale)}`, 'square 4', '~Shape', '~Shape', '~Shape',
    'ring sum=86 max=36', 'dyn[4]=12', 'checksum=11718', `counter=3 fact=3628800 total=${total}`, 'dtor second', 'dtor first', '']
    .join('\n');
};
const request = (files, opt, units = UNITS) => ({ target: 'wasm32-wasi-console', opt, units, exports: [], files });

export async function qualifyWasiCxx({ fixture, compile }) {
  const checks = [];
  const check = (name, pass, detail = {}) => checks.push({ name, pass: !!pass, ...detail });
  const edited = { ...fixture, 'shapes.h': fixture['shapes.h'].replace('#define SCALE 9', '#define SCALE 12') };
  const artifacts = {};
  for (const opt of ['-O0', '-O2']) {
    for (const [label, files, scale, code] of [['original', fixture, 9, 42], ['header-edited', edited, 12, 48]]) {
      const r = await compile(request(files, opt));
      let run = null; let error = null;
      try { run = r.ok ? await runWasiConsole(r.artifact) : null; } catch (e) { error = e.message; }
      artifacts[`${label}${opt}`] = r.sha256;
      check(`c++ ${label} ${opt}: output of the native reference and exit ${code}`,
        r.ok && run && run.exitCode === code && run.stdout === CXX_STDOUT(scale) && run.stderr === '',
        { run, error, sha256: r.sha256, log: r.ok ? undefined : r.log });
    }
  }
  const located = (r, file, line, re) => !r.ok && r.diagnostics.some((d) => d.severity === 'error' && d.file === file &&
    d.line === line && re.test(d.message));
  const withLine = (text) => ({ ...fixture, 'main.cpp': `${text}\n${fixture['main.cpp']}` });
  const thrown = await compile(request(withLine('void fail() { throw 1; }'), '-O0'));
  check('c++ throw is refused at its line (exceptions are not part of the profile)',
    located(thrown, 'main.cpp', 1, /exceptions disabled/), { diagnostics: thrown.diagnostics });
  const rtti = await compile(request(withLine('#include <typeinfo>'), '-O0'));
  check('c++ the C++ standard library is absent: <typeinfo> is a located missing include',
    !rtti.ok && rtti.diagnostics.some((d) => d.code === 'missing-include' && d.file === 'main.cpp' && d.line === 1),
    { diagnostics: rtti.diagnostics });
  const vec = await compile(request(withLine('#include <vector>'), '-O0'));
  check('c++ <vector> is a located missing include', !vec.ok && vec.diagnostics.some((d) => d.code === 'missing-include' &&
    d.file === 'main.cpp' && d.line === 1), { diagnostics: vec.diagnostics });
  const dyn = await compile(request(withLine('struct B { virtual ~B() {} }; struct D : B {}; bool is_d(B *b) { return dynamic_cast<D *>(b); }'), '-O0'));
  check('c++ dynamic_cast is refused at its line (no RTTI)', located(dyn, 'main.cpp', 1, /rtti|RTTI/), { diagnostics: dyn.diagnostics });
  // A pure virtual call stops the program. On WebAssembly it never reaches
  // __cxa_pure_virtual: the vtable slot's type (void()) differs from the call's
  // (void(A *)), so call_indirect's signature check traps first.
  const pure = await compile(request({ 'pure.cpp': `#include <stdio.h>
struct A { A() { poke(); } void poke() { hook(); } virtual void hook() = 0; virtual ~A() {} };
struct B : A { void hook() override { puts("B"); } };
int main() { B b; return 0; }
` }, '-O0', ['pure.cpp']));
  const stderr = [];
  let trap = null;
  try { if (pure.ok) await runWasiConsole(pure.artifact, { onOutput: (fd, t) => { if (fd === 2) stderr.push(t); } }); } catch (e) { trap = e; }
  check('c++ a pure virtual call traps (call_indirect signature check) instead of running on', pure.ok && trap instanceof WebAssembly.RuntimeError &&
    /signature mismatch/.test(trap.message) && !stderr.join('').includes('B'),
    { stderr: stderr.join(''), trap: trap && String(trap.message), log: pure.ok ? undefined : pure.log });
  const clash = await compile(request({ ...fixture, 'main.c': '' }, '-O0', ['main.cpp', 'main.c']));
  check('c++ two units that would share an object file are refused', !clash.ok && /same object file/.test(clash.log), { log: clash.log });
  const stm = await compile({ target: 'stm32f103-console', opt: '-O0', units: ['main.cpp'], exports: [], files: fixture });
  check('c++ units are refused on a profile without C++', !stm.ok && /not a \.c file/.test(stm.log), { log: stm.log });
  return { pass: checks.every((c) => c.pass), checks, artifacts };
}
