// Install the whole package from Pages or verified local files on loopback.
// Both cases load only the selected package's own adapter and compilers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { chromium, firefox, webkit } from 'playwright';
import { selectDeployment, selectRelease, verifyCandidateManifest } from './releases.mjs';
import { sha256 } from './pack.mjs';
import { optionalRelease, optionalDeployment, checkOptional } from './optional-pages.mjs';
import { qualifyNavigation } from '../navigation-cases.mjs';

const { values } = parseArgs({ options: {
  browser: { type: 'string', default: 'chromium' },
  executable: { type: 'string' },
  version: { type: 'string' },
  'index-sha256': { type: 'string' },
  candidate: { type: 'string' },
  family: { type: 'string' },
  pack: { type: 'string' },
  'use-proxy': { type: 'boolean' },
} });
const engines = { chromium, firefox, webkit };
assert.ok(Object.hasOwn(engines, values.browser), 'expected chromium, firefox or webkit');
const serverURL = values['use-proxy'] && (process.env.HTTPS_PROXY || process.env.https_proxy);
if (values['use-proxy']) assert.ok(serverURL, 'set HTTPS_PROXY before using --use-proxy');
const { family } = values;
const select = version => family ? optionalRelease(family, version) : selectRelease(version ?? '0.4.0');
if (family !== undefined) assert.ok(['mos', 'z80', 'xtensa'].includes(family), 'expected mos, z80 or xtensa');
const local = values.candidate ?? values.pack;
if (local !== undefined) {
  assert.ok(local && !serverURL, 'expected a local directory without a proxy');
  if (values.candidate !== undefined) assert.ok(!family && values.pack === undefined,
    '--candidate only accepts a general main build');
}
const indexSha256 = values['index-sha256'];
if (indexSha256 !== undefined) {
  assert.match(indexSha256, /^[a-f0-9]{64}$/);
  assert.ok(!local && values.version === undefined, 'deployment selects its own published version');
}
let mirror, candidate;
if (local) {
  const release = select(values.version);
  const bytes = readFileSync(join(local, 'manifest.json'));
  if (values.candidate) {
    assert.ok(release.candidatePin, 'expected a reviewed main build');
    candidate = verifyCandidateManifest(bytes, release);
  } else {
    assert.equal(sha256(bytes), release.pin, 'local package differs from the reviewed pin');
  }
  const files = new Map(JSON.parse(bytes).files.map(f => ['/' + f.path, f.path]));
  mirror = createServer((req, res) => {
    const path = files.get(req.url);
    if (!path && req.url !== '/manifest.json') return res.writeHead(404).end();
    try {
      const data = path ? readFileSync(join(local, path)) : bytes;
      res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }).end(data);
    } catch { res.writeHead(404).end(); }
  });
}
const browser = await engines[values.browser].launch({
  executablePath: values.executable,
  proxy: serverURL ? { server: serverURL, bypass: '127.0.0.1' } : undefined,
});
// Only supply the empty host document. No package requests can be
// fulfilled by the test app, including requests made by module Workers.
const shell = `<!doctype html><title>Offline shell</title><link rel="icon" href="data:,">`;
const worker = `
  self.onactivate = event => event.waitUntil(self.clients.claim());
  self.onfetch = event => {
    const req = event.request;
    if (req.mode === 'navigate' && req.method === 'GET' && req.url === self.registration.scope) {
      event.respondWith(new Response(${JSON.stringify(shell)}, { headers: { 'Content-Type': 'text/html' } }));
    }
  };
`;
const server = createServer((req, res) => {
  if (req.url === '/shell.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(worker);
  if (req.url !== '/') return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
    .end('<title>Install</title><link rel="icon" href="data:,">');
});
try {
  const listen = s => new Promise((resolve, reject) => s.once('error', reject).listen(0, '127.0.0.1', resolve));
  await listen(server);
  if (mirror) await listen(mirror);
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  const packs = 'https://crispstrobe.github.io/CrispLLVM/packs/' + (family ? family + '/' : '');
  let deployment;
  if (indexSha256) {
    const text = await page.evaluate(async url => {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) throw new Error('Pages index HTTP ' + response.status);
      return response.text();
    }, packs + 'index.json?sha256=' + indexSha256);
    deployment = family ? optionalDeployment(family, text, indexSha256) : selectDeployment(text, indexSha256);
    if (!family && deployment.requested !== deployment.published) {
      console.error('::warning::Release request v' + deployment.requested +
        ' differs from the mirror. Verifying only published v' + deployment.published + '.');
    }
  }
  const release = select(deployment?.published ?? values.version);
  if (!family) assert.ok(['0.4.0', '0.5.0'].includes(release.version), 'expected a WASI libc++ release');
  const navigation = !family && release.version === '0.5.0';
  const version = candidate?.version ?? release.version;
  const pin = candidate ? release.candidatePin : release.pin;
  const base = local ? 'http://127.0.0.1:' + mirror.address().port + '/' : packs + version + '/';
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
  if (mirror) await new Promise(resolve => mirror.close(resolve));
  // Inject only the shared test cases. The adapter is imported from the
  // independently verified package again after the page reload.
  if (navigation) await page.addInitScript({ content: 'window.qualifyNavigation = ' + qualifyNavigation.toString() });

  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/shell.js');
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await new Promise(resolve => server.close(resolve));
  const app = page.url();
  const unexpected = [];
  let reloading = true;
  context.on('request', r => {
    // A service-worker navigation is also a Playwright request. Permit
    // only that document during reload. Count even failed fetches.
    if (reloading && r.isNavigationRequest() && r.method() === 'GET' && r.url() === app) return;
    if (/^https?:/.test(r.url())) unexpected.push(r.method() + ' ' + r.url());
  });
  await context.setOffline(true);
  await page.reload();
  reloading = false;
  assert.equal(await page.title(), 'Offline shell');
  await page.evaluate(async adapterSha256 => {
    if (navigator.onLine) throw new Error('expected offline execution');
    const bytes = new TextEncoder().encode(sessionStorage.getItem('adapter'));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
    if (hex !== adapterSha256) throw new Error('saved adapter changed across reload');
    const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
    try { window.adapter = await import(url); } finally { URL.revokeObjectURL(url); }
  }, adapterSha256);
  const results = family ? await checkOptional(page, installation, release) :
    await checkGeneral(page, installation, navigation);
  assert.deepEqual(unexpected, [], 'offline HTTP requests: ' + unexpected.join(', '));
  const source = candidate ? 'main-build' : local ? 'local-pack' : 'pages';
  console.log(JSON.stringify({ source, family, sourceRevision: release.commit, deployment,
    browser: values.browser, browserVersion: browser.version(), installation,
    offlineReload: true, offlineRequests: unexpected.length, results, pass: true }, null, 2));
} finally {
  if (mirror?.listening) mirror.close();
  if (server.listening) server.close();
  await browser.close();
}

async function checkGeneral(page, installation, navigation) {
  assert.equal(installation.files, navigation ? 287 : 286);
  assert.equal(installation.installedBytes, navigation ? 104096725 : 104056555);
  const results = await page.evaluate(async ({ cacheName, manifestSha256, navigation }) => {
    const { adapter } = window;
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
  }, { ...installation, navigation });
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
  return results;
}
