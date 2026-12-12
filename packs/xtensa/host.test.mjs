import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import test from 'node:test';
import { bundleEsp32 } from './package.mjs';
import { createCompiler as unbundled } from './host.mjs';

const pin = { cacheName: 'esp32-test', manifestSha256: 'a'.repeat(64) };
const installed = { ...pin, storage: 'indexeddb' };
const sources = { 'main.c': 'int main(void) { return 42; }' };
const image = id => ({ id, type: 'image', elf: new Uint8Array(64), stats: [{ tool: 'lld', runMs: 1, memoryBytes: 4096 }] });

// Test the exact generated single-file module with a controlled Worker.
const { createCompiler } = await import('data:text/javascript;base64,' + Buffer.from(bundleEsp32()).toString('base64'));

function mockWorker(t) {
  const prior = globalThis.Worker;
  t.after(() => {
    if (prior) globalThis.Worker = prior;
    else delete globalThis.Worker;
  });
  const workers = [];
  globalThis.Worker = class {
    messages = [];
    terminated = 0;
    constructor(url, options) {
      assert.equal(options.type, 'module');
      this.url = url;
      workers.push(this);
    }
    postMessage(data) { this.messages.push(structuredClone(data)); }
    terminate() { this.terminated++; }
    reply(data) { this.onmessage({ data }); }
  };
  return workers;
}

test('validate the installation, embedded source, timeout and request before starting a Worker', async t => {
  const workers = mockWorker(t);
  assert.throws(() => unbundled(installed), /missing embedded/);
  for (const bad of [null, pin, { ...installed, storage: 'cache' }, { ...installed, cacheName: '' },
    { ...installed, manifestSha256: 'x'.repeat(64) }]) assert.throws(() => createCompiler(bad), /pinned ESP32/);
  for (const timeLimitMs of [0, -1, 0.5, 2147483648]) {
    assert.throws(() => createCompiler(installed, { limits: { timeLimitMs } }), /invalid timeout/);
  }
  const c = createCompiler(installed);
  await assert.rejects(c.compile(sources, { opt: '-O3' }), /optimization/);
  await assert.rejects(c.compile({ '../main.c': '' }), /invalid source path/);
  assert.equal(workers.length, 0);
  c.dispose();
});

test('reuse one Worker after diagnostics, ignore stale replies and accept transferred ELF bytes', async t => {
  const workers = mockWorker(t);
  const c = createCompiler(installed);
  t.after(c.dispose);
  const first = c.compile(sources);
  const [w] = workers;
  const workerSource = await resolveObjectURL(w.url).text();
  assert.match(workerSource, /async function openEsp32/);
  const scope = {};
  new Function('self', workerSource)(scope);
  assert.equal(typeof scope.onmessage, 'function');
  assert.deepEqual(w.messages, [{ id: 1, ...pin, sources, opt: '-Os' }]);
  await assert.rejects(c.compile(sources), { message: 'ESP32 compiler busy' });
  w.reply({ type: 'error', id: 1, message: 'undefined symbol: calc' });
  await assert.rejects(first, /undefined symbol: calc/);
  const second = c.compile(sources, { opt: '-O2' });
  assert.deepEqual(w.messages[1], { id: 2, ...pin, sources, opt: '-O2' });
  w.reply({ type: 'error', id: 1, message: 'stale' });
  const result = image(2);
  const transferred = structuredClone(result, { transfer: [result.elf.buffer] });
  w.reply(transferred);
  const { elf, stats } = await second;
  assert.equal(result.elf.byteLength, 0);
  assert.equal(elf, transferred.elf);
  assert.deepEqual(stats, result.stats);
  for (const bad of [{ elf: new Uint8Array(8) }, { stats: null }, { type: 'other' }]) {
    const pending = c.compile(sources);
    w.reply({ ...image(w.messages.at(-1).id), ...bad });
    await assert.rejects(pending, /invalid ESP32 response/);
  }
  assert.equal(workers.length, 1);
});

test('stop cancels a pending request, ignores late results and revokes the module URL once', async t => {
  const workers = mockWorker(t);
  const c = createCompiler(installed);
  const pending = c.compile(sources);
  c.dispose();
  workers[0].reply(image(1));
  c.dispose();
  await assert.rejects(pending, { message: 'ESP32 compiler stopped' });
  await assert.rejects(c.compile(sources), { message: 'ESP32 compiler stopped' });
  assert.equal(workers[0].terminated, 1);
  assert.equal(resolveObjectURL(workers[0].url), undefined);
});

test('watchdog and Worker errors stop only the affected handle', async t => {
  const workers = mockWorker(t);
  for (const [fail, message] of [[() => {}, /timeout/], [w => w.onerror({ message: 'load failed' }), /load failed/],
    [w => w.onmessageerror(), /unreadable/]]) {
    const c = createCompiler(installed, { limits: { timeLimitMs: 10 } });
    const pending = c.compile(sources);
    const w = workers.at(-1);
    fail(w);
    await assert.rejects(pending, message);
    await assert.rejects(c.compile(sources), message);
    assert.equal(w.terminated, 1);
    assert.equal(resolveObjectURL(w.url), undefined);
  }
});
