// Compare the staged development compiler with the separately built Linux
// fixtures. Only the compiler runs in the browser. The pinned simulators
// replay the resulting bytes under Node, with the same controls as qualify.mjs.
import assert from 'node:assert/strict';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { chromium, firefox, webkit } from 'playwright';
import { watchOfflineRequests } from './offline.mjs';
import { modes, profiles } from './compiler.mjs';
import { bootBench } from './bench.mjs';
import { bootCpm } from './cpm.mjs';
import { digest, stageCandidate, verifyCandidate } from './package.mjs';

const read = path => readFileSync(path, 'utf8');
const engine = process.argv[2] || 'chromium';
const engines = { chromium, firefox, webkit };
assert.ok(Object.hasOwn(engines, engine), 'expected chromium, firefox or webkit');
const reportPath = '.cache/z80-browser-' + engine + '.json';
rmSync(reportPath, { force: true });
const pending = '.cache/z80-staging', candidate = '.cache/z80-candidate';
for (const dir of [pending, candidate]) rmSync(dir, { recursive: true, force: true });
const native = JSON.parse(read('.cache/z80-reference.json'));
assert.equal(native.board, JSON.parse(read('lock/inputs.json')).harness['bw-board'].commit);
assert.deepEqual(native.refusals, ['RAM', 'ROM', 'TPA']);
assert.equal(native.cases.length, 6);
assert.equal(native.cpm.length, 6);
const { sums, pin, manifest } = stageCandidate(pending);
for (const previous of Object.keys(engines).slice(0, Object.keys(engines).indexOf(engine))) {
  const earlier = JSON.parse(read('.cache/z80-browser-' + previous + '.json'));
  assert.ok(earlier.pass && earlier.engine === previous, 'run Chromium, Firefox and WebKit in order');
  assert.equal(earlier.checksumsSha256, sums.get('SHA256SUMS'));
  assert.equal(earlier.record.manifestSha256, pin);
}
const fixture = entry => Object.fromEntries(['calc.c', 'calc.h', entry].map(p => [p, read('packs/z80/fixture/' + p)]));
const sources = { bench: fixture('main.c'), cpm: fixture('cpm.c') };

function compare({ profile, opt, factor, bytes, symbols, stats }, ref) {
  assert.deepEqual([opt, factor], [ref.opt, ref.factor]);
  const image = Uint8Array.from(bytes);
  assert.equal(image.length, ref.bytes);
  assert.equal(digest(image), ref.sha256, 'different ' + profile + ' image at ' + opt + ', factor ' + factor);
  for (const [name, value] of Object.entries(ref.symbols)) assert.equal(symbols[name], value, name);
  assert.deepEqual(stats.map(s => s.tool), ['clang', 'clang', 'lld']);
  let observations;
  if (profile === 'bench') {
    const watch = { calc: symbols._calc, div: symbols.___divhi3, udiv: symbols.___udivhi3, mul: symbols.___mulhi3 };
    const { ram, ...boot } = bootBench(image, { watch });
    const view = new DataView(ram.buffer, ram.byteOffset, ram.byteLength);
    assert.equal(view.getInt16(symbols._scale - 0x8000, true), -factor);
    observations = { ...boot, vectors: view.getInt16(symbols._count - 0x8000, true) };
  } else {
    assert.equal(profile, 'cpm');
    observations = { runs: bootCpm(image, ['6', '7', '0', '1'], { bss: symbols._result, calc: symbols._calc }) };
  }
  for (const [key, value] of Object.entries(observations)) assert.deepEqual(value, ref[key], key);
  return { profile, opt, factor, bytes: image.length, sha256: digest(image), ...observations, stats };
}

// Only the test app shell is cached by the harness. This permits a real
// offline page reload and fresh Worker import, without giving the service
// worker a fallback copy of the compiler or any project inputs.
const shell = ['/', ...[...sums.keys()].filter(p => p.startsWith('client/')).map(p => '/' + p)];
const serviceWorker = `
  const shell = ${JSON.stringify(shell)};
  self.oninstall = e => e.waitUntil(caches.open('z80-shell').then(cache => cache.addAll(shell)));
  self.onactivate = e => e.waitUntil(self.clients.claim());
  self.onfetch = e => {
    const url = new URL(e.request.url);
    if (url.origin === location.origin && shell.includes(url.pathname)) {
      e.respondWith(caches.open('z80-shell').then(cache => cache.match(e.request)));
    }
  };
`;
const server = createServer(({ url }, res) => {
  const path = url.slice(1);
  const serve = (type, bytes) => res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(bytes);
  if (path === 'shell.js') return serve('text/javascript', serviceWorker);
  if (!path) return serve('text/html', '<!doctype html><title>Offline Z80 gate</title><link rel="icon" href="data:,">');
  if (sums.has(path) && path.startsWith('client/')) return serve('text/javascript', readFileSync(join(pending, path)));
  if (path.startsWith('pack/') && sums.has(path)) return serve('application/octet-stream', readFileSync(join(pending, path)));
  res.writeHead(404).end();
});
const browser = await engines[engine].launch({ executablePath: process.env[engine.toUpperCase() + '_PATH'] });
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  const record = await page.evaluate(async () => {
    const { installZ80 } = await import('/client/packs/z80/client.mjs');
    return installZ80(new URL('/pack/', location.href));
  });
  assert.equal(record.manifestSha256, pin);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/shell.js');
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    }
  });
  const attempts = watchOfflineRequests(context, page.url(), shell);
  await new Promise(resolve => server.close(resolve));
  await context.setOffline(true);
  await page.reload();
  const { results, recovered } = await page.evaluate(async ({ modes, profiles, sources }) => {
    if (navigator.onLine) throw new Error('expected offline execution');
    const { createZ80Compiler, inspectZ80 } = await import('/client/packs/z80/client.mjs');
    if (!(await inspectZ80()).complete) throw new Error('offline installation incomplete');
    const compiler = createZ80Compiler();
    const results = [];
    const edited = (profile, factor) => ({ ...sources[profile],
      'calc.h': sources[profile]['calc.h'].replace('FACTOR 7', 'FACTOR ' + factor) });
    try {
      for (const opt of modes) {
        for (const factor of [7, 8]) {
          for (const profile of profiles) {
            const result = await compiler.compile(edited(profile, factor), { profile, opt });
            results.push({ ...result, opt, factor, bytes: Array.from(result.bytes) });
          }
        }
      }
      for (const [profile, code, pattern] of [
        ['bench', 'int main(void) { return missing; }', /bad\.c.*missing/s],
        ['cpm', 'extern int missing(void); int main(void) { return missing(); }', /undefined symbol: _?missing/],
        ['bench', 'volatile unsigned char switches; volatile char a[20000], b[12000]; int main(void) { return a[0] + b[0]; }', /region 'RAM'/],
        ['cpm', 'volatile char a[30000], b[30000]; int main(void) { return a[0] + b[0]; }', /region 'TPA'/],
      ]) {
        const error = await compiler.compile({ 'bad.c': code }, { profile }).then(() => '', e => e.message);
        if (!pattern.test(error)) throw new Error('expected ' + pattern + ', received ' + error);
      }
      const pending = compiler.compile(edited('bench', 9), { profile: 'bench' });
      const busy = await compiler.compile(sources.cpm, { profile: 'cpm' }).then(() => '', e => e.message);
      if (busy !== 'Z80 compiler busy') throw new Error('accepted overlapping jobs');
      const next = await pending;
      const stopped = compiler.compile(sources.bench, { profile: 'bench' }).then(() => '', e => e.message);
      compiler.dispose();
      if (await stopped !== 'Z80 compiler stopped') throw new Error('Stop returned a stale image');
      return { results, recovered: Array.from(next.bytes) };
    } finally { compiler.dispose(); }
  }, { modes, profiles, sources });
  // Repeat from the verified single-file adapter in IndexedDB. This is the
  // bootstrap used by an app with its own inventory and no vendored client.
  const images = await page.evaluate(async ({ record, sources, entry }) => {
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
    const where = { cacheName, manifestSha256, storage: 'indexeddb' };
    const compiler = adapter.createCompiler(where);
    const results = [];
    try {
      for (const profile of ['bench', 'cpm']) {
        const result = await compiler.compile(sources[profile], { profile });
        results.push({ ...result, opt: '-Os', factor: 7, bytes: Array.from(result.bytes) });
      }
    } finally { compiler.dispose(); }
    await adapter.removePackage(cacheName);
    if ((await adapter.inspectPackage(cacheName)).installed) throw new Error('removal did not complete');
    const fresh = adapter.createCompiler(where);
    try {
      const missing = await fresh.compile(sources.cpm, { profile: 'cpm' }).then(() => '', e => e.message);
      if (!missing.includes('not installed')) throw new Error('unexpected result after removal: ' + missing);
    } finally { fresh.dispose(); }
    return results;
  }, { record, sources, entry: manifest.files.find(f => f.path === 'crispllvm-adapter.js') });
  assert.equal(images.length, 2);
  assert.equal(results.length, 12);
  assert.deepEqual(attempts, [], 'HTTP access outside the offline shell: ' + attempts.join(', '));
  const recovery = bootBench(Uint8Array.from(recovered));
  assert.equal(recovery.result, 54);
  assert.equal(recovery.latch, 54);
  const reference = (profile, index) => (profile === 'bench' ? native.cases : native.cpm)[index];
  const cases = results.map((result, i) => {
    assert.equal(result.profile, profiles[i % 2]);
    return compare(result, reference(result.profile, Math.floor(i / 2)));
  });
  const bundled = images.map((result, i) => {
    assert.equal(result.profile, profiles[i]);
    return compare(result, reference(result.profile, 2));
  });
  verifyCandidate(pending, sums);
  const report = { schema: 'crispllvm-z80-browser/1', compiler: manifest.inputs.llvm.commit, board: native.board,
    engine, browser: browser.version(), record, cases, bundled, recovered: recovery.result, unexpected: attempts.length,
    checksumsSha256: sums.get('SHA256SUMS'), inventorySha256: sums.get('inventory.json'), pass: true };
  renameSync(pending, candidate);
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(engine, browser.version(), pin, '12 native matches, two bundled matches, recovery', recovery.result);
} finally {
  await browser.close();
  if (server.listening) server.close();
}
