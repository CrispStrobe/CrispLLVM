// Run after packs/mos/qualify.mjs with the optional mos-wasm tools in place.
// Compare the exact staged payload against the native reference.
import assert from 'node:assert/strict';
import { digest, stageCandidate, verifyCandidate } from './package.mjs';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { chromium, firefox, webkit } from 'playwright';
import { modes } from './compiler.mjs';
import { bootEater } from './eater.mjs';

const read = p => readFileSync(p, 'utf8');
const engine = process.argv[2] || 'chromium';
const engines = { chromium, firefox, webkit };
assert.ok(Object.hasOwn(engines, engine), 'expected chromium, firefox or webkit');
const reportPath = engine === 'chromium' ? '.cache/mos-browser.json' : '.cache/mos-browser-' + engine + '.json';
rmSync(reportPath, { force: true });
const pending = '.cache/mos-staging', candidate = '.cache/mos-candidate';
for (const dir of [pending, candidate]) rmSync(dir, { recursive: true, force: true });
const { sdk, compiler, oracle } = JSON.parse(read('packs/mos/inputs.json'));
const native = JSON.parse(read('.cache/mos-reference.json'));
assert.equal(native.pass, true);
assert.equal(native.oracle, oracle.sha256);
assert.equal(native.sdk, sdk.commit);
assert.equal(native.directLinkMatches, 6);
assert.equal(native.cases.length, 6);
const { sums, sumsText, pin, manifest } = stageCandidate(pending);
const sources = Object.fromEntries(['main.c', 'calc.c', 'calc.h'].map(p => [p, read('packs/mos/fixture/' + p)]));
if (engine !== 'chromium') {
  const first = JSON.parse(read('.cache/mos-browser.json'));
  assert.ok(first.pass && first.engine === 'chromium', 'run Chromium first');
  assert.equal(first.inventorySha256, sums.get('inventory.json'));
  assert.equal(first.checksumsSha256, digest(sumsText));
}
// Only the test app shell is cached by the harness. This permits a real
// offline page reload and fresh Worker import, without giving the service
// worker a fallback copy of the compiler or any project inputs.
const shell = ['/', ...[...sums.keys()].filter(p => p.startsWith('client/')).map(p => '/' + p)];
const serviceWorker = `
  const shell = ${JSON.stringify(shell)};
  self.oninstall = e => e.waitUntil(caches.open('mos-shell').then(cache => cache.addAll(shell)));
  self.onactivate = e => e.waitUntil(self.clients.claim());
  self.onfetch = e => {
    const url = new URL(e.request.url);
    if (url.origin === location.origin && shell.includes(url.pathname)) {
      e.respondWith(caches.open('mos-shell').then(cache => cache.match(e.request)));
    }
  };
`;
let serving = true;
let unexpected = 0;
const server = createServer(({ url }, res) => {
  const path = url.slice(1);
  const serve = (type, bytes) => res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(bytes);
  if (path === 'shell.js') return serve('text/javascript', serviceWorker);
  if (!path) return serve('text/html', '<!doctype html><title>Offline MOS gate</title>');
  if (sums.has(path) && path.startsWith('client/')) return serve('text/javascript', readFileSync(join(pending, path)));
  if (path.startsWith('pack/')) {
    if (!serving) unexpected++;
    else if (sums.has(path)) return serve('application/octet-stream', readFileSync(join(pending, path)));
  }
  res.writeHead(404).end();
});
const browser = await engines[engine].launch({ executablePath: process.env[engine.toUpperCase() + '_PATH'] });
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  const record = await page.evaluate(async () => {
    const { installEater } = await import('/client/packs/mos/client.mjs');
    return installEater(new URL('/pack/', location.href));
  });
  assert.equal(record.manifestSha256, pin);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/shell.js');
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    }
  });
  serving = false;
  await context.setOffline(true);
  await page.reload();
  const { results, extra } = await page.evaluate(async ({ modes, sources }) => {
    if (navigator.onLine) throw new Error('expected offline execution');
    const { createEaterCompiler, inspectEater } = await import('/client/packs/mos/client.mjs');
    if (!(await inspectEater()).complete) throw new Error('offline installation is incomplete');
    const compiler = await createEaterCompiler();
    const results = [];
    const edited = factor => ({ ...sources, 'calc.h': sources['calc.h'].replace('FACTOR 7', 'FACTOR ' + factor) });
    try {
      for (const mode of modes) {
        for (const factor of [7, 8]) {
          const { rom, stats } = await compiler.compile(edited(factor), mode);
          results.push({ ...mode, factor, rom: Array.from(rom), stats });
        }
      }
      // The distributed Worker accepts arbitrary source under the project
      // contract. Exercise diagnostics, recovery, a third edit and Stop.
      const failure = await compiler.compile({ ...sources, 'main.c': 'int main(void) { return ;;; missing; }' })
        .then(() => '', e => e.message);
      if (!failure.includes('main.c') || !failure.includes('missing')) throw new Error('missing C diagnostic: ' + failure);
      const oversized = await compiler.compile({ ...sources, 'calc.h': 'é'.repeat(32769) })
        .then(() => '', e => e.message);
      if (!oversized.includes('oversized source calc.h')) throw new Error('expected a byte limit error');
      const pending = compiler.compile(edited(9));
      const busy = await compiler.compile(sources).then(() => '', e => e.message);
      if (busy !== 'MOS compiler busy') throw new Error('accepted overlapping jobs');
      const next = await pending;
      const stopped = compiler.compile(sources, modes.at(-1)).then(() => '', e => e.message);
      compiler.dispose();
      if (await stopped !== 'MOS compiler stopped') throw new Error('Stop returned a stale ROM');
      return { results, extra: Array.from(next.rom) };
    } finally { compiler.dispose(); }
  }, { modes, sources });
  // Repeat from the verified single-file adapter in IndexedDB. This is the
  // bootstrap used by an app with its own inventory and no vendored client.
  const images = await page.evaluate(async ({ record, entry }) => {
    const { installationReader } = await import('/client/packages/core/llvm-install.mjs');
    const { sha256Hex } = await import('/client/packages/core/llvm-core.mjs');
    const { cacheName, manifestSha256 } = record;
    const read = await installationReader(cacheName, { manifestSha256 });
    let adapter;
    try {
      const bytes = await read(entry.path);
      if (bytes.length !== entry.bytes || await sha256Hex(bytes) !== entry.sha256) throw new Error('bad adapter');
      const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
      try { adapter = await import(url); } finally { URL.revokeObjectURL(url); }
    } finally { read.close(); }
    const single = { 'hello.c': "extern void __chrout(char); int main(void) { __chrout('A'); return 17; }" };
    const multiple = {
      'src/program.c': '#include "inc/parts.h"\nint main(void) { __chrout(output()); return value(); }',
      'inc/parts.h': 'extern void __chrout(char); char output(void); int value(void);',
      'left/part.c': "char output(void) { return 'B'; }",
      'right/part.c': 'int value(void) { return 23; }',
    };
    const where = { cacheName, manifestSha256, storage: 'indexeddb' };
    const compiler = adapter.createCompiler(where);
    const results = [];
    try {
      for (const [sources, diagnostic] of [
        [{ ...single, '../invalid.h': '' }, 'invalid source path'],
        [{ 'bad.c': 'int missing(void); int main(void) { return missing(); }' }, 'undefined symbol: missing'],
      ]) {
        const failure = await compiler.compile(sources).then(() => '', e => e.message);
        if (!failure.includes(diagnostic)) throw new Error('expected ' + diagnostic + ', received ' + failure);
      }
      for (const [sources, lto] of [[single, false], [multiple, true]]) {
        const { rom, stats } = await compiler.compile(sources, { opt: '-Os', lto });
        results.push({ rom: Array.from(rom), lto, stats });
      }
    } finally { compiler.dispose(); }
    await adapter.removePackage(cacheName);
    if ((await adapter.inspectPackage(cacheName)).installed) throw new Error('removal did not complete');
    const fresh = adapter.createCompiler(where);
    try {
      const missing = await fresh.compile(single).then(() => '', e => e.message);
      if (!missing.includes('not installed')) throw new Error('unexpected result after removal: ' + missing);
    } finally { fresh.dispose(); }
    return results;
  }, { record, entry: manifest.files.find(f => f.path === 'crispllvm-adapter.js') });
  assert.equal(images.length, 2);
  const projects = images.map(({ rom, lto, stats }, i) => {
    const bytes = Uint8Array.from(rom);
    const observation = bootEater(bytes);
    const units = i === 0 ? 1 : 3;
    assert.deepEqual(stats.map(s => s.tool), [...Array(units).fill('clang'), 'lld']);
    assert.equal(observation.result, i === 0 ? 17 : 23);
    assert.equal(observation.serial, i === 0 ? 'A' : 'B');
    assert.equal(observation.hardwareStackFinal, 0xff);
    assert.equal(observation.softwareStackFinal, 0x4000);
    return { units, opt: '-Os', lto, sha256: digest(bytes), ...observation, stats };
  });
  const recovered = bootEater(Uint8Array.from(extra));
  assert.equal(recovered.result, 54);
  assert.equal(recovered.serial, '54\n');
  assert.equal(unexpected, 0);
  assert.equal(results.length, modes.length * 2);
  const cases = results.map(({ opt, lto, factor, rom, stats }, index) => {
    const ref = native.cases[index];
    assert.deepEqual([opt, lto, factor], [ref.opt, ref.lto, ref.factor]);
    const bytes = Uint8Array.from(rom);
    const result = bootEater(bytes);
    const sha256 = digest(bytes);
    const entry = { opt, lto, factor, sha256, ...result, stats };
    console.log(JSON.stringify(entry));
    for (const [key, value] of Object.entries(result)) assert.deepEqual(value, ref[key], key);
    assert.equal(sha256, ref.sha256, 'browser ROM differs from native at case ' + index);
    return entry;
  });
  const report = { schema: 'crispllvm-mos-browser/1', compiler: compiler.commit, sdk: sdk.commit,
    engine, browser: browser.version(), record, cases, recovered, projects, bundledAdapter: true,
    inventorySha256: sums.get('inventory.json'), checksumsSha256: digest(sumsText), pass: true };
  assert.equal(verifyCandidate(pending).pin, pin);
  renameSync(pending, candidate);
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
} finally {
  await browser.close();
  server.close();
}
