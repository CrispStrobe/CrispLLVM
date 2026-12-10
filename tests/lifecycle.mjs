// LLVM-02 lifecycle cases. Browser only: they drive the real Worker host.
// ctx: { createCompiler, CompileStopped, runExport, requestDigest, pkgUrl, fixture }

const base = (files, units, exports, extra = {}) => ({
  target: 'wasm32-unknown-unknown', opt: '-O0', units, exports, files, ...extra,
});

// A translation unit that keeps -O2 Clang busy for a few seconds.
function slowSource(n = 6000) {
  let s = '';
  for (let i = 0; i < n; i++) {
    s += `int s${i}(int x){int a=x;for(int j=0;j<${(i % 7) + 3};j++){a=a*${i % 13 + 3}+j^(a>>${i % 5 + 1});}return a;}\n`;
  }
  return `${s}int slow(void){return s1(2);}\n`;
}

// Resolve to the error a promise rejects with, or to its value.
async function stopped(promise) {
  try { return await promise; } catch (e) { return e; }
}

export async function lifecycle(ctx) {
  const { createCompiler, runExport, requestDigest, pkgUrl, fixture } = ctx;
  const checks = [];
  const check = (name, pass, detail = {}) => checks.push({ name, pass: !!pass, ...detail });
  const fixtureRequest = base(fixture, ['main.c', 'scale.c'], ['answer']);
  const memoryPeaks = [];

  const compiler = createCompiler(pkgUrl);
  const caps = await compiler.capabilities();
  check('capability discovery', caps.targets.includes('wasm32-unknown-unknown') && caps.optLevels.includes('-O2')
    && /^[0-9a-f]{64}$/.test(caps.package.manifestSha256) && caps.limits.maxFiles > 0, { capabilities: caps });

  // 1. 100 sequential jobs alternating success and failure. Each job uses its own
  //    file, symbol, document ID and revision, so any cross-job leak is visible.
  const soak = { jobs: 100, failures: [] };
  for (let k = 0; k < soak.jobs; k++) {
    const good = k % 2 === 0;
    const file = `unit${k}.c`;
    const src = good ? `int f${k}(void){return ${k};}\n` : `int missing_${k}(void);\nint f${k}(void){return missing_${k}();}\n`;
    const req = base({ [file]: src }, [file], [`f${k}`], { sources: { [file]: { documentId: `doc-${k}`, revision: k } } });
    const job = compiler.submit(req);
    const r = await job.result;
    if (r.memory) memoryPeaks.push(r.memory.peakBytes);
    const problems = [];
    if (r.jobId !== job.id) problems.push(`result for ${r.jobId}, expected ${job.id}`);
    if (r.request.digest !== await requestDigest(req)) problems.push('request digest mismatch');
    if (r.request.sources[file]?.documentId !== `doc-${k}` || r.request.sources[file]?.revision !== k) problems.push('source identity not echoed');
    const foreign = new RegExp(`unit(?!${k}\\b)\\d+\\.c|missing_(?!${k}\\b)\\d+`);
    if (foreign.test(r.log) || r.diagnostics.some((d) => foreign.test(JSON.stringify(d)))) problems.push('mentions another job');
    if (good) {
      if (!r.ok) problems.push(`expected success: ${r.log}`);
      else if (await runExport(r.artifact, `f${k}`) !== k) problems.push('wrong value');
    } else {
      const d = r.diagnostics.find((x) => x.code === 'undefined-symbol');
      if (r.ok || r.artifact) problems.push('failing job produced an artifact');
      if (!d || d.symbol !== `missing_${k}` || d.file !== file) problems.push('wrong diagnostic');
    }
    if (problems.length) soak.failures.push({ k, problems });
  }
  check('100 alternating jobs stay isolated', soak.failures.length === 0, soak);

  // Files from earlier jobs are not visible to later ones.
  const leak = await compiler.compile(base({ 'probe.c': '#include "unit0.c"\nint p(void){return f0();}\n' }, ['probe.c'], ['p']));
  check('earlier job files are not visible', !leak.ok && leak.diagnostics.some((d) => d.code === 'missing-include'),
    { diagnostics: leak.diagnostics });

  // 2. Stop a running job; Stop settles within 1 s; the next job succeeds in a fresh Worker.
  const slowReq = { ...base({ 'slow.c': slowSource() }, ['slow.c'], ['slow']), opt: '-O2' };
  const before = compiler.stats;
  const slowJob = compiler.submit(slowReq);
  const queued = compiler.submit(fixtureRequest);
  let slowSettled = false;
  slowJob.result.then(() => { slowSettled = true; }, () => { slowSettled = true; });
  await new Promise((r) => setTimeout(r, 400));
  const cancelledQueued = compiler.cancel(queued.id);
  const queuedErr = await stopped(queued.result);
  check('cancelling a queued job removes it', cancelledQueued && queuedErr?.code === 'cancelled', { error: queuedErr?.message });
  const wasRunning = !slowSettled && compiler.stats.running === slowJob.id;
  const t0 = performance.now();
  slowJob.cancel();
  const slowErr = await stopped(slowJob.result);
  const stopMs = performance.now() - t0;
  check('Stop terminates the running job within 1 s', wasRunning && slowErr?.code === 'cancelled' && stopMs < 1000,
    { wasRunning, code: slowErr?.code, stopMs });
  const t1 = performance.now();
  const after = await compiler.compile(fixtureRequest);
  const afterValue = after.ok ? await runExport(after.artifact, 'answer') : null;
  check('a fresh job succeeds after Stop in a new Worker', afterValue === 42
    && compiler.stats.workersStarted === before.workersStarted + 1,
    { afterValue, stats: compiler.stats, restartAndCompileMs: performance.now() - t1 });
  check('no message from a replaced Worker was accepted', compiler.stats.ignoredMessages === 0, { stats: compiler.stats });

  // 3. Package identity and request bounds.
  const mismatch = await compiler.compile({ ...fixtureRequest, package: { manifestSha256: '0'.repeat(64) } });
  check('a request for another package is refused', !mismatch.ok && mismatch.diagnostics[0]?.code === 'package-mismatch');
  const exact = await compiler.compile({ ...fixtureRequest, package: caps.package });
  check('a request naming the loaded package compiles', exact.ok);
  const tooMany = {};
  for (let i = 0; i <= caps.limits.maxFiles; i++) tooMany[`f${i}.h`] = '';
  tooMany['main.c'] = fixture['main.c'];
  const rMany = await compiler.compile(base(tooMany, ['main.c'], ['answer']));
  check('file-count limit', !rMany.ok && rMany.stage === 'request' && rMany.diagnostics.some((d) => /exceed/.test(d.message)));
  const big = await compiler.compile(base({ 'big.c': `/*${'x'.repeat(caps.limits.maxFileBytes)}*/` }, ['big.c'], []));
  check('file-size limit', !big.ok && big.stage === 'request');
  compiler.dispose();
  const afterDispose = await stopped(compiler.compile(fixtureRequest));
  check('dispose rejects later jobs', afterDispose?.code === 'disposed');

  // 4. Output and time limits, each on its own compiler.
  const small = createCompiler(pkgUrl, { limits: { maxOutputBytes: 16 } });
  const rSmall = await small.compile(fixtureRequest);
  check('output-size limit', !rSmall.ok && !rSmall.artifact && rSmall.diagnostics.some((d) => d.code === 'artifact-too-large'));
  small.dispose();
  // The limit is calibrated from this engine's own fixture build time.
  const timeLimitMs = Math.max(2000, Math.ceil(4 * after.timings.totalMs));
  const timed = createCompiler(pkgUrl, { limits: { timeLimitMs } });
  await timed.capabilities();
  const tStart = performance.now();
  const tErr = await stopped(timed.compile(slowReq));
  check('time limit stops a long job', tErr?.code === 'timeout', { timeLimitMs, error: tErr?.message,
    stoppedAfterMs: performance.now() - tStart });
  const tAfter = await stopped(timed.compile(fixtureRequest));
  check('a job after a timeout succeeds', tAfter?.ok && await runExport(tAfter.artifact, 'answer') === 42,
    { error: tAfter?.message });
  timed.dispose();

  return {
    pass: checks.every((c) => c.pass),
    checks,
    memory: { maxPeakBytes: Math.max(...memoryPeaks), samples: memoryPeaks.length },
    fixtureBuildMs: after.timings.totalMs,
  };
}
