// Install the whole package from Pages or a reviewed main build on loopback.
// Both cases load only the selected package's own adapter and compilers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { chromium, firefox, webkit } from 'playwright';
import { selectRelease, verifyCandidateManifest } from './releases.mjs';
import { qualifyNavigation } from '../navigation-cases.mjs';

const { values } = parseArgs({ options: {
  browser: { type: 'string', default: 'chromium' },
  executable: { type: 'string' },
  version: { type: 'string', default: '0.4.0' },
  candidate: { type: 'string' },
  'use-proxy': { type: 'boolean' },
} });
const engines = { chromium, firefox, webkit };
assert.ok(Object.hasOwn(engines, values.browser), 'expected chromium, firefox or webkit');
const serverURL = values['use-proxy'] && (process.env.HTTPS_PROXY || process.env.https_proxy);
if (values['use-proxy']) assert.ok(serverURL, 'set HTTPS_PROXY before using --use-proxy');
const release = selectRelease(values.version);
assert.ok(['0.4.0', '0.5.0'].includes(release.version), 'expected a WASI libc++ release');
const navigation = release.version === '0.5.0';
const local = values.candidate !== undefined;
let mirror;
let version = release.version, pin = release.pin;
let base = 'https://crispstrobe.github.io/CrispLLVM/packs/' + version + '/';
if (local) {
  assert.ok(values.candidate && release.candidatePin && !serverURL, 'expected a reviewed main build without a proxy');
  const bytes = readFileSync(join(values.candidate, 'manifest.json'));
  const manifest = verifyCandidateManifest(bytes, release);
  version = manifest.version;
  pin = release.candidatePin;
  const files = new Map(manifest.files.map(f => ['/' + f.path, f.path]));
  mirror = createServer((req, res) => {
    const path = files.get(req.url);
    if (!path && req.url !== '/manifest.json') return res.writeHead(404).end();
    try {
      const data = path ? readFileSync(join(values.candidate, path)) : bytes;
      res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }).end(data);
    } catch { res.writeHead(404).end(); }
  });
}
const browser = await engines[values.browser].launch({
  executablePath: values.executable,
  proxy: serverURL ? { server: serverURL, bypass: '127.0.0.1' } : undefined,
});
const server = createServer((req, res) => res.writeHead(200, { 'Content-Type': 'text/html' })
  .end('<title>CrispLLVM pack verification</title>'));
try {
  const listen = s => new Promise((resolve, reject) => s.once('error', reject).listen(0, '127.0.0.1', resolve));
  await listen(server);
  if (mirror) {
    await listen(mirror);
    base = 'http://127.0.0.1:' + mirror.address().port + '/';
  }
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  const { record: installation, adapterSha256 } = await page.evaluate(async ({ base, pin }) => {
    // Check the adapter before executing any code from the package.
    async function verified(path, expected) {
      const response = await fetch(base + path, { cache: 'no-store' });
      if (!response.ok || response.type !== 'cors') throw new Error('pack download failed for ' + path);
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
  assert.equal(installation.files, navigation ? 287 : 286);
  assert.equal(installation.installedBytes, navigation ? 104096725 : 104056555);
  if (mirror) await new Promise(resolve => mirror.close(resolve));
  // Inject only the shared test cases. The adapter is imported from the
  // independently verified package again after the page reload.
  if (navigation) await page.addInitScript({ content: 'window.qualifyNavigation = ' + qualifyNavigation.toString() });

  // Discard the installing document, then launch the adapter and compiler
  // offline in a fresh copy of the empty app page.
  await page.reload();
  let requests = 0;
  context.on('request', r => { if (/^https?:/.test(r.url())) requests++; });
  await context.setOffline(true);
  const results = await page.evaluate(async ({ cacheName, manifestSha256, adapterSha256, navigation }) => {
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
      const { targets, operations } = await compiler.capabilities();
      let symbols;
      if (navigation) {
        if (!['hover', 'definition'].every(op => operations?.includes(op))) throw new Error('missing navigation operations');
        symbols = await window.qualifyNavigation(request => compiler.compile(request), adapter.runExport);
      }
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
      return { adapter: adapter.ADAPTER_VERSION, targets, examples, symbols, signatures: completion.signatures,
        debugLine: new TextDecoder().decode(rv.artifact).includes('.debug_line') };
    } finally { compiler.dispose(); }
  }, { ...installation, adapterSha256, navigation });
  assert.equal(requests, 0, 'network access attempted after offline switch');
  assert.equal(results.adapter, navigation ? '0.8.0' : '0.7.0');
  if (navigation) {
    assert.equal(results.symbols.checks.length, 21);
    assert.deepEqual(results.symbols.checks.filter(c => !c.pass), []);
    assert.equal(results.symbols.pass, true);
  }
  assert.equal(results.targets.length, 5);
  assert.ok(results.debugLine);
  assert.ok(results.signatures.some(s => s.activeParameter === 'int factor' &&
    s.signature.slice(...s.activeRange) === 'int factor'));
  assert.deepEqual(results.examples.map(p => [p.stdout, p.stderr, p.exitCode]),
    [['clang\nwasm\n', '', 42], ['browser\nclang\n', '', 54]]);
  assert.notEqual(results.examples[0].sha256, results.examples[1].sha256);
  console.log(JSON.stringify({ source: local ? 'main-build' : 'pages', sourceRevision: release.commit,
    browser: values.browser, browserVersion: browser.version(), installation,
    offlineRequests: requests, results, pass: true }, null, 2));
} finally {
  if (mirror?.listening) mirror.close();
  server.close();
  await browser.close();
}
