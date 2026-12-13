// LLVM-03 offline package cases. Browser only; spans three page loads driven by
// tests/browser/qualify.mjs:
//   install  package server up: interrupted install, then a clean install
//   offline  package server stopped, page reloaded: compile from the cache,
//            cold/warm timing samples, altered/truncated/missing members
//   recover  package server back: reinstall repairs the damaged installation
// ctx: { createCompiler, installPackage, listInstalled, removePackage, storageFootprint,
//        runExport, adapterUrl, packageUrl, fixture, harness, storage }
// storage: 'indexeddb' (default) or 'cache'; damage cases edit the documented layout.

const DEFAULT_SAMPLES = 20;
const KEY_ORIGIN = 'https://crispllvm.pack/';

const request = (fixture) => ({ target: 'wasm32-unknown-unknown', opt: '-O0', units: ['main.c', 'scale.c'], exports: ['answer'], files: fixture });

async function outcome(promise) {
  try { return { value: await promise }; } catch (error) { return { error }; }
}

function stats(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)];
  return { n: s.length, min: s[0], p50: q(0.5), p95: q(0.95), max: s[s.length - 1] };
}

async function estimate() {
  try { return await navigator.storage.estimate(); } catch { return null; }
}

// Direct access to an installation's stored members, per the documented layout.
async function memberStore(storage, name) {
  if (storage === 'cache') {
    const cache = await caches.open(name);
    const active = await (await cache.match(new URL('.crispllvm-installed.json', KEY_ORIGIN).href)).json();
    const prefix = active.generation ? `.crispllvm-generations/${active.generation}/` : '';
    const key = (p) => new URL(prefix + p, KEY_ORIGIN).href;
    return {
      read: async (p) => { const r = await cache.match(key(p)); return r ? new Uint8Array(await r.arrayBuffer()) : null; },
      write: (p, b) => cache.put(key(p), new Response(b)),
      remove: (p) => cache.delete(key(p)),
      close() {},
    };
  }
  const db = await new Promise((res, rej) => { const q = indexedDB.open(name, 1); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  const run = (mode, fn) => new Promise((res, rej) => {
    const tx = db.transaction('entries', mode);
    const q = fn(tx.objectStore('entries'));
    tx.oncomplete = () => res(q.result);
    tx.onerror = () => rej(tx.error);
  });
  const { generation } = await run('readonly', (st) => st.get('active'));
  const key = (p) => `${generation}:${p}`;
  return {
    read: async (p) => (await run('readonly', (st) => st.get(key(p)))) || null,
    write: (p, b) => run('readwrite', (st) => st.put(b, key(p))),
    remove: (p) => run('readwrite', (st) => st.delete(key(p))),
    close: () => db.close(),
  };
}

export async function offlinePhase(phase, ctx) {
  const checks = [];
  const check = (name, pass, detail = {}) => {
    console.log(`[offline:${phase}] ${pass ? 'ok' : 'FAILED'}: ${name}`);
    checks.push({ name, pass: !!pass, ...detail });
  };
  const step = (what) => console.log(`[offline:${phase}] ${what}`);
  const storage = ctx.storage || 'indexeddb';
  const SAMPLES = ctx.samples || DEFAULT_SAMPLES;
  // Every failing sample keeps its evidence; a boolean is not enough to debug a flake.
  const sampleFailures = [];
  // Every successful build of the fixture must be byte-identical: an engine fault
  // that traps sometimes could also miscompile silently.
  const shas = new Map();
  const engineRetries = [];
  const noteSha = (res) => {
    if (res?.ok) shas.set(res.sha256, (shas.get(res.sha256) || 0) + 1);
    if (res?.engineRetries?.length) { engineRetries.push(...res.engineRetries); step(`engine retry: ${JSON.stringify(res.engineRetries)}`); }
  };
  const describe = (res, got, error) => ({ ok: res?.ok, keys: res ? Object.keys(res) : null, got,
    error: error && `${error.name}${error.code ? ` [${error.code}]` : ''}: ${error.message} @ ${String(error.stack || '').split('\n')[0]}`,
    diagnostics: res?.diagnostics, log: res && !res.ok ? res.log : undefined });
  const opts = { storage };
  const out = { phase, storage, checks };
  const leftovers = async () => (await ctx.storageFootprint(opts)).filter((f) => f.entries > 0);

  if (phase === 'install') {
    for (const f of await ctx.storageFootprint(opts)) await ctx.removePackage(f.name, opts);
    const before = await estimate();

    // An install whose download fails part-way leaves nothing installed or staged.
    step('interrupted install');
    await ctx.harness('failPath', 'lld.wasm');
    const broken = await outcome(ctx.installPackage(ctx.packageUrl, opts));
    await ctx.harness('failPath', null);
    const left = await leftovers();
    check('an interrupted install is refused and leaves nothing behind',
      broken.error?.name === 'PackageError' && broken.error.file === 'lld.wasm'
      && (await ctx.listInstalled(opts)).length === 0 && left.length === 0,
      { error: broken.error?.message, leftovers: left });

    step('stopped install');
    const stopper = new AbortController();
    const stopped = await outcome(ctx.installPackage(ctx.packageUrl, { ...opts, signal: stopper.signal,
      onProgress: ({ done }) => { if (done === 3) stopper.abort(); } }));
    const leftAfterStop = await leftovers();
    check('a stopped install is abandoned and leaves nothing behind',
      stopped.error?.name === 'AbortError' && (await ctx.listInstalled(opts)).length === 0 && leftAfterStop.length === 0,
      { error: stopped.error?.message, leftovers: leftAfterStop });

    step('clean install');
    const t0 = performance.now();
    const record = await ctx.installPackage(ctx.packageUrl, { ...opts, onProgress: ({ done, total }) => { if (done % 50 === 0 || done === total) step(`installed ${done}/${total}`); } });
    const after = await estimate();
    out.install = { ...record, wallMs: performance.now() - t0,
      storageEstimateDelta: before && after ? after.usage - before.usage : null };
    check('install verifies and records the package', (await ctx.listInstalled(opts)).some((r) => r.cacheName === record.cacheName),
      { record });
    const c = ctx.createCompiler({ adapterUrl: ctx.adapterUrl, cacheName: record.cacheName, storage });
    const r = await c.compile(request(ctx.fixture));
    check('the installed package compiles the fixture', r.ok && await ctx.runExport(r.artifact, 'answer') === 42);
    c.dispose();
  }

  if (phase === 'offline') {
    const net = await outcome(fetch(new URL('manifest.json', ctx.packageUrl), { cache: 'no-store' }));
    check('the package server is unreachable', !!net.error, { status: net.value?.status });
    const [record] = await ctx.listInstalled(opts);
    check('the installation survived the reload', !!record);
    if (!record) { out.pass = false; return out; }
    const where = { adapterUrl: ctx.adapterUrl, cacheName: record.cacheName, storage };
    const req = request(ctx.fixture);

    // Cold: a new Worker loads and compiles the modules from the cache, then builds.
    const cold = { readyMs: [], firstBuildMs: [], totalMs: [], loadMs: [] };
    let coldOk = true;
    for (let i = 0; i < SAMPLES; i++) {
      const t0 = performance.now();
      let c, caps, res, got, error, t1, t2;
      try {
        c = ctx.createCompiler(where);
        caps = await c.capabilities();
        t1 = performance.now();
        res = await c.compile(req);
        t2 = performance.now();
        noteSha(res);
        got = res.ok ? await ctx.runExport(res.artifact, 'answer') : null;
      } catch (e) { error = e; t1 ??= performance.now(); t2 ??= performance.now(); }
      if (got !== 42) {
        sampleFailures.push({ phase: 'cold', i, ...describe(res, got, error), handleKeys: c ? Object.keys(c) : null });
        step(`cold ${i + 1} FAILED: ${JSON.stringify(sampleFailures.at(-1)).slice(0, 1500)}`);
      }
      coldOk = coldOk && got === 42;
      caps ||= { loadMs: NaN };
      cold.readyMs.push(t1 - t0); cold.firstBuildMs.push(t2 - t1); cold.totalMs.push(t2 - t0); cold.loadMs.push(caps.loadMs);
      step(`cold ${i + 1}/${SAMPLES}: ready ${Math.round(t1 - t0)} ms (module compile ${Math.round(caps.loadMs)} ms), build ${Math.round(t2 - t1)} ms`);
      c?.dispose();
    }
    check(`${SAMPLES} cold starts from the cache return 42 offline`, coldOk, { failures: sampleFailures.filter((f) => f.phase === 'cold') });

    // Warm: one loaded Worker, repeated builds (the first, discarded, warms the engine).
    const warmC = ctx.createCompiler(where);
    if (typeof warmC?.compile !== 'function') {
      step(`warm handle malformed: ${JSON.stringify({ type: typeof warmC, keys: warmC ? Object.keys(warmC) : null })}`);
    }
    await warmC.compile(req);
    const warm = { totalMs: [], peakBytes: [] };
    let warmOk = true;
    for (let i = 0; i < SAMPLES; i++) {
      const t0 = performance.now();
      let res, got, error;
      try {
        res = await warmC.compile(req);
        noteSha(res);
        got = res.ok ? await ctx.runExport(res.artifact, 'answer') : null;
      } catch (e) { error = e; }
      warm.totalMs.push(performance.now() - t0);
      if (res?.memory) warm.peakBytes.push(res.memory.peakBytes);
      if (got !== 42) {
        sampleFailures.push({ phase: 'warm', i, ...describe(res, got, error) });
        step(`warm ${i + 1} FAILED: ${JSON.stringify(sampleFailures.at(-1)).slice(0, 1500)}`);
      }
      warmOk = warmOk && got === 42;
    }
    warmC.dispose();
    check(`${SAMPLES} warm builds return 42 offline`, warmOk, { failures: sampleFailures.filter((f) => f.phase === 'warm') });
    check('every successful build is byte-identical', shas.size === 1, { artifacts: Object.fromEntries(shas) });
    out.engineRetries = { count: engineRetries.length, builds: 2 * SAMPLES, retries: engineRetries };
    out.timing = {
      fixture: 'fixtures/two-file -O0 (2 units + header, 3 tool invocations)',
      cold: { readyMs: stats(cold.readyMs), firstBuildMs: stats(cold.firstBuildMs), totalMs: stats(cold.totalMs), moduleCompileMs: stats(cold.loadMs) },
      warm: { totalMs: stats(warm.totalMs) },
      peakLinearMemoryBytes: Math.max(...warm.peakBytes),
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemoryGiB: navigator.deviceMemory ?? null,
    };

    // Damaged installations are recoverable package errors naming the member.
    const members = await memberStore(storage, record.cacheName);
    const manifest = JSON.parse(new TextDecoder().decode(await members.read('manifest.json')));
    const header = manifest.files.find((f) => f.path.startsWith('resource/')).path;
    const damage = [
      ['a changed member', 'lld.wasm', async (b) => { const c = b.slice(); c[c.length >> 1] ^= 1; return c; }],
      ['a truncated member', header, async (b) => b.slice(0, -1)],
      ['a missing member', 'clang.mjs', null],
    ];
    for (const [label, path, mutate] of damage) {
      const original = await members.read(path);
      if (mutate) await members.write(path, await mutate(original));
      else await members.remove(path);
      const c = ctx.createCompiler(where);
      const res = await outcome(c.capabilities());
      c.dispose();
      check(`${label} is a package error naming ${path}`, res.error?.name === 'PackageError' && res.error.file === path,
        { error: res.error?.message });
      // Leave the last damage in place for the recover phase to repair.
      if (mutate) await members.write(path, original);
    }
    members.close();
  }

  if (phase === 'recover') {
    const [damaged] = await ctx.listInstalled(opts);
    const probe = ctx.createCompiler({ adapterUrl: ctx.adapterUrl, cacheName: damaged.cacheName, storage });
    const before = await outcome(probe.capabilities());
    probe.dispose();
    check('the damaged installation is still refused', before.error?.name === 'PackageError');
    const record = await ctx.installPackage(ctx.packageUrl, opts);
    const c = ctx.createCompiler({ adapterUrl: ctx.adapterUrl, cacheName: record.cacheName, storage });
    const r = await c.compile(request(ctx.fixture));
    c.dispose();
    check('reinstalling repairs it', record.cacheName === damaged.cacheName && r.ok && await ctx.runExport(r.artifact, 'answer') === 42);
    await ctx.removePackage(record.cacheName, opts);
    check('remove deletes the installation', (await ctx.listInstalled(opts)).length === 0 && (await leftovers()).length === 0);
  }

  out.pass = checks.every((c) => c.pass);
  return out;
}
