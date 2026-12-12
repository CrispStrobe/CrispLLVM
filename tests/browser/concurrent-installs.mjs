// Cross-tab LLVM-03 regression. Only the two tiny compiler members are synthetic.
// Playwright supplies their responses, while the browser owns the storage.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { chromium, firefox, webkit } from 'playwright';
import { bundleAdapter } from '../../scripts/bundle-adapter.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
function pack(version) {
  const data = { 'clang.wasm': 'clang-' + version, 'lld.wasm': 'lld-' + version };
  const files = Object.entries(data).map(([path, body]) => ({ path, bytes: body.length, sha256: digest(body) }));
  data['manifest.json'] = JSON.stringify({ schema: 'crispllvm-package/1', name: 'test', version, files });
  return { data, pin: digest(data['manifest.json']) };
}
const original = pack('1'), replacement = pack('2');
const adapter = bundleAdapter();
const { values } = parseArgs({ options: {
  browser: { type: 'string', default: 'chromium' },
  executable: { type: 'string' },
} });
const engines = { chromium, firefox, webkit };
assert.ok(Object.hasOwn(engines, values.browser), 'unknown browser');
const browser = await engines[values.browser].launch({ executablePath: values.executable });

async function check(storage) {
  const context = await browser.newContext();
  const origin = 'http://127.0.0.1';
  let resume;
  await context.route(origin + '/**', async route => {
    const [, path, file] = new URL(route.request().url()).pathname.split('/');
    if (!path) return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    if (path === 'adapter.js') return route.fulfill({ contentType: 'text/javascript', body: adapter });
    if (path === 'slow' && file === 'lld.wasm') await resume.promise;
    const body = (path === 'replacement' ? replacement : original).data[file];
    return body ? route.fulfill({ body }) : route.fulfill({ status: 404 });
  });
  const [a, b] = await Promise.all([context.newPage(), context.newPage()]);
  await Promise.all([a, b].map(async page => {
    await page.goto(origin);
    await page.evaluate(async ({ storage, pin, next }) => {
      const api = await import('/adapter.js');
      const name = api.cacheNameFor(pin);
      window.inspect = async () => {
        const { complete, record, missing } = await api.inspectPackage(name, { storage });
        return { complete, pin: record?.manifestSha256, missing, footprint: await api.storageFootprint({ storage }) };
      };
      window.removeOther = () => api.removePackage(name + '-other', { storage });
      window.start = action => {
        window.done = null;
        window.controller = new AbortController();
        const target = action === 'other' ? name + '-other' : name;
        const task = action === 'remove' ? api.removePackage(target, { storage }) :
          api.installPackage(new URL('/' + action + '/', location.href), {
            storage, signal: controller.signal, manifestSha256: action === 'replacement' ? next : pin,
            cacheName: ['replacement', 'other'].includes(action) ? target : undefined,
            onProgress({ done, total }) {
              if (action === 'replacement' && done === total) controller.abort();
            },
          });
        task.then(result => window.done = result === true ? 'removed' : result.manifestSha256,
          error => window.done = error.name === 'AbortError' ? error.name : String(error));
      };
    }, { storage, pin: original.pin, next: replacement.pin });
  }));

  async function expect(page, result) {
    const done = await page.waitForFunction(() => window.done);
    assert.equal(await done.jsonValue(), result);
  }
  async function intact() {
    assert.deepEqual(await a.evaluate(() => window.inspect()), {
      complete: true, pin: original.pin, missing: [],
      footprint: [{ name: 'crispllvm-pack-' + original.pin, entries: 4 }],
    });
  }

  // A has written its first member. B must queue behind A before it can
  // delete staging data. Observe contention directly, without a timing guess.
  for (const action of ['install', 'cancel', 'remove']) {
    resume = Promise.withResolvers();
    let queued;
    try {
      const requested = a.waitForRequest('**/slow/lld.wasm');
      await a.evaluate(() => window.start('slow'));
      await requested;
      if (action === 'install') {
        // An unrelated installation on the same backend must not wait for A.
        await b.evaluate(() => window.start('other'));
        await expect(b, original.pin);
        assert.equal(await b.evaluate(() => window.removeOther()), true);
      }
      await b.evaluate(action => window.start(action), action);
      queued = await b.evaluate(async () => {
        const deadline = performance.now() + 10000;
        while (!window.done && performance.now() < deadline) {
          const { held, pending } = await navigator.locks.query();
          if (pending.some(p => held.some(h => p.name === h.name && p.clientId !== h.clientId &&
              p.mode === 'exclusive' && h.mode === 'exclusive'))) return true;
        }
        return false;
      });
      if (action === 'cancel') {
        await b.evaluate(() => controller.abort());
        await expect(b, 'AbortError'); // must settle while A is still paused
      }
    } finally { resume.resolve(); }
    await expect(a, original.pin);
    if (action !== 'cancel') await expect(b, action === 'remove' ? 'removed' : original.pin);
    if (action === 'remove') {
      const { complete, footprint } = await b.evaluate(() => window.inspect());
      assert.equal(complete, false);
      assert.deepEqual(footprint, []);
    } else await intact();
    assert.ok(queued, storage + ' ' + action + ' never queued');
    if (action === 'install') {
      await b.evaluate(() => window.start('replacement'));
      await expect(b, 'AbortError');
      await intact();
    }
  }
  await context.close();
  console.log('PASS', values.browser, storage, 'concurrent installs, independent name, final-progress abort, queued abort and removal');
}

try {
  await check('indexeddb');
  if (values.browser !== 'webkit') await check('cache');
} finally { await browser.close(); }
