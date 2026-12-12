// Exercise the external browser protocol. These temporary test reports are
// automation output and never qualify an operator's device.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { readPinnedManifest, verifyManualReceipts } from './verify-manual.mjs';

const [pkg, executablePath, samples = '1'] = process.argv.slice(2);
const root = mkdtempSync(join(tmpdir(), 'crispllvm-external-'));
const dir = join(root, 'smoke');
const browser = await chromium.launch({ executablePath, args: ['--disable-gpu'] });
const child = spawn(process.execPath, [fileURLToPath(new URL('qualify.mjs', import.meta.url)), pkg,
  '--manual', 'smoke', '--report-dir', dir, '--samples', samples], { stdio: ['ignore', 'pipe', 'inherit'] });
const closed = once(child, 'close');
try {
  const lines = createInterface({ input: child.stdout });
  let url;
  for await (const line of lines) {
    if (line.startsWith('Open ')) { url = new URL(line.slice(5)); break; }
  }
  assert.ok(url);
  const page = await browser.newPage();
  await page.goto(url.origin + '/tests/cases.mjs');
  // An unrelated application can use a completely different object store layout.
  await page.evaluate(() => new Promise((resolve, reject) => {
    const q = indexedDB.open('crispllvm-pack-unrelated', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('private').put('untouched', 1);
    q.onerror = () => reject(q.error);
    q.onsuccess = () => { q.result.close(); resolve(); };
  }));
  const urls = [];
  page.on('console', (msg) => { if (msg.text().startsWith('[offline:')) console.log(msg.text()); });
  page.on('pageerror', (error) => console.error(error.message));
  page.on('framenavigated', (frame) => urls.push(frame.url()));
  await page.goto(url.href);
  await page.waitForFunction(() => /^(PASS|FAIL|Could not)/.test(document.querySelector('#status')?.textContent),
    null, { timeout: 240000 });
  const message = await page.locator('#status').innerText();
  assert.match(message, /^PASS/);
  assert.equal((await closed)[0], 0, message);
  assert.deepEqual(urls, [0, 1, 2, 3].map((n) => new URL(String(n), url).href));
  assert.deepEqual(await page.evaluate(async () => (await indexedDB.databases()).map((db) => db.name)),
    ['crispllvm-pack-unrelated']);
  assert.equal(await page.evaluate(() => new Promise((resolve, reject) => {
    const q = indexedDB.open('crispllvm-pack-unrelated');
    q.onsuccess = () => {
      const get = q.result.transaction('private').objectStore('private').get(1);
      get.onsuccess = () => { q.result.close(); resolve(get.result); };
      get.onerror = () => reject(get.error);
    };
    q.onerror = () => reject(q.error);
  })), 'untouched');
  const read = (suite) => JSON.parse(readFileSync(join(dir, suite + '-smoke.json')));
  const online = read('llvm01'), offline = read('offline');
  for (const receipt of [online, offline]) {
    assert.equal(receipt.pass, true);
    assert.equal(receipt.operator.label, 'smoke');
    assert.equal(receipt.operator.shortRun, Number(samples) < 20);
    assert.equal(receipt.browser.name, 'external');
    assert.equal(receipt.browser.userAgent, await page.evaluate(() => navigator.userAgent));
    assert.equal(receipt.browser.webdriver, true);
  }
  assert.equal(online.checks.length, 10);
  assert.deepEqual(offline.package, online.package);
  assert.deepEqual(Object.keys(offline.phases), ['install', 'offline', 'recover']);
  assert.equal(Object.values(offline.phases).flatMap((p) => p.checks).length, 15);
  assert.equal(offline.phases.offline.timing.cold.totalMs.n, Number(samples));
  assert.equal(offline.phases.offline.timing.warm.totalMs.n, Number(samples));
  assert.ok(offline.size.brotliBytes > 0);
  const manifestPath = join(pkg, 'manifest.json');
  const pin = createHash('sha256').update(readFileSync(manifestPath)).digest('hex');
  const summary = verifyManualReceipts(online, offline, readPinnedManifest(manifestPath, pin), pin);
  assert.equal(summary.checks, 25);
  assert.equal(summary.eligibleForDeviceReview, false);
  console.log('External Chromium smoke passed', online.package, online.browser, offline.size,
    offline.phases.offline.timing, offline.phases.offline.engineRetries);
} finally {
  child.kill();
  await browser.close();
  rmSync(root, { recursive: true, force: true });
}
