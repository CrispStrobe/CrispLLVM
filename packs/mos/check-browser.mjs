// Run after packs/mos/qualify.mjs with the optional mos-wasm tools in place.
// The unmodified shared installer and loader verify the test-only MOS pack.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createServer } from 'node:http';
import { chromium, firefox, webkit } from 'playwright';
import { target, modes, runtimeMembers } from './compiler.mjs';
import { bootEater } from './eater.mjs';

const digest = b => createHash('sha256').update(b).digest('hex');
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
assert.equal(read('mos-wasm/revision.txt').trim(), compiler.commit);

// Serve a closed list so a fixture object or native ROM cannot accidentally
// become an input to the Worker. Do not publish this test-only manifest.
const files = new Map();
for (const path of ['clang.wasm', 'clang.mjs', 'lld.wasm', 'lld.mjs',
  'notices/LLVM-MOS-LICENSE.TXT', 'notices/EMSCRIPTEN-LICENSE.txt', 'notices/MUSL-COPYRIGHT.txt']) {
  files.set(path, readFileSync('mos-wasm/' + path));
}
for (const path of runtimeMembers(sdk)) {
  files.set('runtime/' + target + '/' + path, readFileSync('.cache/mos-runtime/' + path));
}
files.set('notices/SDK-LICENSE', readFileSync('.cache/mos-runtime/SDK-LICENSE'));
files.set('notices/CrispLLVM-LICENSE', readFileSync('LICENSE'));
const manifest = {
  schema: 'crispllvm-package/1', name: 'crispllvm-mos-test', version: '0.0.0-ci.' + compiler.commit.slice(0, 12),
  host: { clang: { js: 'clang.mjs', wasm: 'clang.wasm' }, lld: { js: 'lld.mjs', wasm: 'lld.wasm' } },
  targets: { [target]: { compiler: compiler.commit, sdk: sdk.commit } },
  files: Array.from(files, ([path, bytes]) => ({ path, bytes: bytes.length, sha256: digest(bytes) })),
};
const manifestBytes = Buffer.from(JSON.stringify(manifest));
const pin = digest(manifestBytes);
files.set('manifest.json', manifestBytes);
const sources = Object.fromEntries(['main.c', 'calc.c', 'calc.h'].map(p => [p, read('packs/mos/fixture/' + p)]));
// Stage only the allowlisted client and pack, with no linked ROM or fixture.
// Test these exact staged bytes and promote the directory only after all boots.
const sums = new Map();
function stage(path, bytes) {
  mkdirSync(dirname(join(pending, path)), { recursive: true });
  writeFileSync(join(pending, path), bytes, { flag: 'wx' });
  sums.set(path, digest(bytes));
}
for (const [name, bytes] of files) stage('pack/' + name, bytes);
files.clear();
const modules = ['packs/mos/client.mjs', 'packs/mos/browser-worker.mjs', 'packs/mos/compiler.mjs',
  'packages/core/llvm-core.mjs', 'packages/core/llvm-install.mjs', 'packages/core/package-loader.mjs'];
for (const path of modules) stage('client/' + path, readFileSync(path));
stage('client/packs/mos/profile.mjs', [
  '// Generated from the digest-verified SDK and compiler lock.',
  'export const manifestSha256 = ' + JSON.stringify(pin) + ';',
  'export const compilerRevision = ' + JSON.stringify(compiler.commit) + ';',
  'export const sdk = ' + JSON.stringify({ commit: sdk.commit, startup: sdk.startup, linker: sdk.linker }) + ';',
  '',
].join('\n'));
stage('LICENSE', readFileSync('LICENSE'));
stage('NOTICE', read('NOTICE') + '\nLLVM-MOS SDK Eater startup (reset.S, serial.S, systick.S)\n' +
  'Copyright (c) 2023 Rhys Weatherley\nSee pack/notices/SDK-LICENSE.\n');
stage('inputs.json', readFileSync('packs/mos/inputs.json'));
stage('README.md', readFileSync('packs/mos/README.md'));
const lock = JSON.parse(read('lock/inputs.json'));
const inventory = { schema: 'crispllvm-mos-candidate/1', target, manifestSha256: pin,
  build: { container: lock.containers.build, ninja: lock.tools.ninja,
    recipe: Object.fromEntries(['build-inputs.mjs', 'build-wasm.sh', 'qualify.mjs', 'check-browser.mjs']
      .map(name => [name, digest(readFileSync('packs/mos/' + name))])) },
  tools: ['clang.wasm', 'lld.wasm', 'clang.mjs', 'lld.mjs'],
  notices: { compiler: 'notices/LLVM-MOS-LICENSE.TXT',
    host: ['notices/EMSCRIPTEN-LICENSE.txt', 'notices/MUSL-COPYRIGHT.txt'],
    sdk: 'notices/SDK-LICENSE', adapter: 'notices/CrispLLVM-LICENSE' },
  sdkRuntime: runtimeMembers(sdk).filter(p => p !== 'halt.S.o'),
  localRuntime: ['halt.S.o'], modes };
stage('inventory.json', JSON.stringify(inventory, null, 2) + '\n');
if (engine !== 'chromium') {
  const first = JSON.parse(read('.cache/mos-browser.json'));
  assert.ok(first.pass && first.engine === 'chromium', 'run Chromium first');
  assert.equal(first.inventorySha256, sums.get('inventory.json'));
}
const sumsText = [...sums.keys()].sort().map(k => sums.get(k) + '  ' + k + '\n').join('');
if (engine !== 'chromium') assert.equal(digest(sumsText), JSON.parse(read('.cache/mos-browser.json')).checksumsSha256);
writeFileSync(join(pending, 'SHA256SUMS'), sumsText);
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
    const { createEaterCompiler, removeEater } = await import('/client/packs/mos/client.mjs');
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
      await removeEater();
      const fresh = await createEaterCompiler();
      try {
        const missing = await fresh.compile(sources).then(() => '', e => e.message);
        if (!missing.includes('not installed')) throw new Error('unexpected result after removal: ' + missing);
      } finally { fresh.dispose(); }
      return { results, extra: Array.from(next.rom) };
    } finally { compiler.dispose(); }
  }, { modes, sources });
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
    engine, browser: browser.version(), record, cases, recovered,
    inventorySha256: sums.get('inventory.json'), checksumsSha256: digest(sumsText), pass: true };
  renameSync(pending, candidate);
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
} finally {
  await browser.close();
  server.close();
}
