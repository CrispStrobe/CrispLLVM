// LLVM-05 cases: C -> RV32 ELF with the pack's riscv32-console profile, run on
// the console machine. compile(request) -> buildProject result.
import { runRv32Elf, debugRv32Elf } from './rv32-runner.mjs';

export const RV32_FILES = ['main.c', 'calc.c', 'calc.h'];
export const RV32_EXPECTED = (factor) =>
  `sum=7\nscaled=${-6 * factor}\nratio=-1285714285714\ntally=1\n`;

const request = (files, opt) => ({ target: 'riscv32-console', opt, units: ['main.c', 'calc.c'], exports: [], files });

export async function qualifyRv32({ fixture, compile }) {
  const checks = [];
  const check = (name, pass, detail = {}) => checks.push({ name, pass: !!pass, ...detail });
  const edited = { ...fixture, 'calc.h': fixture['calc.h'].replace('#define FACTOR 7', '#define FACTOR 8') };
  const artifacts = {};
  for (const opt of ['-O0', '-O2']) {
    for (const [label, files, factor] of [['original', fixture, 7], ['header-edited', edited, 8]]) {
      const r = await compile(request(files, opt));
      let run = null;
      if (r.ok) run = runRv32Elf(r.artifact);
      artifacts[`${label}${opt}`] = r.sha256;
      check(`rv32 ${label} ${opt}: console output and exit ${6 * factor}`,
        r.ok && run.halted && run.exitCode === 6 * factor && run.output === RV32_EXPECTED(factor),
        { exitCode: run?.exitCode, output: run?.output, steps: run?.steps, segments: run?.segments, entry: run?.entry,
          bytes: r.artifact?.byteLength, sha256: r.sha256, log: r.ok ? undefined : r.log });
    }
  }
  // LLVM-14: same authored source and breakpoint as on STM32. Check the
  // debug and ordinary artifacts independently through the console machine.
  const source = fixture['debug.c'];
  const plainReq = { ...request({ 'debug.c': source }, '-O0'), units: ['debug.c'] };
  const plain = await compile(plainReq);
  const dbg = await compile({ ...plainReq, debug: true });
  artifacts['debug-O0-g'] = dbg.sha256;
  const breakpoint = { file: '/src/debug.c', line: 10 };
  const session = dbg.ok ? debugRv32Elf(dbg.artifact, breakpoint) : null;
  const run = plain.ok ? runRv32Elf(plain.artifact) : null;
  check('rv32 -O0 -g prints and exits 30 after stepping, like the plain build',
    session?.halted && session.output === '30\n' && session.exitCode === 30 &&
    run?.halted && run.output === session.output && run.exitCode === session.exitCode,
    { steps: session?.steps, exitCode: session?.exitCode, output: session?.output,
      plainLog: plain.ok ? undefined : plain.log, debugLog: dbg.ok ? undefined : dbg.log });
  check('rv32 debug: statement breakpoint binds at /src/debug.c:10', session?.bound?.pcs.length > 0,
    { bound: session?.bound });
  check('rv32 debug: four main stops with total/i 0/1, 1/2, 5/3, 14/4',
    JSON.stringify(session?.stops.map((s) => [s.function, s.line, s.vars.total, s.vars.i])) ===
    JSON.stringify([['main', 10, 0, 1], ['main', 10, 1, 2], ['main', 10, 5, 3], ['main', 10, 14, 4]]),
    { stops: session?.stops });
  check('rv32 debug: step into square() reaches line 4 with x = 4',
    session?.stepped?.function === 'square' && session.stepped.line === 4 && session.stepped.vars.x === 4,
    { stepped: session?.stepped });
  check('rv32 debug: plain build has different bytes and digest, and no breakpoint',
    plain.ok && dbg.ok && plain.sha256 !== dbg.sha256 && plain.request.digest !== dbg.request.digest &&
    debugRv32Elf(plain.artifact, breakpoint).bound === null, { plain: plain.sha256, debug: dbg.sha256 });
  // Move the statement, change the frame layout and start below zero. A
  // fixed PC or fixed stack offsets must not pass for a working debugger.
  const changed = source.replace('int32_t total = 0;', 'int32_t seed = -11;\n    int32_t total = seed;');
  const shifted = await compile({ ...plainReq, files: { 'debug.c': changed }, debug: true });
  const moved = shifted.ok ? debugRv32Elf(shifted.artifact, { ...breakpoint, line: 11 }) : null;
  check('rv32 debug: relocated loop reads signed locals from the new frame',
    moved?.halted && moved.exitCode === 19 && moved.output === '19\n' &&
    moved.bound.pcs[0] !== session?.bound?.pcs[0] && moved.stops.length === 4 &&
    moved.stops.every((s, i) => s.vars.seed === -11 && s.vars.total === [-11, -10, -6, 3][i] && s.vars.i === i + 1),
    { stops: moved?.stops, log: shifted.ok ? undefined : shifted.log });
  const optimized = await compile({ ...plainReq, opt: '-O2', debug: true });
  check('rv32 debug: optimized requests are refused before compilation',
    !optimized.ok && optimized.stage === 'request' && !optimized.artifact &&
    optimized.diagnostics.some((d) => /debug information requires -O0/.test(d.message)), { diagnostics: optimized.diagnostics });
  const syntax = await compile(request({ ...fixture, 'calc.c': fixture['calc.c'].replace('return x * FACTOR;', 'return x * FACTOR') }, '-O0'));
  check('rv32 syntax error is a located compile error with no artifact', !syntax.ok && !syntax.artifact &&
    syntax.diagnostics.some((d) => d.code === 'compile-error' && d.file === 'calc.c'), { diagnostics: syntax.diagnostics });
  const undef = await compile(request({ ...fixture,
    'main.c': fixture['main.c'].replace('return scale(6);', 'return scale(6) + missing_helper();')
      .replace('int main(void)', 'int missing_helper(void);\n\nint main(void)') }, '-O0'));
  check('rv32 undefined symbol is an ld.lld link error naming main.c', !undef.ok && !undef.artifact &&
    undef.diagnostics.some((d) => d.code === 'undefined-symbol' && d.symbol === 'missing_helper' && d.file === 'main.c'),
    { diagnostics: undef.diagnostics });
  const exportsRefused = await compile({ ...request(fixture, '-O0'), exports: ['main'] });
  check('rv32 refuses wasm-style exports', !exportsRefused.ok && exportsRefused.stage === 'request');
  return { pass: checks.every((c) => c.pass), checks, artifacts };
}
