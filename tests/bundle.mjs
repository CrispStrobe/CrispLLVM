// The consumer bootstrap, as an application such as Brickwright performs it with
// nothing of CrispLLVM bundled: pin the manifest digest, verify the single-file
// adapter against the manifest, import it from a Blob URL, install the pack under
// the application's own cache name and compile. Browser only.
// ctx: { packageUrl, manifestSha256, fixture }

const hex = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
  .map((b) => b.toString(16).padStart(2, '0')).join('');

async function bootstrap(packageUrl, manifestSha256) {
  const get = async (p) => new Uint8Array(await (await fetch(new URL(p, packageUrl), { cache: 'no-store' })).arrayBuffer());
  const manifestBytes = await get('manifest.json');
  if (await hex(manifestBytes) !== manifestSha256) throw new Error('manifest does not match the pin');
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  const entry = manifest.files.find((f) => f.path === 'crispllvm-adapter.js');
  const bytes = await get(entry.path);
  if (bytes.byteLength !== entry.bytes || await hex(bytes) !== entry.sha256) throw new Error('adapter does not match the manifest');
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
  try { return { adapter: await import(/* webpackIgnore: true */ url), manifest }; } finally { URL.revokeObjectURL(url); }
}

export async function bundleSuite({ packageUrl, manifestSha256, fixture, wasiFixture = null }) {
  const checks = [];
  const check = (name, pass, detail = {}) => checks.push({ name, pass: !!pass, ...detail });
  const cacheName = 'consumer-llvm-pack-v1';

  let wrongPin = null;
  try { await bootstrap(packageUrl, '0'.repeat(64)); } catch (e) { wrongPin = e.message; }
  check('a manifest that does not match the pin is refused', /pin/.test(wrongPin || ''));

  const { adapter, manifest } = await bootstrap(packageUrl, manifestSha256);
  check('the adapter loads from verified bytes', typeof adapter.createCompiler === 'function', { version: adapter.ADAPTER_VERSION });
  await adapter.removePackage(cacheName);

  const refused = await adapter.installPackage(packageUrl, { cacheName, manifestSha256: 'f'.repeat(64) }).catch((e) => e);
  check('install refuses another manifest than the pin', refused?.name === 'PackageError' && !(await adapter.installRecord(cacheName)));

  const record = await adapter.installPackage(packageUrl, { cacheName, manifestSha256 });
  const inspected = await adapter.inspectPackage(cacheName);
  check('install under the consumer cache name', record.cacheName === cacheName && inspected.complete, { inspected });

  const compiler = adapter.createCompiler({ cacheName, manifestSha256 });
  const r = await compiler.compile({ target: 'wasm32-unknown-unknown', opt: '-O0', units: ['main.c', 'scale.c'], exports: ['answer'], files: fixture });
  const got = r.ok ? await adapter.runExport(r.artifact, 'answer') : null;
  check('the embedded Worker compiles the fixture from the cache', got === 42, { got, diagnostics: r.diagnostics });

  // Exercise the bundled adapter and its message boundary, including the
  // Clang-supplied range and an unsupported debug option.
  if (adapter.parseOverload) {
    const req = { target: 'wasm32-unknown-unknown', opt: '-O0', units: ['call.c'], exports: [],
      files: { 'call.c': 'int scale(int v);\nint answer(void) { return scale(6); }\n' } };
    const at = { file: 'call.c', line: 2, column: 'int answer(void) { return scale('.length + 1 };
    const completion = await compiler.compile({ ...req, operation: 'complete', at });
    const help = completion.signatures?.find((s) => s.signature === 'int scale(int v)');
    check('signature help reaches the consumer with the active range and cursor',
      completion.ok && !completion.artifact && completion.at?.column === at.column &&
      help?.activeParameter === 'int v' && help.activeRange && help.signature.slice(...help.activeRange) === 'int v',
      { help, at: completion.at, diagnostics: completion.diagnostics });
    const caps = await compiler.capabilities();
    if (caps.targets.includes('riscv32-console')) {
      const rv = { target: 'riscv32-console', opt: '-O0', debug: true, units: ['main.c'], exports: [],
        files: { 'main.c': 'int main(void) { return 42; }\n' } };
      const built = await compiler.compile(rv);
      const refused = await compiler.compile({ ...rv, opt: '-O2' });
      check('the bundled Worker builds RV32 with DWARF only at -O0',
        built.ok && new TextDecoder().decode(built.artifact).includes('.debug_line') &&
        !refused.ok && refused.stage === 'request' && !refused.artifact,
        { sha256: built.sha256, diagnostics: refused.diagnostics });
    }
  }
  compiler.dispose();

  const stale = adapter.createCompiler({ cacheName, manifestSha256: 'e'.repeat(64) });
  const staleErr = await stale.capabilities().catch((e) => e);
  stale.dispose();
  check('a cached installation with another manifest is refused', staleErr?.name === 'PackageError', { error: staleErr?.message });

  // LLVM-12: hosted C on the WASI console, run in its own Worker (packs that declare it).
  let libcxx, navigation, stdin;
  const wasi = manifest.targets?.['wasm32-wasi-console'];
  if (wasi) {
    if (!wasiFixture) throw new Error('missing WASI fixture');
    // Boot a fresh compiler from IndexedDB with the pack origin shut down.
    if (wasi.libcxx || wasi.stdin) await window.__harness('stopPackageServer');
    // Check the small budget before starting the full compiler. Keeping both
    // Workers resident needlessly doubles the live compiler footprint.
    if (manifest.navigation) {
      const limited = adapter.createCompiler({ cacheName, manifestSha256 }, { limits: { maxAstBytes: 128 } });
      try {
        const query = { target: 'wasm32-unknown-unknown', opt: '-O0', units: ['a.c'], files: { 'a.c': 'int value;' } };
        const over = await limited.compile({ ...query, operation: 'hover', at: { file: 'a.c', line: 1, column: 5 } });
        const fresh = await limited.compile({ ...query, operation: 'check' });
        check('AST byte limit stops capture, then the same Worker checks a new request',
          !over.ok && !over.symbol && over.memory.astBytes <= 128 && over.diagnostics.some((d) => d.code === 'analysis-limit') &&
          fresh.ok && !fresh.artifact, { errors: over.diagnostics });
      } finally { limited.dispose(); }
    }
    const wasiCompiler = adapter.createCompiler({ cacheName, manifestSha256 });
    if (manifest.navigation) {
      const { qualifyNavigation } = await import('./navigation-cases.mjs');
      const caps = await wasiCompiler.capabilities();
      navigation = await qualifyNavigation((r) => wasiCompiler.compile(r), adapter.runExport);
      navigation.offline = !!wasi.libcxx;
      check('offline Worker agrees with compiled code for hover and definition',
        navigation.pass && navigation.offline && ['hover', 'definition'].every((op) => caps.operations?.includes(op)),
        { failures: navigation.checks.filter((c) => !c.pass), samples: navigation.samples });
    }
    const built = await wasiCompiler.compile({ target: 'wasm32-wasi-console', opt: '-O2', units: ['main.c', 'stats.c'],
      exports: [], files: wasiFixture });
    const streamed = [];
    const run = built.ok ? adapter.runWasiInWorker(built.artifact, { onOutput: (fd, text) => streamed.push([fd, text]) }) : null;
    const r = run ? await run.result.catch((e) => ({ error: e.message })) : null;
    check('WASI console C runs in its own Worker with streamed output and exit 42',
      built.ok && r?.exitCode === 42 && r.stdout.startsWith('sorted: -7 3 3 19 42 100\n') &&
      streamed.filter(([fd]) => fd === 1).map(([, t]) => t).join('') === r.stdout && r.stderr === 'done\n',
      { exitCode: r?.exitCode, error: r?.error, log: built.ok ? undefined : built.log });
    if (built.ok) {
      let cloneRun, cloneThrown = null;
      try { cloneRun = adapter.runWasiInWorker(built.artifact, { args: ['program', () => {}] }); }
      catch (e) { cloneThrown = e.message; }
      const cloneError = cloneRun ? await cloneRun.result.then(() => null, (e) => e) : null;
      cloneRun?.stop();
      check('an uncloneable WASI request rejects its result without throwing away the handle',
        cloneThrown === null && cloneError?.code === 'failed', { thrown: cloneThrown, code: cloneError?.code });

      const failedOutput = adapter.runWasiInWorker(built.artifact, {
        onOutput() { throw new Error('output destination failed'); },
      });
      const outputError = await failedOutput.result.then(() => null, (e) => e);
      failedOutput.stop();
      check('an output callback failure stops the WASI run with its original message',
        outputError?.code === 'failed' && outputError.message === 'output destination failed',
        { code: outputError?.code, error: outputError?.message });

      const replay = await adapter.runWasiInWorker(built.artifact).result;
      check('the original artifact remains reusable after WASI startup and callback failures',
        replay.exitCode === r?.exitCode && replay.stdout === r?.stdout && replay.stderr === r?.stderr,
        { exitCode: replay.exitCode });
    }
    if (wasi.libcxx) {
      const { LIBCXX_FILES, libcxxRequest, matchesWords } = await import('./wasi-libcxx-cases.mjs');
      const files = Object.fromEntries(await Promise.all(LIBCXX_FILES.map(async (p) => {
        const response = await fetch(`/fixtures/wasi-libcxx/${p}`);
        if (!response.ok) throw new Error(`fixture ${p}: HTTP ${response.status}`);
        return [p, await response.text()];
      })));
      const program = await wasiCompiler.compile(libcxxRequest(files));
      const result = program.ok ? await adapter.runWasiInWorker(program.artifact).result.catch((e) => ({ error: e.message })) : null;
      const caps = await wasiCompiler.capabilities();
      libcxx = { offline: true, pass: program.ok && matchesWords(result, 7) &&
        !!caps.cxxLibraries?.['wasm32-wasi-console']?.includes('libc++'), sha256: program.sha256, exitCode: result?.exitCode,
        peakMemoryBytes: program.memory.peakBytes, artifactBytes: program.artifact?.byteLength ?? 0 };
      check('libc++ multi-file program runs in a Worker with sorted words and exit 42', libcxx.pass,
        { ...libcxx, result, log: program.ok ? undefined : program.log?.slice(0, 3000) });
    }
    if (wasi.stdin) {
      const { qualifyStdin } = await import('./wasi-input-cases.mjs');
      stdin = await qualifyStdin(req => wasiCompiler.compile(req),
        (bytes, options) => adapter.runWasiInWorker(bytes, options).result);
      stdin.offline = true;
      check('buffered stdin reaches the run Worker with the package server stopped', stdin.pass,
        { failures: stdin.checks.filter(c => !c.pass) });
    }
    const loop = await wasiCompiler.compile({ target: 'wasm32-wasi-console', opt: '-O0', units: ['loop.c'], exports: [],
      files: { 'loop.c': '#include <stdio.h>\nint main(void){ puts(\"started\"); fflush(stdout); for(volatile int i=1;i;) {} return 0; }\n' } });
    const seen = [];
    const t0 = performance.now();
    const stuck = loop.ok ? adapter.runWasiInWorker(loop.artifact, { timeoutMs: 1500, onOutput: (fd, t) => seen.push(t) }) : null;
    const err = stuck ? await stuck.result.then(() => null, (e) => e) : null;
    check('a program that never returns is stopped by the time limit, with its output kept',
      err?.code === 'timeout' && seen.join('').includes('started') && performance.now() - t0 < 5000, { code: err?.code, seen });
    const stoppedOutput = [];
    const stopped = loop.ok ? adapter.runWasiInWorker(loop.artifact, {
      onOutput: (fd, text) => { stoppedOutput.push(text); stopped.stop(); },
    }) : null;
    const stoppedError = stopped ? await stopped.result.then(() => null, (e) => e) : null;
    stopped?.stop();
    check('an output callback can stop a nonterminating WASI program',
      stoppedError?.code === 'stopped' && stoppedOutput.join('').includes('started'),
      { code: stoppedError?.code, seen: stoppedOutput });
    wasiCompiler.dispose();
  }

  await adapter.removePackage(cacheName);
  check('remove deletes it', !(await adapter.inspectPackage(cacheName)).installed);
  return { pass: checks.every((c) => c.pass), checks, libcxx, navigation, stdin };
}
