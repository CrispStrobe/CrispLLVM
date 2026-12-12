// Compare browser-built images on the same pinned LabWired simulator as the
// Linux oracle. An offline reload receives only an empty host document.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';
import { checkReference, compareEsp32 } from './compare.mjs';
import { loadSimulator } from './esp32.mjs';
import { digest, stageEsp32 } from './package.mjs';
import { modes } from './compiler.mjs';

// scripts/inputs.mjs also implements a CLI, so keep its argument list empty.
const engine = process.env.XTENSA_BROWSER;
const engines = { chromium, firefox, webkit };
assert.ok(Object.hasOwn(engines, engine), 'expected chromium, firefox or webkit');
const dir = '.cache/xtensa-development';
const out = '.cache/xtensa-reports';
const receipt = join(out, engine + '.json');
mkdirSync(out, { recursive: true });
rmSync(receipt, { force: true });
const native = readFileSync('.cache/xtensa-reference/report.json');
const ref = JSON.parse(native);
checkReference(ref);
const Simulator = await loadSimulator();
const sources = Object.fromEntries(['main.c', 'calc.c', 'calc.h'].map(p =>
  [p, readFileSync('packs/xtensa/fixture/' + p, 'utf8')]));
rmSync(dir, { recursive: true, force: true });
const { manifest, manifestSha256 } = stageEsp32(dir);
const adapter = manifest.files.find(f => f.path === 'crispllvm-adapter.js');
const allow = new Set(['manifest.json', ...manifest.files.map(f => f.path)]);
const shell = '<!doctype html><title>Offline ESP32</title><link rel="icon" href="data:,">';
const service = `
  self.onactivate = event => event.waitUntil(self.clients.claim());
  self.onfetch = event => {
    const r = event.request;
    if (r.mode === 'navigate' && r.method === 'GET' && r.url === self.registration.scope) {
      event.respondWith(new Response(${JSON.stringify(shell)}, { headers: { 'Content-Type': 'text/html' } }));
    }
  };`;
const server = createServer(({ url }, res) => {
  const send = (type, data) => res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(data);
  if (url === '/') return send('text/html', '<title>Install</title><link rel="icon" href="data:,">');
  if (url === '/shell.js') return send('text/javascript', service);
  const path = url.slice('/pack/'.length);
  if (url.startsWith('/pack/') && allow.has(path)) return send('application/octet-stream', readFileSync(join(dir, path)));
  res.writeHead(404).end();
});

const browser = await engines[engine].launch({ executablePath: process.env[engine.toUpperCase() + '_PATH'] });
try {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const context = await browser.newContext();
  const page = await context.newPage();
  const app = 'http://127.0.0.1:' + server.address().port + '/';
  await page.goto(app);
  // Recheck the adapter after navigation before importing it in a fresh realm.
  const load = async ({ adapter, manifestSha256, install }) => {
    const base = new URL('/pack/', location.href);
    const bytes = install ? new Uint8Array(await (await fetch(new URL(adapter.path, base))).arrayBuffer()) :
      new TextEncoder().encode(sessionStorage.getItem('adapter'));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (bytes.length !== adapter.bytes || Array.from(hash, b => b.toString(16).padStart(2, '0')).join('') !== adapter.sha256) {
      throw new Error('invalid ESP32 adapter');
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
    try { window.api = await import(url); } finally { URL.revokeObjectURL(url); }
    if (!install) return;
    sessionStorage.setItem('adapter', new TextDecoder().decode(bytes));
    const record = await window.api.installPackage(base, { storage: 'indexeddb', manifestSha256 });
    await navigator.serviceWorker.register('/shell.js');
    await navigator.serviceWorker.ready;
    return record;
  };
  const record = await page.evaluate(load, { adapter, manifestSha256, install: true });
  assert.deepEqual([record.name, record.version, record.manifestSha256, record.storage, record.files, record.installedBytes],
    [manifest.name, manifest.version, manifestSha256, 'indexeddb', manifest.files.length,
      manifest.files.reduce((sum, f) => sum + f.bytes, 0)]);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await new Promise(resolve => server.close(resolve));
  const unexpected = [];
  let reloading = true;
  context.on('request', req => {
    if (reloading && req.isNavigationRequest() && req.method() === 'GET' && req.url() === app) return;
    if (/^https?:/.test(req.url())) unexpected.push(req.url());
  });
  await context.setOffline(true);
  await page.reload();
  reloading = false;
  assert.equal(await page.title(), 'Offline ESP32');
  await page.evaluate(load, { adapter, install: false });
  const { builds, refusals } = await page.evaluate(async ({ record, sources, modes }) => {
    if (navigator.onLine || !(await window.api.inspectPackage(record.cacheName)).complete) {
      throw new Error('offline installation failed');
    }
    const compiler = window.api.createCompiler(record);
    const builds = [], refusals = [];
    async function refuse(promise, pattern) {
      const message = await promise.then(() => '', error => error.message);
      if (!pattern.test(message)) throw new Error('expected ' + pattern + ' but got ' + message);
      refusals.push(message.split('\n')[0]);
    }
    try {
      await refuse(compiler.compile({ 'main.c': '#include <stdio.h>\n' }), /main\.c:1:10:.*'stdio.h' file not found/);
      await refuse(compiler.compile({ 'main.c': sources['main.c'], 'calc.h': sources['calc.h'] }), /undefined symbol: calc/);
      await refuse(compiler.compile({ 'main.c': 'volatile char data[193000]; int main(void){return data[0];}' }),
        /region 'DRAM': overflowed by 488 bytes/);
      for (const opt of modes) {
        for (const factor of [7, 8]) {
          const edited = { ...sources, 'calc.h': sources['calc.h'].replace('FACTOR 7', 'FACTOR ' + factor) };
          const build = compiler.compile(edited, { opt });
          if (!builds.length) await refuse(compiler.compile(sources), /^ESP32 compiler busy$/);
          const { elf, stats } = await build;
          builds.push({ opt, factor, stats, bytes: Array.from(elf) });
        }
      }
      const stopping = compiler.compile(sources);
      compiler.dispose();
      await refuse(stopping, /^ESP32 compiler stopped$/);
    } finally { compiler.dispose(); }
    await window.api.removePackage(record.cacheName);
    if ((await window.api.inspectPackage(record.cacheName)).installed) throw new Error('package still installed');
    return { builds, refusals };
  }, { record, sources, modes });
  assert.deepEqual(unexpected, []);
  assert.equal(refusals.length, 5);
  assert.equal(builds.length, ref.cases.length);
  const cases = builds.map(({ opt, factor, stats, bytes }, i) => {
    const expected = ref.cases[i];
    assert.deepEqual([opt, factor], [expected.opt, expected.factor]);
    assert.deepEqual(stats.map(s => s.tool), ['clang', 'clang', 'clang', 'lld']);
    assert.ok(stats.every(s => Number.isFinite(s.runMs) && s.runMs >= 0 &&
      (s.memoryBytes === null || Number.isSafeInteger(s.memoryBytes) && s.memoryBytes > 0 &&
        s.memoryBytes <= manifest.host.maxMemoryBytes)));
    return { ...compareEsp32(Simulator, Buffer.from(bytes), expected), stats };
  });
  const report = { schema: 'crispllvm-xtensa-browser/1', pass: true, engine, browser: browser.version(),
    compiler: ref.compiler.commit, board: ref.board, simulator: ref.engine, nativeSha256: digest(native),
    record, offlineReload: true, unexpected: unexpected.length, refusals, cases };
  for (const previous of Object.keys(engines).slice(0, Object.keys(engines).indexOf(engine))) {
    const earlier = JSON.parse(readFileSync(join(out, previous + '.json')));
    assert.deepEqual([earlier.pass, earlier.engine, earlier.record.manifestSha256, earlier.nativeSha256],
      [true, previous, manifestSha256, report.nativeSha256]);
    assert.deepEqual(earlier.cases.map(c => c.sha256), cases.map(c => c.sha256), 'different browser ELFs');
  }
  writeFileSync(receipt, JSON.stringify(report, null, 2) + '\n');
  console.log(engine, report.browser, manifestSha256, cases.map(c => c.result));
} finally {
  if (server.listening) server.close();
  await browser.close();
}
