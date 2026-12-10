#!/usr/bin/env node
// Serve the package and the shared cases, then drive them in a real browser.
//   node tests/browser/qualify.mjs <pkgDir> [--suite llvm01|lifecycle] [--browser chromium] [--report <file>]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { join, resolve, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as playwright from 'playwright';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const pkg = resolve(args[0]);
const opt = (name, d) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : d; };
const browserName = opt('--browser', 'chromium');
const suite = opt('--suite', 'llvm01');
const reportPath = opt('--report', null);
const timeoutMs = Number(opt('--timeout', 15 * 60)) * 1000;

const TYPES = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.html': 'text/html',
  '.wasm': 'application/wasm', '.json': 'application/json', '.h': 'text/plain', '.c': 'text/plain' };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^\/+/, '');
  const [base, sub] = rel.startsWith('pkg/') ? [pkg, rel.slice(4)] : [ROOT, rel || 'tests/browser/index.html'];
  const file = join(base, sub);
  if (!file.startsWith(base)) { res.writeHead(403).end(); return; }
  try {
    if (!(await stat(file)).isFile()) throw new Error('not a file');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await playwright[browserName].launch();
const page = await browser.newPage();
const consoleLines = [];
const note = (line) => { consoleLines.push(line); console.log(line); };
page.on('console', (m) => note(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => note(`[pageerror] ${e.message}`));
page.on('worker', (w) => note(`[worker] started ${w.url()}`));
page.on('requestfailed', (r) => note(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`));
await page.goto(`${origin}/tests/browser/index.html?suite=${suite}`);
await page.waitForFunction(() => window.__report, null, { timeout: timeoutMs, polling: 1000 });
const report = await page.evaluate(() => window.__report);
report.browser = { name: browserName, version: browser.version() };
report.console = consoleLines;
await browser.close();
server.close();

if (reportPath) writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
for (const c of report.checks || []) {
  console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name}`);
  if (!c.pass) console.log(JSON.stringify(c, null, 2));
}
if (report.error) console.log(`ERROR ${report.error}`);
console.log(`${suite} on ${browserName} ${report.browser.version}: ${report.pass ? 'PASS' : 'FAIL'}`);
process.exit(report.pass ? 0 : 1);
