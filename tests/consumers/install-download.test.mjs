// Consumer-facing install contract without downloading a real compiler.
// Fake only fetch and Cache Storage; use the actual installer, manifest hashing,
// staged activation, progress reporting and inspection.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { installPackage, inspectPackage } from '../../packages/core/llvm-install.mjs';

const base = 'https://pack.example.test/';
const digest = value => createHash('sha256').update(value).digest('hex');
const name = 'crispllvm-install-regression';
const opts = { cacheName: name, storage: 'cache' };
function pack(version) {
  const members = { 'clang.wasm': 'clang-' + version, 'bits/socket.h': '' };
  const manifest = JSON.stringify({ schema: 'crispllvm-package/1', name: 'test',
    version, files: Object.entries(members).map(([path, body]) =>
      ({ path, bytes: Buffer.byteLength(body), sha256: digest(body) })) });
  return { pin: digest(manifest), files: { 'manifest.json': manifest, ...members } };
}
const original = pack('1'), replacement = pack('2');

function fixture(t) {
  const previousFetch = globalThis.fetch;
  const previousCaches = globalThis.caches;
  const stores = new Map(), calls = new Map(), progress = [];
  let selected = original, intercept = () => undefined;
  globalThis.caches = {
    has: async n => stores.has(n),
    delete: async n => stores.delete(n),
    keys: async () => [...stores.keys()],
    open: async n => {
      if (!stores.has(n)) stores.set(n, new Map());
      const entries = stores.get(n);
      return {
        put: async (key, response) => { entries.set(key, response.clone()); },
        delete: async key => entries.delete(key),
        match: async key => entries.get(key)?.clone(),
        keys: async () => [...entries.keys()],
      };
    },
  };
  globalThis.fetch = async (url, options) => {
    options.signal?.throwIfAborted();
    const path = new URL(url).pathname.slice(1);
    const count = (calls.get(path) || 0) + 1;
    calls.set(path, count);
    const handled = await intercept(path, count);
    if (handled !== undefined) return handled;
    return Object.hasOwn(selected.files, path)
      ? new Response(selected.files[path]) : new Response(null, { status: 404 });
  };
  t.after(() => {
    globalThis.fetch = previousFetch;
    if (previousCaches === undefined) delete globalThis.caches;
    else globalThis.caches = previousCaches;
  });
  return {
    calls, progress, stores,
    select(value, handler = () => undefined) {
      selected = value; intercept = handler; calls.clear(); progress.length = 0;
    },
    install: (extra = {}) => installPackage(base, { ...opts, manifestSha256: selected.pin,
      onProgress: value => progress.push(value), ...extra }),
    inspect: () => inspectPackage(name, opts),
  };
}
async function intact(f, pin) {
  const inspected = await f.inspect();
  assert.equal(inspected.complete, true);
  assert.equal(inspected.record.manifestSha256, pin);
  assert.deepEqual([...f.stores.keys()], [name]);
}

function timingObserver(t, { unsupported = false } = {}) {
  const previous = globalThis.PerformanceObserver;
  let callback, disconnected = 0;
  const pending = [];
  globalThis.PerformanceObserver = class {
    constructor(fn) { callback = fn; }
    observe(options) {
      assert.deepEqual(options, { type: 'resource' });
      if (unsupported) throw new Error('resource timing is unsupported');
    }
    takeRecords() { return pending.splice(0); }
    disconnect() { disconnected++; }
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.PerformanceObserver;
    else globalThis.PerformanceObserver = previous;
  });
  return {
    deliver: entries => callback({ getEntries: () => entries }),
    queue: entries => pending.push(...entries),
    get disconnected() { return disconnected; },
  };
}

test('transfer totals include retry attempts once and retain unique file counts', async t => {
  const f = fixture(t), timing = timingObserver(t);
  f.select(original, (path, count) => {
    const failed = path === 'clang.wasm' && count === 1;
    const [startTime, transferSize, encodedBodySize] = path === 'manifest.json' ? [1, 300, 200]
      : path === 'bits/socket.h' ? [300, 100, 0] : failed ? [10, 37, 11] : [200, 107, 7];
    const entry = { name: base + path, startTime, duration: 1, transferSize, encodedBodySize };
    // The final member appears only in the pending queue. Earlier entries
    // appear again as separate objects so deduplication cannot rely on identity.
    if (path !== 'bits/socket.h') timing.deliver([entry]);
    timing.queue([{ ...entry }]);
    if (failed) return new Response('unavailable', { status: 503 });
  });
  const installed = f.install();
  timing.deliver([{ name: 'https://unrelated.example/file', startTime: 0, duration: 1,
    transferSize: 999, encodedBodySize: 999 }]);
  const result = await installed;
  assert.equal(result.downloadRetries, 1);
  assert.deepEqual(result.transfer, { expectedFiles: 3, reportedFiles: 3,
    transferSize: 544, encodedBodySize: 218 });
  assert.equal(timing.disconnected, 1);
  await intact(f, original.pin);
});

for (const unsupported of [false, true]) {
  test(`transfer sizes remain unknown when resource timing is ${unsupported ? 'unsupported' : 'empty'}`, async t => {
    const f = fixture(t), timing = timingObserver(t, { unsupported });
    const result = await f.install();
    assert.deepEqual(result.transfer, { expectedFiles: 3, reportedFiles: 0,
      transferSize: null, encodedBodySize: null });
    assert.equal(timing.disconnected, 1);
    await intact(f, original.pin);
  });
}

test('retry rejected fetch, failed body and 503; verify zero-length member and progress', async t => {
  const f = fixture(t);
  f.select(original, (path, count) => {
    if (path === 'manifest.json' && count === 1) throw new TypeError('network failed');
    if (path === 'clang.wasm' && count === 1) return new Response(new ReadableStream({
      start(controller) { controller.error(new Error('body dropped')); },
    }));
    if (path === 'bits/socket.h' && count <= 2) return new Response(null, { status: 503 });
  });
  const result = await f.install();
  assert.equal(result.downloadRetries, 4);
  assert.deepEqual(Object.fromEntries(f.calls), { 'manifest.json': 2, 'clang.wasm': 2, 'bits/socket.h': 3 });
  assert.deepEqual(f.progress.map(p => [p.file, p.done]), [['clang.wasm', 1], ['bits/socket.h', 2]]);
  await intact(f, original.pin);
});
test('exhausted transport attempts preserve the previous installation', async t => {
  const f = fixture(t);
  assert.equal((await f.install()).downloadRetries, 0);
  f.select(replacement, path => path === 'bits/socket.h' ? new Response(null, { status: 502 }) : undefined);
  await assert.rejects(f.install(), e => e.name === 'PackageError' && e.file === 'bits/socket.h' &&
    /HTTP 502.*3 attempts/.test(e.message));
  assert.equal(f.calls.get('bits/socket.h'), 3);
  assert.deepEqual(f.progress.map(p => p.file), ['clang.wasm']);
  await intact(f, original.pin);
});
test('404, 403, 429 and wrong member digest fail without retry', async t => {
  const f = fixture(t);
  await f.install();
  for (const status of [404, 403, 429]) {
    f.select(replacement, path => path === 'bits/socket.h' ? new Response(null, { status }) : undefined);
    await assert.rejects(f.install(), e => e.name === 'PackageError' && e.file === 'bits/socket.h' &&
      e.message.includes('HTTP ' + status));
    assert.equal(f.calls.get('bits/socket.h'), 1);
    await intact(f, original.pin);
  }
  f.select(replacement, path => path === 'clang.wasm' ? new Response('clang-X') : undefined);
  await assert.rejects(f.install(), e => e.name === 'PackageError' && /sha256 mismatch/.test(e.message));
  assert.equal(f.calls.get('clang.wasm'), 1);
  await intact(f, original.pin);
});
test('manifest pin mismatch is never retried or staged', async t => {
  const f = fixture(t);
  await f.install();
  f.select(replacement);
  await assert.rejects(f.install({ manifestSha256: original.pin }), e => e.name === 'PackageError' &&
    e.file === 'manifest.json' && /not the pinned/.test(e.message));
  assert.deepEqual(Object.fromEntries(f.calls), { 'manifest.json': 1 });
  await intact(f, original.pin);
});
test('abort during retry delay stops the retry and preserves the previous installation', async t => {
  const f = fixture(t);
  await f.install();
  const controller = new AbortController();
  const reason = new Error('stop installation');
  f.select(replacement, path => {
    if (path === 'bits/socket.h') {
      setTimeout(() => controller.abort(reason), 0);
      throw new TypeError('network failed');
    }
  });
  await assert.rejects(f.install({ signal: controller.signal }), e => e === reason);
  assert.equal(f.calls.get('bits/socket.h'), 1);
  await intact(f, original.pin);
});
