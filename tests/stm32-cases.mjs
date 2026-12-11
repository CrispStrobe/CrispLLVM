// LLVM-06 cases: C -> STM32F103 (Cortex-M3, soft float) with the
// stm32f103-console profile, run on LabWired. compile(request) -> buildProject result.
import { runStm32Elf, debugStm32Elf } from './stm32-runner.mjs';
import { RV32_EXPECTED } from './rv32-cases.mjs';
import { arithmeticVectors } from './avr-cases.mjs';

export const STM32_FILES = ['main.c', 'calc.c', 'calc.h', 'debug.c'];
const request = (files, opt, units = ['main.c', 'calc.c']) => ({ target: 'stm32f103-console', opt, units, exports: [], files });

// 64-bit and soft-float helpers come from compiler-rt's EABI sources (__aeabi_ldivmod,
// __aeabi_dadd, ...); the vectors check them against JavaScript's binary64.
export function wideVectors() {
  const pairs = [[9000000000000n, 7n], [-9000000000000n, 7n], [-9223372036854775807n, 3n], [123456789012345n, -1000n], [5n, 9000000000n]];
  const s64 = (x) => BigInt.asIntN(64, x);
  const lines = pairs.map(([a, b]) => `${s64(a / b)} ${s64(a % b)} ${s64(a * b)}`);
  const reals = [[1.5, 0.25], [-3.75, 2], [1e10, 3]];
  for (const [x, y] of reals) lines.push(String(Math.trunc((x * y + x / y - y) * 1000)));
  const source = `#include <bw_console.h>
volatile int64_t wa[] = {${pairs.map((p) => `${p[0]}LL`).join(', ')}};
volatile int64_t wb[] = {${pairs.map((p) => `${p[1]}LL`).join(', ')}};
volatile double ra[] = {${reals.map((r) => r[0].toExponential()).join(', ')}};
volatile double rb[] = {${reals.map((r) => r[1].toExponential()).join(', ')}};
int main(void) {
  for (int i = 0; i < ${pairs.length}; i++) {
    int64_t a = wa[i], b = wb[i];
    bw_put_i64(a / b); bw_putc(' '); bw_put_i64(a % b); bw_putc(' ');
    bw_put_i64((int64_t)((uint64_t)a * (uint64_t)b)); bw_putc('\\n');
  }
  for (int i = 0; i < ${reals.length}; i++) {
    double x = ra[i], y = rb[i];
    bw_put_i64((int64_t)((x * y + x / y - y) * 1000)); bw_putc('\\n');
  }
  return 0;
}
`;
  return { source, expected: `${lines.join('\n')}\n` };
}

export async function qualifyStm32({ fixture, compile }) {
  const checks = [];
  const check = (name, pass, detail = {}) => checks.push({ name, pass: !!pass, ...detail });
  const edited = { ...fixture, 'calc.h': fixture['calc.h'].replace('#define FACTOR 7', '#define FACTOR 8') };
  const artifacts = {};
  for (const opt of ['-O0', '-O2']) {
    for (const [label, files, factor] of [['original', fixture, 7], ['header-edited', edited, 8]]) {
      const r = await compile(request(files, opt));
      const run = r.ok ? await runStm32Elf(r.artifact) : null;
      artifacts[`${label}${opt}`] = r.sha256;
      check(`stm32 ${label} ${opt}: USART1 output and exit ${6 * factor}`,
        r.ok && run.halted && run.exitCode === 6 * factor && run.output === RV32_EXPECTED(factor),
        { exitCode: run?.exitCode, fault: run?.fault, output: run?.output, cycles: run?.cycles, sha256: r.sha256, log: r.ok ? undefined : r.log });
    }
  }
  const vectors = arithmeticVectors();
  const arith = await compile(request({ 'arith.c': vectors.source }, '-O2', ['arith.c']));
  const arithRun = arith.ok ? await runStm32Elf(arith.artifact) : null;
  check('stm32 32-bit multiply/divide/modulo vectors (120) match', arith.ok && arithRun.halted && arithRun.output === vectors.expected,
    { got: arithRun?.output?.slice(0, 400), log: arith.ok ? undefined : arith.log });
  const wide = wideVectors();
  const wideBuild = await compile(request({ 'wide.c': wide.source }, '-O2', ['wide.c']));
  const wideRun = wideBuild.ok ? await runStm32Elf(wideBuild.artifact) : null;
  check('stm32 64-bit integer and soft-float double vectors match', wideBuild.ok && wideRun.halted && wideRun.output === wide.expected,
    { got: wideRun?.output, want: wide.expected, log: wideBuild.ok ? undefined : wideBuild.log });
  const fault = await compile(request({ 'fault.c': '#include <bw_console.h>\nint main(void) { bw_puts("x"); return *(volatile int *)0x30000000; }\n' },
    '-O0', ['fault.c']));
  const faultRun = fault.ok ? await runStm32Elf(fault.artifact) : null;
  check('stm32 a bus fault halts in bw_fault (exception 3, HardFault), never as an exit code', fault.ok && faultRun.fault === 3 &&
    faultRun.exitCode === null, { fault: faultRun?.fault, exitCode: faultRun?.exitCode, log: fault.ok ? undefined : fault.log });
  // LLVM-14: a -O0 -g build binds a breakpoint on an authored loop line, stops
  // there once per iteration with the right values, and steps into the callee.
  const dbg = await compile({ ...request({ 'debug.c': fixture['debug.c'] }, '-O0', ['debug.c']), debug: true });
  const dbgRun = dbg.ok ? await runStm32Elf(dbg.artifact) : null;
  const breakpoint = { file: 'debug.c', line: 10, hits: 4, bodyLine: 4 };
  const session = dbg.ok ? await debugStm32Elf(dbg.artifact, breakpoint) : null;
  artifacts['debug-O0-g'] = dbg.sha256;
  check('stm32 -O0 -g build runs like the plain one (prints 30, exits 30)', dbg.ok && dbgRun.halted && dbgRun.exitCode === 30 &&
    dbgRun.output === '30\n', { exitCode: dbgRun?.exitCode, output: dbgRun?.output, log: dbg.ok ? undefined : dbg.log });
  check('stm32 debug: debug.c:10 binds under the fixed /src compilation directory', session?.bound?.file === '/src/debug.c' &&
    session.bound.line === 10, { bound: session?.bound });
  check('stm32 debug: the breakpoint stops once per iteration with total/i 0/1, 1/2, 5/3, 14/4',
    JSON.stringify(session?.stops?.map((s) => [s.function, s.line, s.vars.total, s.vars.i])) ===
    JSON.stringify([['main', 10, '0', '1'], ['main', 10, '1', '2'], ['main', 10, '5', '3'], ['main', 10, '14', '4']]),
    { stops: session?.stops });
  check('stm32 debug: step into enters square() with x = 4', session?.stepped?.function === 'square' &&
    session.stepped.line === 4 && session.stepped.vars.x === '4',
    { stepped: session?.stepped });
  // T6: require the caller as well as frame zero. In the original fixture
  // the two frames have the same value at offset zero. Separate those values
  // to catch an accidental read of main's i before square spills x.
  const frames = session?.stepped?.stack;
  check('stm32 debug: call_stack unwinds square to the call in main',
    frames?.[0]?.function === 'square' && frames[0].line === 4 &&
    frames[1]?.function === 'main' && frames[1].line === 10 &&
    session.stepped.caller?.total === '14' && session.stepped.caller?.i === '4', { frames, caller: session?.stepped?.caller });
  const changed = fixture['debug.c'].replace('square(i)', 'square(i + 10)');
  const shifted = await compile({ ...request({ 'debug.c': changed }, '-O0', ['debug.c']), debug: true });
  const body = shifted.ok ? (await debugStm32Elf(shifted.artifact, breakpoint)).stepped : null;
  check('stm32 debug: after the prologue square has x = 14 while main has i = 4',
    body?.function === 'square' && body.line === 4 && body.vars.x === '14' &&
    body.caller?.i === '4' && body.caller?.total === '434', { body, log: shifted.ok ? undefined : shifted.log });
  const plainDbg = await compile(request({ 'debug.c': fixture['debug.c'] }, '-O0', ['debug.c']));
  check('stm32 debug: without debug the request digest and artifact differ from the -g build', plainDbg.ok && dbg.ok &&
    plainDbg.sha256 !== dbg.sha256 && plainDbg.request?.digest !== dbg.request?.digest,
    { plain: plainDbg.sha256, debug: dbg.sha256 });
  const refused = await compile({ target: 'atmega328p-console', opt: '-O0', units: ['main.c', 'calc.c'], exports: [], files: fixture, debug: true });
  check('debug on a target without qualified debug information is refused, not silently ignored', !refused.ok &&
    /no qualified debug information/.test(refused.log || JSON.stringify(refused.diagnostics || [])), { log: refused.log });

  const undef = await compile(request({ ...fixture,
    'main.c': fixture['main.c'].replace('return scale(6);', 'return scale(6) + missing_helper();')
      .replace('int main(void)', 'int missing_helper(void);\n\nint main(void)') }, '-O0'));
  check('stm32 undefined symbol is an ld.lld link error naming main.c', !undef.ok && !undef.artifact &&
    undef.diagnostics.some((d) => d.code === 'undefined-symbol' && d.symbol === 'missing_helper' && d.file === 'main.c'),
    { diagnostics: undef.diagnostics });
  return { pass: checks.every((c) => c.pass), checks, artifacts };
}
