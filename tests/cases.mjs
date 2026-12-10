// LLVM-01 acceptance cases, shared by the Node and browser-Worker harnesses.
// compile(request) -> buildProject result; run(bytes, name) -> number.

export const FIXTURE_FILES = ['main.c', 'scale.c', 'scale.h'];

function replaceOnce(text, from, to) {
  const parts = text.split(from);
  if (parts.length !== 2) throw new Error(`fixture edit expected exactly one "${from}"`);
  return parts.join(to);
}

const request = (files, opt) => ({
  target: 'wasm32-unknown-unknown', opt, units: ['main.c', 'scale.c'], exports: ['answer'], files,
});

export async function qualify({ fixture, compile, run }) {
  const checks = [];
  const check = (name, pass, detail = {}) => checks.push({ name, pass: !!pass, ...detail });
  const edited = { ...fixture, 'scale.h': replaceOnce(fixture['scale.h'], '#define FACTOR 7', '#define FACTOR 8') };
  const artifacts = {};

  for (const opt of ['-O0', '-O2']) {
    for (const [label, files, want] of [['original', fixture, 42], ['header-edited', edited, 48]]) {
      const r = await compile(request(files, opt));
      let got = null; let error = null;
      try { got = r.ok ? await run(r.artifact, 'answer') : null; } catch (e) { error = e.message; }
      artifacts[`${label}${opt}`] = r.sha256;
      check(`${label} ${opt} returns ${want}`, r.ok && got === want,
        { got, error, sha256: r.sha256, bytes: r.artifact ? r.artifact.byteLength : null,
          diagnostics: r.diagnostics, timings: r.timings, log: r.ok ? undefined : r.log });
    }
  }
  check('-O0 and -O2 agree on both fixtures',
    checks.slice(0, 4).every((c) => c.pass) && checks[0].got === checks[2].got && checks[1].got === checks[3].got);
  check('header edit changes the artifact', artifacts['original-O0'] && artifacts['original-O0'] !== artifacts['header-edited-O0']);

  // Error journeys. A failure must carry no artifact, so nothing previous can run as its result.
  const errorCases = [
    ['missing include', { ...fixture, 'main.c': `#include "nope.h"\n${fixture['main.c']}` },
      { stage: 'compile', code: 'missing-include', file: 'main.c', line: 1 }],
    ['syntax error', { ...fixture, 'scale.c': replaceOnce(fixture['scale.c'], 'x * FACTOR;', 'x * FACTOR') },
      { stage: 'compile', code: 'compile-error', file: 'scale.c', line: 3 }],
    ['undefined symbol', {
      ...fixture,
      'main.c': replaceOnce(fixture['main.c'], 'return scale(6);', 'return scale(6) + missing_helper();')
        .replace('int32_t answer', 'int32_t missing_helper(void);\n\nint32_t answer'),
    }, { stage: 'link', code: 'undefined-symbol', symbol: 'missing_helper', file: 'main.c' }],
  ];
  for (const [label, files, want] of errorCases) {
    const r = await compile(request(files, '-O0'));
    const d = (r.diagnostics || []).find((x) => x.severity === 'error' && x.code === want.code);
    const fieldsMatch = d && Object.entries(want).every(([k, v]) => k === 'stage' ? r.stage === v && d.stage === v : d[k] === v);
    let ranPrevious = false;
    try { await run(r.artifact, 'answer'); ranPrevious = true; } catch { /* refused, as required */ }
    check(`${label} is reported as ${want.stage}/${want.code}`, !r.ok && fieldsMatch && !r.artifact && !ranPrevious,
      { stage: r.stage, diagnostic: d || null, diagnostics: r.diagnostics, artifact: !!r.artifact, ranPrevious });
  }

  // Recovery: a good build straight after the failures still produces 42.
  const again = await compile(request(fixture, '-O0'));
  let gotAgain = null;
  try { gotAgain = again.ok ? await run(again.artifact, 'answer') : null; } catch { /* fall through */ }
  check('a successful build after failures returns 42 with the original bytes',
    gotAgain === 42 && again.sha256 === artifacts['original-O0'], { got: gotAgain, sha256: again.sha256 });

  return { pass: checks.every((c) => c.pass), checks, artifacts };
}
