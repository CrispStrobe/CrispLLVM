// Exercise the real browser storage APIs and generated adapter with tiny packs.
// Only fetch responses and individual failing storage operations are injected.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { chromium, firefox, webkit } from 'playwright';
import { bundleAdapter } from '../../scripts/bundle-adapter.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
function pack(version) {
  const data = { 'clang.wasm': 'clang-' + version, 'lld.wasm': 'lld-' + version };
  data['manifest.json'] = JSON.stringify({ schema: 'crispllvm-package/1', name: 'test', version,
    files: Object.entries(data).map(([path, body]) => ({ path, bytes: body.length, sha256: digest(body) })) });
  return { data, pin: digest(data['manifest.json']) };
}
const original = pack('1'), replacement = pack('2');
const { values } = parseArgs({ options: {
  browser: { type: 'string', default: 'chromium' }, executable: { type: 'string' },
} });
const engines = { chromium, firefox, webkit };
assert.ok(Object.hasOwn(engines, values.browser), 'unknown browser');
const browser = await engines[values.browser].launch({ executablePath: values.executable });
const adapter = bundleAdapter();

async function check(storage) {
  const context = await browser.newContext();
  const origin = 'http://127.0.0.1';
  await context.route(origin + '/**', async route => {
    const [, path, file] = new URL(route.request().url()).pathname.split('/');
    if (!path) return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    if (path === 'adapter.js') return route.fulfill({ contentType: 'text/javascript', body: adapter });
    const body = (path === 'replacement' ? replacement : original).data[file];
    return body === undefined ? route.fulfill({ status: 404 }) : route.fulfill({ body });
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(origin);
  let deadline;
  try {
    const checks = await Promise.race([page.evaluate(async ({ storage, original, replacement }) => {
      const api = await import('/adapter.js');
      const name = 'crispllvm-storage-failures';
      const opts = { cacheName: name, storage };
      const checks = [], unhandled = [];
      window.addEventListener('unhandledrejection', event => unhandled.push(String(event.reason)));
      const ensure = (condition, message) => { if (!condition) throw new Error(message); };
      const install = (next = false) => api.installPackage(new URL(next ? '/replacement/' : '/original/', location.href),
        { ...opts, manifestSha256: (next ? replacement : original).pin });
      const intact = async (pack, label, clean = true) => {
        const inspected = await api.inspectPackage(name, opts);
        ensure(inspected.complete && inspected.record.manifestSha256 === pack.pin, label + ': installation changed');
        const read = await api.installationReader(name, { ...opts, manifestSha256: pack.pin });
        try {
          for (const [path, body] of Object.entries(pack.data)) {
            ensure(new TextDecoder().decode(await read(path)) === body, label + ': wrong ' + path);
          }
        } finally { read.close(); }
        if (clean) {
          const footprint = (await api.storageFootprint(opts)).filter(entry => entry.entries);
          ensure(footprint.length === 1 && footprint[0].name === name && footprint[0].entries === 4,
            label + ': abandoned storage ' + JSON.stringify(footprint));
        }
        checks.push(label);
      };
      // Cache.put rejects a single write. For IndexedDB, a duplicate add to the
      // existing active key produces a real asynchronous ConstraintError and
      // aborts the transaction, including all of its other writes.
      const fault = phase => {
        let hits = 0;
        const proto = storage === 'cache' ? Cache.prototype : IDBObjectStore.prototype;
        const method = phase.startsWith('cleanup') ? 'delete' : 'put';
        const saved = proto[method];
        const add = storage === 'indexeddb' ? proto.add : null;
        proto[method] = function (...args) {
          const key = storage === 'cache' ? String(args[0]?.url ?? args[0]) : String(args[method === 'put' ? 1 : 0]);
          const target = phase.startsWith('cleanup') || (phase === 'activation'
            ? key === 'active' || key.endsWith('/.crispllvm-installed.json')
            : key.endsWith('clang.wasm'));
          if (!hits && target) {
            hits++;
            if (storage === 'cache') return Promise.reject(new DOMException('injected storage failure', 'QuotaExceededError'));
            if (phase === 'cleanup-sync') throw new DOMException('injected cursor callback failure', 'UnknownError');
            return add.call(this, new Uint8Array(), 'active');
          }
          return saved.apply(this, args);
        };
        return { restore: () => { proto[method] = saved; }, hits: () => hits };
      };

      await install();
      await intact(original, 'initial install');
      for (const phase of ['member', 'activation']) {
        const injected = fault(phase);
        let error;
        try { await install(true); } catch (caught) { error = caught; } finally { injected.restore(); }
        ensure(injected.hits() === 1, phase + ': fault was not reached');
        ensure(error?.name === (storage === 'cache' ? 'QuotaExceededError' : 'ConstraintError'),
          phase + ': wrong failure ' + error);
        await intact(original, phase + ' failure preserves old bytes');
      }

      for (const phase of storage === 'indexeddb' ? ['cleanup', 'cleanup-sync'] : ['cleanup']) {
        const injected = fault(phase);
        let installed;
        try { installed = await install(true); } finally { injected.restore(); }
        ensure(injected.hits() === 1, phase + ': fault was not reached');
        ensure(installed.manifestSha256 === replacement.pin, phase + ': changed the successful result');
        await intact(replacement, phase + ' failure keeps new installation active', false);
        await install();
        await intact(original, phase + ': next install collects abandoned generations');
      }

      if (storage === 'cache') {
        // A pre-upgrade cache keeps root paths and a flat installation record.
        const record = await api.installRecord(name, opts);
        await api.removePackage(name, opts);
        const cache = await caches.open(name);
        for (const [path, body] of Object.entries(original.data)) {
          await cache.put('https://crispllvm.pack/' + path, new Response(body));
        }
        await cache.put('https://crispllvm.pack/.crispllvm-installed.json', new Response(JSON.stringify(record)));
        await intact(original, 'legacy flat installation remains readable');
        const injected = fault('activation');
        let error;
        try { await install(true); } catch (caught) { error = caught; } finally { injected.restore(); }
        ensure(injected.hits() === 1 && error?.name === 'QuotaExceededError', 'legacy activation fault was not reached');
        await intact(original, 'failed upgrade preserves legacy installation');
        await install(true);
        await intact(replacement, 'legacy installation upgrades successfully');
      }

      ensure(await api.removePackage(name, opts), 'removal did not find the installation');
      ensure(!(await api.storageFootprint(opts)).some(entry => entry.name === name), 'removal left storage behind');
      // Let transaction abort and rejection events run before checking errors.
      await new Promise(resolve => setTimeout(resolve, 0));
      ensure(unhandled.length === 0, 'unhandled rejections: ' + JSON.stringify(unhandled));
      checks.push('removal and transaction settlement');
      return checks;
    }, { storage, original, replacement }), new Promise((resolve, reject) => {
      deadline = setTimeout(() => reject(new Error(storage + ' storage test did not settle')), 30000);
    })]);
    assert.deepEqual(pageErrors, []);
    console.log('PASS', values.browser, storage, checks.join('; '));
  } finally { clearTimeout(deadline); await context.close(); }
}

try {
  await check('indexeddb');
  if (values.browser !== 'webkit') await check('cache');
} finally { await browser.close(); }
