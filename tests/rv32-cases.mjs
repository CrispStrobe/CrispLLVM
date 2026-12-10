// LLVM-05 cases: C -> RV32 ELF with the pack's riscv32-console profile, run on
// the console machine. compile(request) -> buildProject result.
import { runRv32Elf } from './rv32-runner.mjs';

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
