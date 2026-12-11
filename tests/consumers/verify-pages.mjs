// End-to-end check of the published v0.4.0 pack. No checkout adapter or
// local pack files are served. This intentionally downloads the whole pack.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { chromium, firefox, webkit } from 'playwright';
import { selectRelease } from './releases.mjs';

const { values } = parseArgs({ options: {
  browser: { type: 'string', default: 'chromium' },
  executable: { type: 'string' },
  'use-proxy': { type: 'boolean' },
} });
const engines = { chromium, firefox, webkit };
assert.ok(Object.hasOwn(engines, values.browser), 'expected chromium, firefox or webkit');
const serverURL = values['use-proxy'] && (process.env.HTTPS_PROXY || process.env.https_proxy);
if (values['use-proxy']) assert.ok(serverURL, 'set HTTPS_PROXY before using --use-proxy');
const { version, pin } = selectRelease('0.4.0');
const base = 'https://crispstrobe.github.io/CrispLLVM/packs/' + version + '/';
const browser = await engines[values.browser].launch({
  executablePath: values.executable,
  proxy: serverURL ? { server: serverURL, bypass: '127.0.0.1' } : undefined,
});
const server = createServer((req, res) => res.writeHead(200, { 'Content-Type': 'text/html' })
  .end('<title>CrispLLVM published pack verification</title>'));
try {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  const { record: installation, adapterSha256 } = await page.evaluate(async ({ base, pin }) => {
    // Check the adapter before executing any code from the mirror.
    async function verified(path, expected) {
      const response = await fetch(base + path, { cache: 'no-store' });
      if (!response.ok || response.type !== 'cors') throw new Error('Pages download failed for ' + path);
      const bytes = await response.arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const hex = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
      if (hex !== expected) throw new Error('SHA-256 mismatch for ' + path);
      return bytes;
    }
    const manifest = JSON.parse(new TextDecoder().decode(await verified('manifest.json', pin)));
    const item = manifest.files.find(f => f.path === 'crispllvm-adapter.js');
    const bytes = await verified(item.path, item.sha256);
    if (bytes.byteLength !== item.bytes) throw new Error('wrong adapter size');
    // Only the small verified bootstrap belongs to the host application.
    // Persist it across the page boundary, keeping all compiler data in IndexedDB.
    sessionStorage.setItem('adapter', new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
    try { window.adapter = await import(url); } finally { URL.revokeObjectURL(url); }
    const record = await window.adapter.installPackage(base, { manifestSha256: pin });
    const verifiedPack = await window.adapter.inspectPackage(record.cacheName);
    if (!verifiedPack.complete) throw new Error('incomplete installation');
    return { record, adapterSha256: item.sha256 };
  }, { base, pin });
  assert.equal(installation.manifestSha256, pin);
  assert.equal(installation.version, version);
  assert.equal(installation.storage, 'indexeddb');
  assert.equal(installation.files, 286);
  assert.equal(installation.installedBytes, 104056555);

  // Discard the installing document, then launch the adapter and compiler
  // offline in a fresh copy of the empty app page.
  await page.reload();
  let requests = 0;
  context.on('request', r => { if (/^https?:/.test(r.url())) requests++; });
  await context.setOffline(true);
  const results = await page.evaluate(async ({ cacheName, manifestSha256, adapterSha256 }) => {
    if (navigator.onLine) throw new Error('expected offline execution');
    const bytes = new TextEncoder().encode(sessionStorage.getItem('adapter'));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
    if (hex !== adapterSha256) throw new Error('saved adapter changed across reload');
    const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
    let adapter;
    try { adapter = await import(url); } finally { URL.revokeObjectURL(url); }
    const compiler = adapter.createCompiler({ cacheName, manifestSha256 });
    async function compile(request) {
      const result = await compiler.compile({ exports: [], ...request });
      if (!result.ok) throw new Error(result.log);
      return result;
    }
    try {
      const { targets } = await compiler.capabilities();
      const examples = [];
      for (const word of ['wasm', 'browser']) {
        const program = await compile({
          target: 'wasm32-wasi-console', opt: '-O2', units: ['main.cpp'], cxxLibrary: 'libc++',
          files: { 'main.cpp': `#include <algorithm>
#include <string>
#include <vector>
#include <stdio.h>
int main() {
  std::vector<std::string> words{"${word}", "clang"};
  std::sort(words.begin(), words.end());
  for (const auto& s : words) puts(s.c_str());
  return 6 * words.front().size() + 12;
}` },
        });
        const { stdout, stderr, exitCode } = await adapter.runWasiInWorker(program.artifact).result;
        examples.push({ stdout, stderr, exitCode, sha256: program.sha256 });
      }
      const prefix = 'int answer(void){return scale(6, ';
      const completion = await compile({
        operation: 'complete', target: 'wasm32-unknown-unknown', units: ['main.c'], opt: '-O0',
        files: { 'main.c': 'int scale(int n, int factor);\n' + prefix + '7);}' },
        at: { file: 'main.c', line: 2, column: prefix.length + 1 },
      });
      const rv = await compile({
        target: 'riscv32-console', opt: '-O0', debug: true, units: ['main.c'],
        files: { 'main.c': 'int main(void){return 42;}' },
      });
      return { adapter: adapter.ADAPTER_VERSION, targets, examples, signatures: completion.signatures,
        debugLine: new TextDecoder().decode(rv.artifact).includes('.debug_line') };
    } finally { compiler.dispose(); }
  }, { ...installation, adapterSha256 });
  assert.equal(requests, 0, 'network access attempted after offline switch');
  assert.equal(results.adapter, '0.7.0');
  assert.equal(results.targets.length, 5);
  assert.ok(results.debugLine);
  assert.ok(results.signatures.some(s => s.activeParameter === 'int factor' &&
    s.signature.slice(...s.activeRange) === 'int factor'));
  assert.deepEqual(results.examples.map(p => [p.stdout, p.stderr, p.exitCode]),
    [['clang\nwasm\n', '', 42], ['browser\nclang\n', '', 54]]);
  assert.notEqual(results.examples[0].sha256, results.examples[1].sha256);
  console.log(JSON.stringify({ browser: values.browser, browserVersion: browser.version(), installation,
    offlineRequests: requests, results, pass: true }, null, 2));
} finally {
  server.close();
  await browser.close();
}
