// Install the whole package from Pages or verified local files on loopback.
// Both cases load only the selected package's own adapter and compilers.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { chromium, firefox, webkit } from 'playwright';
import { selectDeployment, selectRelease, verifyCandidateManifest } from './releases.mjs';
import { sha256 } from './pack.mjs';
import { optionalRelease, optionalDeployment, checkOptional } from './optional-pages.mjs';
import { generalManifest, generalInitScript, checkGeneral } from './general-pages.mjs';
import { pagesDiagnostics } from './pages-diagnostics.mjs';
import { packageSource, verifyXtensaCandidate } from './xtensa-candidate.mjs';

const { values } = parseArgs({ options: {
  browser: { type: 'string', default: 'chromium' },
  executable: { type: 'string' },
  version: { type: 'string' },
  'index-sha256': { type: 'string' },
  candidate: { type: 'string' },
  evidence: { type: 'string' },
  family: { type: 'string' },
  pack: { type: 'string' },
  'use-proxy': { type: 'boolean' },
  'failure-report': { type: 'string' },
} });
// A successful repeat must not leave a previous failure looking current.
if (values['failure-report']) rmSync(values['failure-report'], { force: true });
const source = packageSource(values);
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
}
const indexSha256 = values['index-sha256'];
if (indexSha256 !== undefined) {
  assert.match(indexSha256, /^[a-f0-9]{64}$/);
  assert.ok(!local && values.version === undefined, 'deployment selects its own published version');
}
let mirror, candidate, candidateRelease, qualification;
if (local) {
  const release = select(values.version);
  const bytes = readFileSync(join(local, 'manifest.json'));
  if (source === 'development-candidate') {
    ({ release: candidateRelease, qualification } = verifyXtensaCandidate(local, values.evidence));
    assert.equal(sha256(bytes), candidateRelease.pin, 'candidate changed after qualification verification');
  } else if (values.candidate) {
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
const diagnostics = pagesDiagnostics();
let page, phase = 'setup', selected;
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
  page = await context.newPage();
  diagnostics.attach(context, page);
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  const packs = 'https://crispstrobe.github.io/CrispLLVM/packs/' + (family ? family + '/' : '');
  diagnostics.packageBase(packs);
  phase = 'select-package';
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
  const release = candidateRelease ?? select(deployment?.published ?? values.version);
  const version = candidate?.version ?? release.version;
  const pin = candidate ? release.candidatePin : release.pin;
  const base = local ? 'http://127.0.0.1:' + mirror.address().port + '/' : packs + version + '/';
  selected = { version, manifestSha256: pin, sourceRevision: release.commit, qualification, base };
  diagnostics.packageBase(base);
  phase = 'install';
  const { record: installation, adapterSha256, manifestText, progress } = await page.evaluate(async ({ base, pin }) => {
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
    const manifestText = new TextDecoder('utf-8', { fatal: true }).decode(await verified('manifest.json', pin));
    const manifest = JSON.parse(manifestText);
    window.crispllvmInstallProgress = { file: '', done: 0, total: manifest.files.length,
      bytes: 0, totalBytes: manifest.files.reduce((sum, file) => sum + file.bytes, 0) };
    const item = manifest.files.find(f => f.path === 'crispllvm-adapter.js');
    const bytes = await verified(item.path, item.sha256);
    if (bytes.byteLength !== item.bytes) throw new Error('wrong adapter size');
    // Only the small verified bootstrap belongs to the host application.
    // Persist it across the page boundary, keeping all compiler data in IndexedDB.
    sessionStorage.setItem('adapter', new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
    try { window.adapter = await import(url); } finally { URL.revokeObjectURL(url); }
    const record = await window.adapter.installPackage(base, { manifestSha256: pin,
      onProgress: value => { window.crispllvmInstallProgress = value; } });
    const verifiedPack = await window.adapter.inspectPackage(record.cacheName);
    if (!verifiedPack.complete) throw new Error('incomplete installation');
    return { record, adapterSha256: item.sha256, manifestText, progress: window.crispllvmInstallProgress };
  }, { base, pin });
  diagnostics.installProgress(progress);
  phase = 'verify-installation';
  assert.equal(installation.manifestSha256, pin);
  assert.equal(installation.version, version);
  assert.equal(installation.storage, 'indexeddb');
  const general = family ? null : generalManifest(manifestText, release, { candidate: Boolean(candidate) });
  if (mirror) await new Promise(resolve => mirror.close(resolve));
  // Inject only the shared test cases. The adapter is imported from the
  // independently verified package again after the page reload.
  if (general) await page.addInitScript({ content: generalInitScript(general) });

  phase = 'offline-reload';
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
  phase = 'offline-queries';
  const results = family ? await checkOptional(page, installation, release) :
    await checkGeneral(page, installation, general);
  assert.deepEqual(unexpected, [], 'offline HTTP requests: ' + unexpected.join(', '));
  console.log(JSON.stringify({ source, family, sourceRevision: release.commit, qualification, deployment,
    browser: values.browser, browserVersion: browser.version(), installation,
    offlineReload: true, offlineRequests: unexpected.length, results, pass: true }, null, 2));
} catch (error) {
  // The failed evaluate leaves its last completed-member progress in the page.
  // Reading diagnostics must not replace the original verification failure.
  if (page) {
    try { diagnostics.installProgress(await page.evaluate(() => window.crispllvmInstallProgress)); } catch {}
  }
  const report = { schema: 'crispllvm-pages-failure/1', pass: false, at: new Date().toISOString(),
    source, family,
    browser: values.browser, browserVersion: browser.version(), phase,
    requested: { version: values.version, indexSha256 }, selected,
    error: { name: String(error.name ?? 'Error').slice(0, 128),
      message: String(error.message ?? error).slice(0, 8192) }, ...diagnostics.snapshot() };
  const text = JSON.stringify(report, null, 2) + '\n';
  if (values['failure-report']) {
    try {
      mkdirSync(dirname(values['failure-report']), { recursive: true });
      writeFileSync(values['failure-report'], text);
    } catch (writeError) { console.error('Could not write failure report:', writeError.message); }
  }
  console.error(text);
  throw error;
} finally {
  if (mirror?.listening) mirror.close();
  if (server.listening) server.close();
  await browser.close();
}
