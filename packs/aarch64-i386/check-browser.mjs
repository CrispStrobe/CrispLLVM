#!/usr/bin/env node
// Offline 3-browser qualification harness (Chromium, Firefox, WebKit) for the
// optional AArch64 (Raspberry Pi 3/4/5) + i386 browser Wasm pack.
//
// Usage:
//   node packs/aarch64-i386/check-browser.mjs <chromium|firefox|webkit> \
//     --pack <assembled-pack-dir> --reference <tier3-wasm-receipt.json> --out <report.json>
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { digest } from './package.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const engineName = process.argv[2] || 'chromium';
const engines = { chromium, firefox, webkit };
assert.ok(Object.hasOwn(engines, engineName), 'expected chromium, firefox, or webkit');

const args = process.argv.slice(3);
const opt = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
const packDir = resolve(opt('--pack') || '');
const refPath = resolve(opt('--reference') || '');
const outPath = opt('--out') ? resolve(opt('--out')) : null;

const reference = JSON.parse(readFileSync(refPath, 'utf8'));
assert.equal(reference.pass, true, 'reference receipt must pass');
assert.equal(reference.cases.length, 8, 'expected 8 reference cases');

const manifestBytes = readFileSync(join(packDir, 'manifest.json'));
const manifestSha256 = digest(manifestBytes);

const CLIENT_FILES = [
  'packages/core/llvm-core.mjs',
  'packages/core/llvm-navigation.mjs',
  'packages/core/package-loader.mjs',
  'packages/core/llvm-install.mjs',
  'packs/aarch64-i386/compiler.mjs',
  'packs/aarch64-i386/browser-worker.mjs',
  'packs/aarch64-i386/host.mjs',
];

const shellUrls = ['/', ...CLIENT_FILES.map((f) => '/' + f)];
const serviceWorker = `
  const SHELL = ${JSON.stringify(shellUrls)};
  self.oninstall = (e) => e.waitUntil(caches.open('a64-shell').then((c) => c.addAll(SHELL)));
  self.onactivate = (e) => e.waitUntil(self.clients.claim());
  self.onfetch = (e) => {
    const u = new URL(e.request.url);
    if (u.origin === location.origin && SHELL.includes(u.pathname)) {
      e.respondWith(caches.open('a64-shell').then((c) => c.match(e.request)));
    }
  };
`;

function makeFixture(expected) {
  return `#include "bw_console.h"
static volatile int g_data = 19;
static volatile int g_bss;
__attribute__((noinline))
static int calc(int a, int b) { return a * b / 3 + (a * b) % 5; }
int main(void) {
    if (g_bss != 0) bw_exit(99);
    bw_puts("OK\\n");
    bw_exit(calc(6, 7) + g_data + ${expected - 35});
}
`;
}

let servingPack = true;
let unexpectedOfflineRequests = 0;

const server = createServer((req, res) => {
  const path = (req.url || '/').split('?')[0].slice(1);
  if (path === 'shell.js') {
    return res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }).end(serviceWorker);
  }
  if (path === '') {
    return res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
      .end('<!doctype html><title>AArch64 + i386 Offline Qualification</title>');
  }
  if (CLIENT_FILES.includes(path)) {
    return res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' })
      .end(readFileSync(join(ROOT, path)));
  }
  if (path.startsWith('pack/')) {
    if (!servingPack) {
      unexpectedOfflineRequests++;
      return res.writeHead(503).end('offline');
    }
    const rel = path.slice('pack/'.length);
    const full = join(packDir, rel);
    if (existsSync(full)) {
      const ct = rel.endsWith('.json') ? 'application/json'
        : rel.endsWith('.mjs') ? 'text/javascript'
          : rel.endsWith('.wasm') ? 'application/wasm'
            : 'application/octet-stream';
      return res.writeHead(200, { 'Content-Type': ct, 'Cache-Control': 'no-store' }).end(readFileSync(full));
    }
  }
  res.writeHead(404).end();
});

const browser = await engines[engineName].launch({ executablePath: process.env[engineName.toUpperCase() + '_PATH'] });
try {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(baseUrl + '/');

  // Install verified pack into IndexedDB
  const installed = await page.evaluate(async (pin) => {
    const { installPackage } = await import('/packs/aarch64-i386/host.mjs');
    return installPackage(new URL('/pack/', location.href).href, { manifestSha256: pin });
  }, manifestSha256);
  assert.equal(installed.manifestSha256, manifestSha256);

  // Cache client shell in Service Worker, then go strictly offline and reload
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/shell.js');
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
    }
  });

  servingPack = false;
  await context.setOffline(true);
  await page.reload();

  const testCases = reference.cases.map((c) => ({
    target: c.target,
    opt: c.opt,
    exitCode: c.exitCode,
    source: makeFixture(c.exitCode),
    expectedSha256: c.nativeSha256 || c.wasmSha256,
    expectedBytes: c.bytes,
  }));

  const results = await page.evaluate(async ({ cacheName, pin, cases }) => {
    const { createCompiler } = await import('/packs/aarch64-i386/host.mjs');
    const compiler = createCompiler({ cacheName, manifestSha256: pin });
    try {
      await compiler.init();
      const out = [];
      for (const c of cases) {
        const res = await compiler.compile({
          target: c.target,
          opt: c.opt,
          files: { 'main.c': c.source },
          units: ['main.c'],
        });
        out.push({
          target: c.target,
          opt: c.opt,
          exitCode: c.exitCode,
          ok: res.ok,
          bytes: res.bytes,
          sha256: res.sha256,
          error: res.error || res.stderr || null,
        });
      }
      return out;
    } finally {
      compiler.dispose();
    }
  }, { cacheName: installed.cacheName, pin: manifestSha256, cases: testCases });

  assert.equal(unexpectedOfflineRequests, 0, `unexpected offline requests: ${unexpectedOfflineRequests}`);
  for (let i = 0; i < testCases.length; i++) {
    const got = results[i];
    const exp = testCases[i];
    assert.equal(got.ok, true, `${exp.target} ${exp.opt} exit=${exp.exitCode} failed: ${got.error}`);
    assert.equal(got.bytes, exp.expectedBytes, `${exp.target} ${exp.opt} size mismatch`);
    assert.equal(got.sha256, exp.expectedSha256, `${exp.target} ${exp.opt} sha256 mismatch vs native`);
  }

  const report = {
    pass: true,
    browser: { name: engineName, version: browser.version() },
    manifestSha256,
    offline: true,
    unexpectedOfflineRequests,
    passed: results.length,
    total: results.length,
    cases: results,
  };
  if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n');
  }
  console.log(`PASS [${engineName} ${browser.version()}] offline AArch64+i386: ${results.length}/${results.length} byte-identical to native, 0 network requests`);
} finally {
  await browser.close();
  server.close();
}
