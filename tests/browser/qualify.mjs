#!/usr/bin/env node
// Drive a qualification suite in a real browser.
//   node tests/browser/qualify.mjs <pkgDir> [--suite llvm01|lifecycle|offline|bundle] [--storage indexeddb|cache]
//        [--browser chromium|firefox|webkit] [--report <file>] [--timeout <s>]
//   node tests/browser/qualify.mjs <pkgDir> --manual <host-label> --report-dir <new-dir>
//
// Two origins, as in deployment: the APP server serves the page, the shared
// cases and the adapter modules (which an application ships itself); the PACKAGE
// server serves the compiler pack with CORS and brotli, and can be stopped,
// restarted or made to fail one file, so offline use is a real network loss.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { brotliCompressSync, constants as zc } from 'node:zlib';

const BROTLI_QUALITY = 9;
const brotli = (b) => brotliCompressSync(b, { params: { [zc.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY } });
import { join, resolve, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manualSession } from './manual.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const pkg = resolve(args[0]);
const opt = (name, d) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : d; };
const browserName = opt('--browser', 'chromium');
const suite = opt('--suite', 'llvm01');
const storage = opt('--storage', 'indexeddb');
const samples = opt('--samples', '');
const reportPath = opt('--report', null);
const timeoutMs = Number(opt('--timeout', 15 * 60)) * 1000;

const ADAPTER = ['llvm-host.mjs', 'llvm-worker.mjs', 'llvm-core.mjs', 'llvm-navigation.mjs', 'package-loader.mjs', 'llvm-install.mjs', 'freestanding-runner.mjs'];
const TYPES = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.html': 'text/html',
  '.wasm': 'application/wasm', '.json': 'application/json', '.h': 'text/plain', '.c': 'text/plain', '.txt': 'text/plain' };

async function serveFile(res, file, headers = {}, compress = false, acceptEncoding = '') {
  try {
    if (!(await stat(file)).isFile()) throw new Error('not a file');
  } catch { res.writeHead(404, headers).end(); return; }
  let body = await readFile(file);
  const h = { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store', ...headers };
  if (compress && /\bbr\b/.test(acceptEncoding)) {
    body = brotliCache.get(file) || brotliCache.set(file, brotli(body)).get(file);
    h['content-encoding'] = 'br';
  }
  res.writeHead(200, h).end(body);
}
const brotliCache = new Map();

let manual;
const app = createServer(async (req, res) => {
  if (manual && await manual.handle(req, res)) return;
  const rel = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '');
  if (rel.startsWith('adapter/')) {
    const name = rel.slice('adapter/'.length);
    if (!ADAPTER.includes(name)) { res.writeHead(404).end(); return; }
    await serveFile(res, join(pkg, name));
    return;
  }
  if (manual && !['tests/browser/manual-client.mjs', 'tests/cases.mjs', 'tests/offline.mjs'].includes(rel) &&
      !/^fixtures\/two-file\/(main\.c|scale\.[ch])$/.test(rel)) { res.writeHead(404).end(); return; }
  const file = join(ROOT, rel);
  if (!file.startsWith(ROOT) || !/^(tests|fixtures)\//.test(rel)) { res.writeHead(404).end(); return; }
  await serveFile(res, file);
});

let failPath = null;
const pkgHandler = async (req, res) => {
  const cors = { 'access-control-allow-origin': '*', 'timing-allow-origin': '*' };
  const rel = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '');
  if (rel === failPath) { res.writeHead(500, cors).end(); return; }
  const file = join(pkg, rel);
  if (!file.startsWith(pkg)) { res.writeHead(403, cors).end(); return; }
  await serveFile(res, file, cors, true, req.headers['accept-encoding'] || '');
};
let pkgServer = null;
let pkgPort = 0;
const sockets = new Set();
async function startPackageServer() {
  pkgServer = createServer(pkgHandler);
  pkgServer.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((r, reject) => pkgServer.once('error', reject).listen(pkgPort, '127.0.0.1', r));
  pkgPort = pkgServer.address().port;
}
async function stopPackageServer() {
  for (const s of sockets) s.destroy();
  await new Promise((r) => pkgServer.close(r));
  pkgServer = null;
}

await new Promise((r) => app.listen(0, '127.0.0.1', r));
await startPackageServer();
const appOrigin = `http://127.0.0.1:${app.address().port}`;
const pkgUrl = `http://127.0.0.1:${pkgPort}/`;

const manifestBytes = await readFile(join(pkg, 'manifest.json'));
const { name, version } = JSON.parse(manifestBytes);
const pin = createHash('sha256').update(manifestBytes).digest('hex');
const pack = { name, version, manifestSha256: pin };
if (args.includes('--manual')) {
  try {
    if (['--browser', '--suite', '--storage', '--report'].some((flag) => args.includes(flag))) {
      throw new Error('Manual mode runs llvm01 and offline/IndexedDB together. Use --report-dir for both reports.');
    }
    manual = manualSession({ appOrigin, pkgUrl, pack, timeoutMs, label: opt('--manual'), dir: opt('--report-dir'),
      samples: Number(samples || 20), startPackageServer, stopPackageServer, packSize,
      setFailPath: (file) => { failPath = file; } });
    process.exitCode = (await manual.done) ? 0 : 1;
  } finally {
    await new Promise((resolve) => app.close(resolve));
    if (pkgServer) await stopPackageServer();
  }
  process.exit(process.exitCode);
}

const playwright = await import('playwright');
const browser = await playwright[browserName].launch();
const context = await browser.newContext();
const page = await context.newPage();
const consoleLines = [];
const note = (line) => { consoleLines.push(line); console.log(line); };
page.on('console', (m) => note(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => note(`[pageerror] ${e.message}`));
page.on('worker', (w) => note(`[worker] started ${w.url()}`));
await page.exposeFunction('__harness', async (cmd, arg) => {
  note(`[harness] ${cmd} ${arg ?? ''}`);
  if (cmd === 'stopPackageServer') await stopPackageServer();
  else if (cmd === 'startPackageServer') await startPackageServer();
  else if (cmd === 'failPath') failPath = arg || null;
  return true;
});

// The offline suite spans page loads: install, then reload with the package
// server gone, then reload again once it is back.
const phases = suite === 'offline' ? ['install', 'offline', 'recover'] : [null];
const report = { suite, storage, pass: true, phases: {}, package: pack };
for (const phase of phases) {
  if (phase === 'offline') await stopPackageServer();
  if (phase === 'recover') await startPackageServer();
  const q = new URLSearchParams({ suite, pkg: pkgUrl, pin, storage, ...(samples ? { samples } : {}), ...(phase ? { phase } : {}) });
  await page.goto(`${appOrigin}/tests/browser/index.html?${q}`);
  await page.waitForFunction(() => window.__report, null, { timeout: timeoutMs, polling: 1000 });
  const r = await page.evaluate(() => window.__report);
  if (phase) report.phases[phase] = r; else Object.assign(report, r);
  report.pass = report.pass && !!r.pass;
  if (!r.pass) break;
}
report.browser = { name: browserName, version: browser.version() };
report.console = consoleLines;
await browser.close();
app.close();
if (pkgServer) await stopPackageServer();

if (suite === 'offline') report.size = await packSize();

if (reportPath) writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
const allChecks = [...(report.checks || []), ...Object.values(report.phases).flatMap((p) => p.checks || [])];
for (const c of allChecks) {
  console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name}`);
  if (!c.pass) console.log(JSON.stringify(c, null, 2));
}
for (const r of [report, ...Object.values(report.phases)]) if (r.error) console.log(`ERROR ${r.error}`);
console.log(`${suite}${suite === 'offline' ? ` (${storage})` : ''} on ${browserName} ${report.browser.version}: ${report.pass ? 'PASS' : 'FAIL'}`);
process.exit(report.pass ? 0 : 1);

async function packSize() {
  // Compressed size of the pack as served (brotli, theoretical payload if the browser negotiated br).
  const manifest = JSON.parse(await readFile(join(pkg, 'manifest.json'), 'utf8'));
  let br = 0;
  let raw = 0;
  let libcxxBrotliBytes = 0;
  for (const f of manifest.files) {
    const bytes = await readFile(join(pkg, f.path));
    raw += bytes.length;
    const compressed = (brotliCache.get(join(pkg, f.path)) || brotli(bytes)).length;
    br += compressed;
    if (f.component?.startsWith('wasi-libcxx')) libcxxBrotliBytes += compressed;
  }
  console.log('LLVM-12 libc++ Brotli payload bytes', libcxxBrotliBytes);
  return { libcxxBrotliBytes, files: manifest.files.length, installedBytes: raw, brotliBytes: br, brotliQuality: BROTLI_QUALITY };
}
