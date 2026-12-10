// LLVM-07 cases: integer C -> ATmega328P (Uno) with the atmega328p-console profile,
// run from Intel HEX on avr8js. compile(request) -> buildProject result.
import { runAvrHex } from './avr-runner.mjs';
import { RV32_EXPECTED } from './rv32-cases.mjs';

export const AVR_FILES = ['main.c', 'calc.c', 'calc.h'];
const request = (files, opt, units = ['main.c', 'calc.c']) => ({ target: 'atmega328p-console', opt, units, exports: [], files });

// 32-bit multiply/divide/modulo vectors: the helpers Clang calls with libgcc's
// register convention are CrispLLVM's own; this is their regression.
export function arithmeticVectors() {
  let seed = 12345;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed; };
  const pairs = [[2147483647, 1], [-2147483648, 1], [-2147483648, 2], [-1, 1], [7, -2], [-7, 2], [-7, -2], [0, 5],
    [123456789, 10], [-123456789, 10], [2147483647, -1], [-1000003, 7], [65536, 255], [-65537, -256], [1, 2147483647], [-2147483647, 3]];
  while (pairs.length < 24) { const b = rnd() | 0; pairs.push([rnd() | 0, b === 0 ? 3 : (b >> (rnd() & 15)) || 1]); }
  const lit = (v) => (v === -2147483648 ? '(-2147483647 - 1)' : String(v));
  const s32 = (x) => BigInt.asIntN(32, BigInt(x));
  const u32 = (x) => BigInt.asUintN(32, BigInt(x));
  const expected = pairs.map(([a, b]) => [s32(a) / s32(b), s32(a) % s32(b), u32(a) / u32(b), u32(a) % u32(b), s32(a) * s32(b)]
    .map((v) => Number(BigInt.asIntN(32, v))));
  const source = `#include <bw_console.h>
#define N ${pairs.length}
volatile int32_t va[N] = {${pairs.map((p) => lit(p[0])).join(', ')}};
volatile int32_t vb[N] = {${pairs.map((p) => lit(p[1])).join(', ')}};
int main(void) {
  for (int i = 0; i < N; i++) {
    int32_t a = va[i], b = vb[i];
    bw_put_i32(a / b); bw_putc(' '); bw_put_i32(a % b); bw_putc(' ');
    bw_put_i32((int32_t)((uint32_t)a / (uint32_t)b)); bw_putc(' ');
    bw_put_i32((int32_t)((uint32_t)a % (uint32_t)b)); bw_putc(' ');
    bw_put_i32((int32_t)((uint32_t)a * (uint32_t)b)); bw_putc('\\n');
  }
  return 0;
}
`;
  return { source, expected: expected.map((row) => row.join(' ')).join('\n') + '\n' };
}

export async function qualifyAvr({ fixture, compile }) {
  const checks = [];
  const check = (name, pass, detail = {}) => checks.push({ name, pass: !!pass, ...detail });
  const edited = { ...fixture, 'calc.h': fixture['calc.h'].replace('#define FACTOR 7', '#define FACTOR 8') };
  const artifacts = {};
  for (const opt of ['-O0', '-Os']) {
    for (const [label, files, factor] of [['original', fixture, 7], ['header-edited', edited, 8]]) {
      const r = await compile(request(files, opt));
      const run = r.ok ? runAvrHex(r.hex) : null;
      artifacts[`${label}${opt}`] = r.sha256;
      check(`avr ${label} ${opt}: USART output and exit ${6 * factor}`,
        r.ok && typeof r.hex === 'string' && run.halted && run.exitCode === 6 * factor && run.output === RV32_EXPECTED(factor),
        { exitCode: run?.exitCode, output: run?.output, cycles: run?.cycles, sha256: r.sha256, log: r.ok ? undefined : r.log });
    }
  }
  const vectors = arithmeticVectors();
  const arith = await compile(request({ 'arith.c': vectors.source }, '-Os', ['arith.c']));
  const arithRun = arith.ok ? runAvrHex(arith.hex, { maxCycles: 200_000_000 }) : null;
  check('avr 32-bit multiply/divide/modulo vectors (120) match', arith.ok && arithRun.halted && arithRun.output === vectors.expected,
    { got: arithRun?.output?.slice(0, 400), log: arith.ok ? undefined : arith.log });
  const undef = await compile(request({ ...fixture,
    'main.c': fixture['main.c'].replace('return scale(6);', 'return scale(6) + missing_helper();')
      .replace('int main(void)', 'int missing_helper(void);\n\nint main(void)') }, '-O0'));
  check('avr undefined symbol is an ld.lld link error naming main.c', !undef.ok && !undef.hex &&
    undef.diagnostics.some((d) => d.code === 'undefined-symbol' && d.symbol === 'missing_helper' && d.file === 'main.c'),
    { diagnostics: undef.diagnostics });
  return { pass: checks.every((c) => c.pass), checks, artifacts };
}
