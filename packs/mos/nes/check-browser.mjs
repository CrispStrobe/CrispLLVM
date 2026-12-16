// NES-01b/c offline browser qualification harness.
// Run after packs/mos/nes/qualify.mjs with the optional mos-wasm tools in place.
// Installs the staged NES NROM pack into IndexedDB, takes the browser offline,
// reloads, compiles every mode/PRG-ROM geometry/edit in a fresh Worker, and
// compares both .nes and .nes.elf digests byte-for-byte against the native oracle.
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
  ? '.cache/mos-nes-browser.json'
  : '.cache/mos-nes-browser-' + engine + '.json';
rmSync(reportPath, { force: true });

const pending = '.cache/mos-nes-staging';
const candidate = '.cache/mos-nes-candidate';
for (const dir of [pending, candidate]) rmSync(dir, { recursive: true, force: true });

const { sdk, compiler, oracle } = JSON.parse(read('packs/mos/nes/inputs.json'));
const native = JSON.parse(read('.cache/mos-nes-reference.json'));
assert.equal(native.pass, true);
assert.equal(native.oracle, oracle.sha256);
assert.equal(native.sdk, sdk.commit);
assert.equal(native.directLinkMatches, native.cases.length);
assert.equal(native.cases.length, 12);

const { sums, sumsText, pin, manifest } = stageCandidate(pending);
const sources = Object.fromEntries(
  ['main.c', 'calc.c', 'calc.h', 'chr.c'].map((p) => [p, read('packs/mos/nes/fixture/' + p)]),
);
if (engine !== 'chromium') {
  const first = JSON.parse(read('.cache/mos-nes-browser.json'));
  assert.ok(first.pass && first.engine === 'chromium', 'run Chromium first');
  assert.equal(first.inventorySha256, sums.get('inventory.json'));
  assert.equal(first.checksumsSha256, digest(sumsText));
}

const shell = ['/', ...[...sums.keys()].filter((p) => p.startsWith('client/')).map((p) => '/' + p)];
const serviceWorker = `
  const shell = ${JSON.stringify(shell)};
  self.oninstall = e => e.waitUntil(caches.open('mos-nes-shell').then(cache => cache.addAll(shell)));
  self.onactivate = e => e.waitUntil(self.clients.claim());
  self.onfetch = e => {
    const url = new URL(e.request.url);
    if (url.origin === location.origin && shell.includes(url.pathname)) {
      e.respondWith(caches.open('mos-nes-shell').then(cache => cache.match(e.request)));
    }
  };
`;

let serving = true;
let unexpected = 0;
const server = createServer(({ url }, res) => {
  const path = url.slice(1);
  const serve = (type, bytes) => res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(bytes);
  if (path === 'shell.js') return serve('text/javascript', serviceWorker);
  if (!path) return serve('text/html', '<!doctype html><title>Offline MOS NES gate</title>');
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
    const { installNes } = await import('/client/packs/mos/nes/client.mjs');
    return installNes(new URL('/pack/', location.href));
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

  const { results } = await page.evaluate(async ({ modes, sources }) => {
    if (navigator.onLine) throw new Error('expected offline execution');
    const { createNesCompiler, inspectNes } = await import('/client/packs/mos/nes/client.mjs');
    if (!(await inspectNes()).complete) throw new Error('offline NES installation is incomplete');
    const compiler = await createNesCompiler();
    const results = [];
    const edited = (factor) => ({ ...sources, 'calc.h': sources['calc.h'].replace('FACTOR 7', 'FACTOR ' + factor) });
    try {
      for (const mode of modes) {
        for (const prgRomKiB of [32, 16]) {
          for (const factor of [7, 8]) {
            const debug = mode.opt === '-O0' && !mode.lto && prgRomKiB === 32 && factor === 7;
            const out = await compiler.compile(edited(factor), { ...mode, prgRomKiB, chrRomKiB: 8, mirroring: 'vertical', debug });
            results.push({
              ...mode,
              prgRomKiB,
              factor,
              debug,
              romSha256: out.debugMap.romSha256,
              elfSha256: out.debugMap.elfSha256,
              romBytes: out.rom.byteLength,
              vectors: out.ines.vectors,
              validatedInstructions: out.validatedInstructions,
              debugCapabilities: out.debugMap.capabilities,
              stats: out.stats,
            });
          }
        }
      }
      // Exercise diagnostics, recovery, busy refusal, and Stop.
      const failure = await compiler.compile({ ...sources, 'main.c': 'int main(void) { return ;;; missing; }' })
        .then(() => '', (e) => e.message);
      if (!failure.includes('main.c') || !failure.includes('missing')) {
        throw new Error('missing C diagnostic: ' + failure);
      }
      const pendingJob = compiler.compile(edited(7), { opt: '-Os', lto: false, prgRomKiB: 32 });
      const busy = await compiler.compile(sources).then(() => '', (e) => e.message);
      if (busy !== 'MOS NES compiler busy') throw new Error('accepted overlapping NES jobs');
      await pendingJob;
      const stopped = compiler.compile(sources, modes.at(-1)).then(() => '', (e) => e.message);
      compiler.dispose();
      if ((await stopped) !== 'MOS NES compiler stopped') throw new Error('Stop returned a stale NES image');
      return { results };
    } finally {
      compiler.dispose();
    }
  }, { modes, sources });

  assert.equal(unexpected, 0, 'offline browser fetched pack files from server');
  assert.equal(results.length, native.cases.length);
  for (let i = 0; i < native.cases.length; i++) {
    const ref = native.cases[i];
    const got = results[i];
    assert.equal(got.opt, ref.opt);
    assert.equal(got.lto, ref.lto);
    assert.equal(got.prgRomKiB, ref.prgRomKiB);
    assert.equal(got.factor, ref.factor);
    assert.equal(got.romSha256, ref.romSha256, `browser .nes mismatch on case ${i}`);
    assert.equal(got.elfSha256, ref.elfSha256, `browser .elf mismatch on case ${i}`);
    assert.deepEqual(got.vectors, ref.vectors);
  }

  // Repeat from the verified single-file adapter in IndexedDB, plus invalid path,
  // unresolved symbol, removal, and post-removal offline check.
  const adapterOk = await page.evaluate(async ({ record, entry }) => {
    const { installationReader } = await import('/client/packages/core/llvm-install.mjs');
    const { sha256Hex } = await import('/client/packages/core/llvm-core.mjs');
    const { cacheName, manifestSha256 } = record;
    const read = await installationReader(cacheName, { manifestSha256 });
    let adapter;
    try {
      const bytes = await read(entry.path);
      if (bytes.length !== entry.bytes || (await sha256Hex(bytes)) !== entry.sha256) {
        throw new Error('bad NES adapter');
      }
      const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
      try { adapter = await import(url); } finally { URL.revokeObjectURL(url); }
    } finally {
      read.close();
    }
    const single = { 'hello.c': 'int main(void) { return 17; }' };
    const where = { cacheName, manifestSha256, storage: 'indexeddb' };
    const compiler = adapter.createCompiler(where);
    try {
      for (const [badSources, diagnostic] of [
        [{ ...single, '../invalid.h': '' }, 'invalid source path'],
        [{ 'bad.c': 'int missing(void); int main(void) { return missing(); }' }, 'undefined symbol: missing'],
      ]) {
        const failure = await compiler.compile(badSources).then(() => '', (e) => e.message);
        if (!failure.includes(diagnostic)) throw new Error('expected ' + diagnostic + ', received ' + failure);
      }
      const out = await compiler.compile(single, { opt: '-Os', lto: false, prgRomKiB: 16 });
      if (out.rom.byteLength !== 24592 || out.ines.mapper !== 0) {
        throw new Error('unexpected single-file NES ROM output');
      }
    } finally {
      compiler.dispose();
    }
    await adapter.removePackage(cacheName);
    if ((await adapter.inspectPackage(cacheName)).installed) throw new Error('NES install survived removal');
    const fresh = adapter.createCompiler(where);
    try {
      const missing = await fresh.compile(single).then(() => '', (e) => e.message);
      if (!missing.includes('not installed')) throw new Error('unexpected NES result after removal: ' + missing);
    } finally {
      fresh.dispose();
    }
    return true;
  }, { record, entry: manifest.files.find((f) => f.path === 'crispllvm-adapter.js') });
  assert.equal(adapterOk, true);

  verifyCandidate(pending);
  renameSync(pending, candidate);
  const report = {
    schema: 'crispllvm-mos-nes-browser/1',
    engine,
    browser: browser.version(),
    compiler: compiler.commit,
    sdk: sdk.commit,
    manifestSha256: pin,
    inventorySha256: sums.get('inventory.json'),
    checksumsSha256: digest(sumsText),
    casesMatched: results.length,
    bundledAdapter: true,
    unexpectedNetworkRequests: unexpected,
    bwBoardNesExecutionPending: true,
    pass: true,
  };
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(`NES browser offline check passed (${engine}): ${results.length}/${native.cases.length} byte-identical`);
} finally {
  await browser.close();
  server.close();
}
