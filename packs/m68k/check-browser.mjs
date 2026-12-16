// AMIGA-06 offline browser qualification harness.
// Run after packs/m68k/qualify.mjs with m68k-wasm tools and .cache/m68k-runtime
// staged. Installs into IndexedDB, goes offline, reloads, compiles every mode,
// 42->48 edit and load address, and compares SHA-256 against the native oracle.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';
import { modes } from './compiler.mjs';
import { digest, stageCandidate, verifyCandidate } from './package.mjs';

const read = (p) => readFileSync(p, 'utf8');
const engine = process.argv[2] || 'chromium';
const engines = { chromium, firefox, webkit };
assert.ok(Object.hasOwn(engines, engine), 'expected chromium, firefox or webkit');
const reportPath = engine === 'chromium'
  ? '.cache/m68k-browser.json'
  : '.cache/m68k-browser-' + engine + '.json';
rmSync(reportPath, { force: true });

const pending = '.cache/m68k-staging';
const candidate = '.cache/m68k-candidate';
for (const dir of [pending, candidate]) rmSync(dir, { recursive: true, force: true });

const native = JSON.parse(read('.cache/m68k-reference.json'));
assert.equal(native.pass, true);
assert.equal(native.cases.length, 12);

const { sums, sumsText, pin, manifest } = stageCandidate(pending);
const sources = Object.fromEntries(
  ['main.c', 'calc.c', 'arith.c', 'calc.h'].map((p) => [p, read('packs/m68k/fixture/' + p)]),
);

const shell = ['/', ...[...sums.keys()].filter((p) => p.startsWith('client/')).map((p) => '/' + p)];
const serviceWorker = `
  const shell = ${JSON.stringify(shell)};
  self.oninstall = e => e.waitUntil(caches.open('m68k-shell').then(cache => cache.addAll(shell)));
  self.onactivate = e => e.waitUntil(self.clients.claim());
  self.onfetch = e => {
    const url = new URL(e.request.url);
    if (url.origin === location.origin && shell.includes(url.pathname)) {
      e.respondWith(caches.open('m68k-shell').then(cache => cache.match(e.request)));
    }
  };
`;

let serving = true;
let unexpected = 0;
const server = createServer(({ url }, res) => {
  const path = url.slice(1);
  const serve = (type, bytes) => res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(bytes);
  if (path === 'shell.js') return serve('text/javascript', serviceWorker);
  if (!path) return serve('text/html', '<!doctype html><title>Offline M68k gate</title>');
  if (sums.has(path) && path.startsWith('client/')) {
    return serve('text/javascript', readFileSync(join(pending, path)));
  }
  if (path.startsWith('pack/')) {
    if (!serving) unexpected++;
    else if (sums.has(path)) return serve('application/octet-stream', readFileSync(join(pending, path)));
  }
  res.writeHead(404).end();
});

const browser = await engines[engine].launch({ executablePath: process.env[engine.toUpperCase() + '_PATH'] });
try {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:' + server.address().port + '/');

  const record = await page.evaluate(async () => {
    const { installM68k } = await import('/client/packs/m68k/client.mjs');
    return installM68k(new URL('/pack/', location.href));
  });
  assert.equal(record.manifestSha256, pin);

  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/shell.js');
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    }
  });

  serving = false;
  await context.setOffline(true);
  await page.reload();

  const results = await page.evaluate(async ({ modes, sources }) => {
    if (navigator.onLine) throw new Error('expected offline execution');
    const { createM68kCompiler, inspectM68k } = await import('/client/packs/m68k/client.mjs');
    if (!(await inspectM68k()).complete) throw new Error('offline M68k installation is incomplete');
    const compiler = await createM68kCompiler();
    const out = [];
    const edited = (factor) => ({ ...sources, 'calc.h': sources['calc.h'].replace('FACTOR 7', 'FACTOR ' + factor) });
    try {
      for (const { opt } of modes) {
        for (const loadAddress of [0x00001000, 0x00020000]) {
          for (const factor of [7, 8]) {
            const debug = opt === '-O0' && loadAddress === 0x00001000 && factor === 7;
            const res = await compiler.compile(edited(factor), { opt, loadAddress, debug });
            out.push({
              opt,
              loadAddress,
              factor,
              debug,
              entry: res.entry,
              imageBytes: res.image.byteLength,
              imageSha256: res.debugMap.imageSha256,
              elfSha256: res.debugMap.elfSha256,
              debugCapabilities: res.debugMap.capabilities,
              stats: res.stats,
            });
          }
        }
      }
      // Exercise located C diagnostic, busy refusal, and Stop.
      const failure = await compiler.compile({ ...sources, 'main.c': 'int main(void) { return ;;; missing; }' })
        .then(() => '', (e) => e.message);
      if (!failure.includes('main.c') || !failure.includes('missing')) {
        throw new Error('missing M68k C diagnostic: ' + failure);
      }
      const pendingJob = compiler.compile(edited(7), { opt: '-Os', loadAddress: 0x00001000 });
      const busy = await compiler.compile(sources).then(() => '', (e) => e.message);
      if (busy !== 'M68k compiler busy') throw new Error('accepted overlapping M68k jobs');
      await pendingJob;
      const stopped = compiler.compile(sources, { opt: '-O2', loadAddress: 0x00001000 }).then(() => '', (e) => e.message);
      compiler.dispose();
      if ((await stopped) !== 'M68k compiler stopped') throw new Error('Stop returned a stale M68k image');
      return out;
    } finally {
      compiler.dispose();
    }
  }, { modes, sources });

  assert.equal(unexpected, 0, 'offline browser fetched pack files');
  assert.equal(results.length, native.cases.length);
  for (let i = 0; i < native.cases.length; i++) {
    assert.equal(results[i].imageSha256, native.cases[i].imageSha256, `browser M68k image mismatch on case ${i}`);
    assert.equal(results[i].elfSha256, native.cases[i].elfSha256, `browser M68k ELF mismatch on case ${i}`);
    assert.equal(results[i].entry, native.cases[i].entry);
    if (results[i].debug) {
      assert.equal(results[i].debugCapabilities.dwarfLine, true, 'expected browser M68k DWARF .debug_line');
    }
  }

  // Repeat from the verified single-file adapter in IndexedDB, plus removal.
  const adapterOk = await page.evaluate(async ({ record, entry }) => {
    const { installationReader } = await import('/client/packages/core/llvm-install.mjs');
    const { sha256Hex } = await import('/client/packages/core/llvm-core.mjs');
    const { cacheName, manifestSha256 } = record;
    const read = await installationReader(cacheName, { manifestSha256 });
    let adapter;
    try {
      const bytes = await read(entry.path);
      if (bytes.length !== entry.bytes || (await sha256Hex(bytes)) !== entry.sha256) {
        throw new Error('bad M68k adapter');
      }
      const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
      try { adapter = await import(url); } finally { URL.revokeObjectURL(url); }
    } finally {
      read.close();
    }
    const single = { 'main.c': 'int main(void) { return 42; }' };
    const where = { cacheName, manifestSha256, storage: 'indexeddb' };
    const compiler = adapter.createCompiler(where);
    try {
      const out = await compiler.compile(single, { opt: '-Os', loadAddress: 0x00001000 });
      if (out.entry !== 0x00001000 || out.image.byteLength === 0) {
        throw new Error('unexpected single-file M68k image output');
      }
    } finally {
      compiler.dispose();
    }
    await adapter.removePackage(cacheName);
    if ((await adapter.inspectPackage(cacheName)).installed) throw new Error('M68k install survived removal');
    return true;
  }, { record, entry: manifest.files.find((f) => f.path === 'crispllvm-adapter.js') });
  assert.equal(adapterOk, true);

  verifyCandidate(pending);
  renameSync(pending, candidate);
  const report = {
    schema: 'crispllvm-m68k-browser/1',
    engine,
    browser: browser.version(),
    manifestSha256: pin,
    inventorySha256: sums.get('inventory.json'),
    checksumsSha256: digest(sumsText),
    casesMatched: results.length,
    bundledAdapter: true,
    unexpectedNetworkRequests: unexpected,
    musashiExecutionPending: true,
    vAmigaExecutionPending: true,
    pass: true,
  };
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(`M68k browser offline check passed (${engine}): ${results.length}/${native.cases.length} byte-identical`);
} finally {
  await browser.close();
  server.close();
}
