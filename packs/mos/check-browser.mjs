// Run after packs/mos/qualify.mjs with the optional mos-wasm tools in place.
// The unmodified shared installer and loader verify the test-only MOS pack.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { target, modes, runtimeMembers } from './compiler.mjs';
import { bootEater } from './eater.mjs';

const digest = b => createHash('sha256').update(b).digest('hex');
const read = p => readFileSync(p, 'utf8');
const reportPath = '.cache/mos-browser.json';
rmSync(reportPath, { force: true });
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
const modules = new Set(['packs/mos/browser-worker.mjs', 'packs/mos/compiler.mjs',
  'packages/core/llvm-core.mjs', 'packages/core/llvm-install.mjs', 'packages/core/package-loader.mjs']);
let serving = true;
let unexpected = 0;
const server = createServer(({ url }, res) => {
  const path = url.slice(1);
  const serve = (type, bytes) => res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(bytes);
  if (!path) return serve('text/html', '<!doctype html><title>Offline MOS gate</title>');
  if (modules.has(path)) return serve('text/javascript', readFileSync(path));
  if (path.startsWith('pack/')) {
    if (!serving) unexpected++;
    else if (files.has(path.slice(5))) return serve('application/octet-stream', files.get(path.slice(5)));
  }
  res.writeHead(404).end();
});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  const record = await page.evaluate(async manifestSha256 => {
    const { installPackage } = await import('/packages/core/llvm-install.mjs');
    return installPackage(location.origin + '/pack/', { manifestSha256 });
  }, pin);
  serving = false;
  await page.reload();
  await page.evaluate(() => new Promise((resolve, reject) => {
    const worker = window.mos = new Worker('/packs/mos/browser-worker.mjs', { type: 'module' });
    worker.onerror = e => reject(new Error(e.message));
    worker.onmessage = e => e.data.type === 'ready' ? resolve() : reject(new Error('bad startup'));
  }));
  await context.setOffline(true);
  const results = await page.evaluate(message => new Promise((resolve, reject) => {
    const worker = window.mos;
    const cases = [];
    const timer = setTimeout(() => reject(new Error('MOS Worker timeout')), 240000);
    worker.onerror = e => reject(new Error(e.message));
    worker.onmessage = ({ data }) => {
      if (data.type === 'rom') cases.push({ ...data, rom: Array.from(data.rom) });
      else if (data.type === 'done') { clearTimeout(timer); worker.terminate(); resolve(cases); }
      else reject(new Error(data.message));
    };
    worker.postMessage(message);
  }), { record, sdk, sources });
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
    browser: browser.version(), record, cases, pass: true };
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
} finally {
  await browser.close();
  server.close();
}
