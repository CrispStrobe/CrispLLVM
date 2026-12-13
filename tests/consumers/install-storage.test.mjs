// Exercise the real installer and readers with tiny packages. Only transport
// and Cache Storage are doubles; failures occur at the storage API boundary.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { installPackage, inspectPackage, installRecord, installationReader,
  listInstalled, removePackage } from '../../packages/core/llvm-install.mjs';

const origin = 'https://crispllvm.pack/';
const recordKey = origin + '.crispllvm-installed.json';
const base = 'https://compiler.example.test/';
const name = 'crispllvm-pack-storage-regression';
const options = { cacheName: name, storage: 'cache' };
const digest = value => createHash('sha256').update(value).digest('hex');
function pack(version) {
  const members = { 'clang.wasm': 'clang-' + version, 'resource/empty.h': '' };
  const manifest = JSON.stringify({ schema: 'crispllvm-package/1', name: 'test', version,
    files: Object.entries(members).map(([path, body]) =>
      ({ path, bytes: Buffer.byteLength(body), sha256: digest(body) })) });
  return { pin: digest(manifest), version, files: { ...members, 'manifest.json': manifest } };
}
const original = pack('1'), replacement = pack('2');

function fixture(t) {
  const savedFetch = globalThis.fetch, savedCaches = globalThis.caches;
  const stores = new Map(), writes = [];
  let selected = original, intercept = () => {};
  const keyOf = key => typeof key === 'string' ? key : key.url;
  globalThis.caches = {
    has: async cacheName => stores.has(cacheName),
    keys: async () => [...stores.keys()],
    async delete(cacheName) {
      intercept('remove', cacheName);
      return stores.delete(cacheName);
    },
    async open(cacheName) {
      if (!stores.has(cacheName)) stores.set(cacheName, new Map());
      const entries = stores.get(cacheName);
      return {
        async put(request, response) {
          const key = keyOf(request);
          intercept('put', key);
          entries.set(key, response.clone());
          writes.push(key);
        },
        async delete(request) {
          const key = keyOf(request);
          intercept('delete', key);
          return entries.delete(key);
        },
        async match(request) {
          const key = keyOf(request);
          intercept('match', key);
          return entries.get(key)?.clone();
        },
        keys: async () => [...entries.keys()].map(key => new Request(key)),
      };
    },
  };
  globalThis.fetch = async (url, opts) => {
    opts.signal?.throwIfAborted();
    const path = new URL(url).pathname.slice(1);
    return Object.hasOwn(selected.files, path) ? new Response(selected.files[path])
      : new Response(null, { status: 404 });
  };
  t.after(() => {
    globalThis.fetch = savedFetch;
    if (savedCaches === undefined) delete globalThis.caches;
    else globalThis.caches = savedCaches;
  });
  return {
    stores, writes,
    select(value) { selected = value; writes.length = 0; },
    intercept(handler) { intercept = handler; },
    install: extra => installPackage(base, { ...options, manifestSha256: selected.pin, ...extra }),
    async active() { return stores.get(name)?.get(recordKey)?.clone().json(); },
    seedLegacy() {
      const record = { cacheName: name, storage: 'cache', manifestSha256: original.pin,
        name: 'test', version: '1', files: 2, installedBytes: 7, source: base,
        installedAt: '2026-12-13T00:00:00.000Z' };
      stores.set(name, new Map(Object.entries(original.files).map(([path, body]) => [origin + path, new Response(body)])));
      stores.get(name).set(recordKey, new Response(JSON.stringify(record)));
      return record;
    },
  };
}

async function intact(f, expected, { leftovers = false } = {}) {
  const inspected = await inspectPackage(name, options);
  assert.equal(inspected.complete, true);
  assert.equal(inspected.record.manifestSha256, expected.pin);
  assert.equal(Object.hasOwn(inspected.record, 'generation'), false, 'public record remains unchanged');
  const reader = await installationReader(name, { ...options, manifestSha256: expected.pin });
  try {
    for (const [path, body] of Object.entries(expected.files)) {
      assert.equal(new TextDecoder().decode(await reader(path)), body);
    }
  } finally { reader.close(); }
  assert.deepEqual(await listInstalled(options), [inspected.record]);
  assert.deepEqual(await installRecord(name, options), inspected.record);
  assert.deepEqual([...f.stores.keys()], [name]);
  if (!leftovers) assert.equal(f.stores.get(name).size, Object.keys(expected.files).length + 1);
}

test('activation changes one record without recopying verified members', async t => {
  const f = fixture(t);
  await f.install();
  const first = await f.active();
  assert.match(first.generation, /^[0-9a-f]{16}$/);
  await intact(f, original);
  f.select(replacement);
  await f.install();
  const next = await f.active();
  assert.notEqual(next.generation, first.generation);
  assert.deepEqual(f.writes, [...Object.keys(replacement.files).filter(p => p !== 'manifest.json'), 'manifest.json']
    .map(p => origin + '.crispllvm-generations/' + next.generation + '/' + p).concat(recordKey));
  await intact(f, replacement);
  assert.equal(await removePackage(name, options), true);
  assert.deepEqual([...f.stores.keys()], []);
});

for (const stage of ['member', 'manifest', 'activation']) {
  test(`failed ${stage} write preserves the previous installation and removes staging`, async t => {
    const f = fixture(t);
    await f.install();
    const before = await f.active();
    f.select(replacement);
    const failure = new DOMException('storage is full', 'QuotaExceededError');
    f.intercept((op, key) => {
      if (op === 'put' && (stage === 'activation' ? key === recordKey
        : key.endsWith(stage === 'manifest' ? '/manifest.json' : '/resource/empty.h'))) throw failure;
    });
    await assert.rejects(f.install(), error => error === failure);
    assert.deepEqual(await f.active(), before);
    await intact(f, original);
  });
}

test('a failed first activation leaves no installation or staged members', async t => {
  const f = fixture(t);
  const failure = new DOMException('record write failed', 'QuotaExceededError');
  f.intercept((op, key) => { if (op === 'put' && key === recordKey) throw failure; });
  await assert.rejects(f.install(), error => error === failure);
  assert.deepEqual([...f.stores.keys()], []);
  assert.equal((await inspectPackage(name, options)).installed, false);
});

test('post-activation cleanup failure keeps the new install and the next writer collects leftovers', async t => {
  const f = fixture(t);
  await f.install();
  const before = await f.active();
  f.select(replacement);
  f.intercept((op, key) => {
    if (op === 'delete' && key.includes('/' + before.generation + '/')) throw new Error('delete failed');
  });
  assert.equal((await f.install()).manifestSha256, replacement.pin);
  await intact(f, replacement, { leftovers: true });
  assert.ok([...f.stores.get(name).keys()].some(key => key.includes('/' + before.generation + '/')));
  f.intercept(() => {});
  await f.install();
  await intact(f, replacement);
});

test('rollback cleanup failure preserves the original error and leaves inactive data for a later writer', async t => {
  const f = fixture(t);
  await f.install();
  f.select(replacement);
  const failure = new DOMException('activation failed', 'QuotaExceededError');
  f.intercept((op, key) => {
    if (op === 'put' && key === recordKey) throw failure;
    if (op === 'delete') throw new Error('rollback cleanup failed');
  });
  await assert.rejects(f.install(), error => error === failure);
  await intact(f, original, { leftovers: true });
  f.intercept(() => {});
  await f.install();
  await intact(f, replacement);
});

test('legacy flat installation stays readable through failed activation and migrates only on success', async t => {
  const f = fixture(t);
  const legacy = f.seedLegacy();
  await intact(f, original);
  f.select(replacement);
  const failure = new DOMException('cannot activate', 'QuotaExceededError');
  f.intercept((op, key) => { if (op === 'put' && key === recordKey) throw failure; });
  await assert.rejects(f.install(), error => error === failure);
  assert.deepEqual(await f.active(), legacy);
  await intact(f, original);
  f.intercept(() => {});
  await f.install();
  await intact(f, replacement);
  assert.match((await f.active()).generation, /^[0-9a-f]{16}$/);
  assert.equal(f.stores.get(name).has(origin + 'clang.wasm'), false);
});

test('cancellation while activation is pending completes the committed installation', async t => {
  const f = fixture(t);
  await f.install();
  f.select(replacement);
  const controller = new AbortController();
  f.intercept((op, key) => { if (op === 'put' && key === recordKey) controller.abort(); });
  assert.equal((await f.install({ signal: controller.signal })).manifestSha256, replacement.pin);
  await intact(f, replacement);
});

for (const [label, body] of [
  ['invalid JSON', '{broken'],
  ['null record', 'null'],
  ['non-object record', '42'],
  ['array record', '[]'],
  ['invalid generation', JSON.stringify({ generation: 'not-a-generation', record: { manifestSha256: original.pin } })],
  ['missing generation record', JSON.stringify({ generation: '0123456789abcdef' })],
  ['malformed generation record', JSON.stringify({ generation: '0123456789abcdef', record: { manifestSha256: 'bad' } })],
  ['malformed legacy record', JSON.stringify({ manifestSha256: 'bad' })],
]) {
  test(`repair of ${label} preserves unknown bytes on failure and succeeds on retry`, async t => {
    const f = fixture(t);
    await f.install();
    const entries = f.stores.get(name);
    entries.set(recordKey, new Response(body));
    entries.set(origin + 'unknown-legacy-member', new Response('preserve this'));
    entries.set(origin + '.crispllvm-generations/0123456789abcdef/unknown-member', new Response('preserve this too'));
    const before = await Promise.all([...entries].map(async ([key, value]) => [key, await value.clone().text()]));
    const malformed = error => error.name === 'PackageError' && /installation record/.test(error.message);
    await assert.rejects(inspectPackage(name, options), malformed);
    await assert.rejects(installationReader(name, options), malformed);
    await assert.rejects(installRecord(name, options), malformed);
    f.select(replacement);
    for (const stage of ['member', 'activation']) {
      const failure = new DOMException('repair failed during ' + stage, 'QuotaExceededError');
      f.intercept((op, key) => {
        if (op === 'put' && (stage === 'activation' ? key === recordKey : key.endsWith('/resource/empty.h'))) throw failure;
      });
      await assert.rejects(f.install(), error => error === failure);
      const after = await Promise.all([...entries].map(async ([key, value]) => [key, await value.clone().text()]));
      assert.deepEqual(after, before, 'failed repair preserves every unknown previous entry');
    }
    f.intercept(() => {});
    await f.install();
    await intact(f, replacement);
  });
}

test('record storage read errors propagate without starting repair or deleting data', async t => {
  const f = fixture(t);
  await f.install();
  const before = await f.active();
  f.select(replacement);
  const failure = new DOMException('cache read failed', 'InvalidStateError');
  f.intercept((op, key) => { if (op === 'match' && key === recordKey) throw failure; });
  await assert.rejects(f.install(), error => error === failure);
  await assert.rejects(inspectPackage(name, options), error => error === failure);
  assert.deepEqual(f.writes, []);
  f.intercept(() => {});
  assert.deepEqual(await f.active(), before);
  await intact(f, original);
});

test('record response-body failures propagate without being mistaken for malformed JSON', async t => {
  const f = fixture(t);
  await f.install();
  const entries = f.stores.get(name), saved = entries.get(recordKey);
  const failure = new Error('cache body could not be read');
  entries.set(recordKey, new Response(new ReadableStream({ start(controller) { controller.error(failure); } })));
  f.select(replacement);
  await assert.rejects(f.install(), error => error === failure);
  await assert.rejects(installRecord(name, options), error => error === failure);
  assert.deepEqual(f.writes, []);
  entries.set(recordKey, saved);
  await intact(f, original);
});
