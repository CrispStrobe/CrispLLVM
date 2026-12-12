import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCompiler } from './host.mjs';

const where = { cacheName: 'test-z80', manifestSha256: 'b'.repeat(64) };
const sources = { 'main.c': 'int main(void) { return 42; }' };
const bench = { profile: 'bench' };
const cpm = { profile: 'cpm', opt: '-O2' };

// A Worker double exercises message ordering and host lifetime independently
// of the three-engine comparison against LLVM-Z80.
function mockWorker(t) {
  const previous = globalThis.Worker;
  t.after(() => {
    if (previous) globalThis.Worker = previous;
    else delete globalThis.Worker;
  });
  const workers = [];
  globalThis.Worker = class {
    messages = [];
    terminated = 0;
    constructor(url, options) {
      assert.match(url.href, /\/browser-worker\.mjs$/);
      assert.equal(options.type, 'module');
      workers.push(this);
    }
    postMessage(data) { this.messages.push(structuredClone(data)); }
    terminate() { this.terminated++; }
    reply(data) { this.onmessage({ data }); }
  };
  return workers;
}

function image(id, profile) {
  return { type: 'image', id, profile, bytes: Uint8Array.of(1, 2, 3),
    symbols: { _start: profile === 'bench' ? 0 : 0x100 }, stats: [] };
}

test('require an IndexedDB pin and validate projects before starting a Worker', async t => {
  const workers = mockWorker(t);
  for (const bad of [{ cacheName: '' }, { manifestSha256: 'x'.repeat(64) }, { storage: 'cache' }]) {
    assert.throws(() => createCompiler({ ...where, ...bad }), /pinned Z80/);
  }
  for (const timeLimitMs of [0, 0.5, 2147483648]) {
    assert.throws(() => createCompiler(where, { limits: { timeLimitMs } }), /invalid timeout/);
  }
  const compiler = createCompiler(where);
  await assert.rejects(compiler.compile(sources), /profile/);
  await assert.rejects(compiler.compile(sources, { ...bench, opt: '-O3' }), /optimization/);
  await assert.rejects(compiler.compile({ '../main.c': '' }, cpm), /invalid source path/);
  assert.equal(workers.length, 0);
  compiler.dispose();
});

test('single active job, diagnostics, stale messages and profile changes', async t => {
  const workers = mockWorker(t);
  const compiler = createCompiler(where);
  t.after(compiler.dispose);
  const first = compiler.compile(sources, bench);
  const [worker] = workers;
  assert.deepEqual(worker.messages, [{ ...where, ...bench, opt: '-Os', id: 1, sources }]);
  await assert.rejects(compiler.compile(sources, cpm), /busy/);
  worker.reply({ id: 1, type: 'error', message: 'main.c:1: error' });
  await assert.rejects(first, /main\.c:1/);
  const second = compiler.compile(sources, cpm);
  assert.deepEqual(worker.messages[1], { ...where, ...cpm, id: 2, sources });
  worker.reply(image(1, 'bench'));
  worker.reply(image(2, 'cpm'));
  const { type, id, ...expected } = image(2, 'cpm');
  assert.deepEqual(await second, expected);
  assert.equal(workers.length, 1);
  const third = compiler.compile(sources, bench);
  worker.reply(image(3, 'cpm'));
  await assert.rejects(third, /invalid Z80 response/);
});

test('dispose cancels pending work, ignores late results and is idempotent', async t => {
  const workers = mockWorker(t);
  const compiler = createCompiler(where);
  const pending = compiler.compile(sources, bench);
  compiler.dispose();
  workers[0].reply(image(1, 'bench'));
  compiler.dispose();
  await assert.rejects(pending, /stopped/);
  await assert.rejects(compiler.compile(sources, cpm), /stopped/);
  assert.equal(workers[0].terminated, 1);
});

test('watchdog and Worker failures terminate the handle, a new handle can compile', async t => {
  const workers = mockWorker(t);
  const stalled = createCompiler(where, { limits: { timeLimitMs: 10 } });
  await assert.rejects(stalled.compile(sources, bench), /timeout/);
  await assert.rejects(stalled.compile(sources, cpm), /timeout/);
  const failed = createCompiler(where);
  const pending = failed.compile(sources, cpm);
  workers[1].onerror({ message: 'startup failed' });
  await assert.rejects(pending, /startup failed/);
  const next = createCompiler(where);
  const recovered = next.compile(sources, bench);
  workers[2].reply(image(1, 'bench'));
  assert.equal((await recovered).profile, 'bench');
  next.dispose();
  assert.deepEqual(workers.map(w => w.terminated), [1, 1, 1]);
});
