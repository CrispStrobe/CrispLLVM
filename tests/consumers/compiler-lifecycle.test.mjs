import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { bundleAdapter } from '../../scripts/bundle-adapter.mjs';

// Exercise the public handle in the real generated adapter without building
// LLVM. Controlled Worker events cover startup failures and late messages that
// are difficult to force reliably with a real compiler. structuredClone keeps
// the browser's synchronous postMessage refusal for unsupported request values.
const bundle = bundleAdapter().replace(/^export \{[^\n]*\};$/m, '');
const tick = () => new Promise(resolve => setImmediate(resolve));

function harness({ constructorFailures = 0, initFailures = 0,
  constructorError = new Error('Worker construction refused'),
  initError = new Error('Worker init dispatch refused') } = {}) {
  const workers = [], timers = new Map();
  let nextTimer = 1;
  class Worker {
    constructor() {
      if (constructorFailures-- > 0) throw constructorError;
      this.messages = [];
      this.terminations = 0;
      workers.push(this);
    }
    postMessage(data) {
      if (data.type === 'init' && initFailures-- > 0) throw initError;
      this.messages.push(structuredClone(data));
    }
    terminate() { this.terminations++; }
    message(data) { this.onmessage({ data }); }
    ready() { this.message({ type: 'ready', capabilities: { targets: ['wasm32-unknown-unknown'] } }); }
    result(jobId, result = { ok: true }) { this.message({ type: 'result', jobId, result }); }
    crash() { this.onerror({ message: 'Worker crashed', preventDefault() {} }); }
  }
  const context = createContext({ URL, Worker,
    setTimeout(fn, delay) { const id = nextTimer++; timers.set(id, { fn, delay }); return id; },
    clearTimeout(id) { timers.delete(id); }, queueMicrotask,
  });
  const api = runInContext(bundle + '\n({ createCompiler, CompileStopped });', context);
  const compiler = api.createCompiler({ workerUrl: 'https://example.test/worker.js',
    packageUrl: 'https://example.test/pack/' }, { limits: { initTimeLimitMs: 100, timeLimitMs: 200 } });
  return { compiler, workers, timers,
    fireTimer() {
      assert.equal(timers.size, 1, 'exactly one watchdog must be active');
      const [[id, { fn }]] = timers;
      timers.delete(id);
      fn();
    },
  };
}

function observe(promise) {
  const state = { status: 'pending', settlements: 0 };
  promise.then(value => Object.assign(state, { status: 'resolved', value, settlements: state.settlements + 1 }),
    error => Object.assign(state, { status: 'rejected', error, settlements: state.settlements + 1 }));
  return state;
}

function rejected(state, code, message) {
  assert.equal(state.status, 'rejected', 'the public promise must settle');
  assert.equal(state.settlements, 1);
  if (code) {
    assert.equal(state.error.name, 'CompileStopped');
    assert.equal(state.error.code, code);
  }
  if (message) assert.match(state.error.message, message);
}

test('dispose while loading settles capabilities and every job and releases the watchdog', async t => {
  const h = harness();
  const { compiler, workers, timers } = h;
  t.after(() => compiler.dispose());
  const caps = observe(compiler.capabilities());
  const anotherCaps = observe(compiler.capabilities());
  const first = compiler.submit({});
  const firstResult = observe(first.result);
  const queued = compiler.submit({});
  const queuedResult = observe(queued.result);
  assert.equal(workers.length, 1);
  compiler.dispose();
  compiler.dispose();
  await tick();
  for (const result of [caps, anotherCaps, firstResult, queuedResult]) rejected(result, 'disposed');
  assert.equal(workers[0].terminations, 1);
  assert.equal(timers.size, 0);
  assert.equal(compiler.stats.running, null);
  assert.equal(compiler.stats.queued, 0);
  workers[0].ready();
  workers[0].result(first.id);
  workers[0].crash();
  await tick();
  assert.equal(caps.settlements, 1);
  assert.equal(firstResult.settlements, 1);
  assert.equal(workers.length, 1);
  await assert.rejects(compiler.capabilities(), { code: 'disposed' });
  await assert.rejects(compiler.compile({}), { code: 'disposed' });
});

test('cancelling startup rejects that generation and restarts the queued job', async t => {
  const { compiler, workers, timers } = harness();
  t.after(() => compiler.dispose());
  const caps = observe(compiler.capabilities());
  const first = compiler.submit({});
  const firstResult = observe(first.result);
  const second = compiler.submit({});
  const secondResult = observe(second.result);
  assert.equal(first.cancel(), true);
  await tick();
  rejected(caps, 'cancelled');
  rejected(firstResult, 'cancelled');
  assert.equal(secondResult.status, 'pending');
  assert.equal(workers.length, 2);
  assert.equal(workers[0].terminations, 1);
  workers[0].ready();
  workers[0].result(second.id, { ok: false, log: 'stale result' });
  workers[0].crash();
  workers[1].ready();
  await tick();
  assert.equal(workers[1].messages.at(-1).jobId, second.id);
  workers[1].result(second.id);
  await tick();
  assert.equal(secondResult.status, 'resolved');
  assert.equal(secondResult.value.ok, true);
  assert.equal(secondResult.value.jobId, second.id);
  assert.equal(compiler.stats.workersStarted, 2);
  assert.equal(compiler.stats.workersTerminated, 1);
  assert.equal(timers.size, 0);
});

for (const kind of ['constructor', 'init']) {
  for (const operation of ['capabilities', 'compile']) {
    test(`${kind} failure rejects ${operation} and allows a later fresh Worker`, async t => {
      const { compiler, workers, timers } = harness({ [`${kind}Failures`]: 1 });
      t.after(() => compiler.dispose());
      const result = observe(operation === 'capabilities' ? compiler.capabilities() : compiler.compile({}));
      await tick();
      rejected(result, 'init-error', /refused/);
      assert.equal(compiler.stats.running, null);
      assert.equal(timers.size, 0);
      if (kind === 'init') assert.equal(workers[0].terminations, 1);
      const job = compiler.submit({});
      const nextResult = observe(job.result);
      const next = workers.at(-1);
      next.ready();
      await tick();
      next.result(job.id);
      await tick();
      assert.equal(nextResult.status, 'resolved');
      assert.equal(nextResult.value.ok, true);
      assert.equal(timers.size, 0);
    });
  }
}

test('uncloneable request rejects promptly and does not strand a queued job', async t => {
  const { compiler, workers, timers } = harness();
  t.after(() => compiler.dispose());
  const caps = observe(compiler.capabilities());
  workers[0].ready();
  await tick();
  assert.equal(caps.status, 'resolved');
  const bad = compiler.submit({ files: {}, callback() {} });
  const badResult = observe(bad.result);
  const good = compiler.submit({ files: {} });
  const goodResult = observe(good.result);
  await tick();
  rejected(badResult, 'worker-crashed', /could not be cloned|clone/i);
  assert.equal(workers[0].terminations, 1);
  assert.equal(workers.length, 2);
  assert.equal(goodResult.status, 'pending');
  assert.equal(timers.size, 1);
  workers[0].result(bad.id);
  workers[1].ready();
  await tick();
  workers[1].result(good.id);
  await tick();
  assert.equal(goodResult.status, 'resolved');
  assert.equal(goodResult.value.ok, true);
  assert.equal(badResult.settlements, 1);
  assert.equal(timers.size, 0);
});

const unprintableErrors = [
  ['a null-prototype value', () => Object.create(null)],
  ['a value with a throwing message getter', () => ({ get message() { throw new Error('cannot inspect error'); } })],
  ['a value with an unprintable message', () => ({ message: Object.create(null) })],
];

for (const [label, makeError] of unprintableErrors) {
  for (const kind of ['constructor', 'init']) {
    for (const operation of ['capabilities', 'compile']) {
      test(`${kind} throwing ${label} settles ${operation} and allows recovery`, async t => {
        const { compiler, workers, timers } = harness({ [`${kind}Failures`]: 1, [`${kind}Error`]: makeError() });
        t.after(() => compiler.dispose());
        const result = observe(operation === 'capabilities' ? compiler.capabilities() : compiler.compile({}));
        await tick();
        rejected(result, 'init-error', /compiler Worker failed/);
        assert.equal(compiler.stats.running, null);
        assert.equal(timers.size, 0);
        if (kind === 'init') assert.equal(workers[0].terminations, 1);
        const next = compiler.submit({});
        const nextResult = observe(next.result);
        workers.at(-1).ready();
        await tick();
        workers.at(-1).result(next.id);
        await tick();
        assert.equal(nextResult.status, 'resolved');
        assert.equal(nextResult.value.ok, true);
        assert.equal(timers.size, 0);
      });
    }
  }

  test(`request getter throwing ${label} retires the Worker and restarts the queued job`, async t => {
    const { compiler, workers, timers } = harness();
    t.after(() => compiler.dispose());
    const bad = compiler.submit({ get files() { throw makeError(); } });
    const badResult = observe(bad.result);
    const next = compiler.submit({});
    const nextResult = observe(next.result);
    workers[0].ready();
    await tick();
    rejected(badResult, 'worker-crashed', /compiler Worker failed/);
    assert.equal(workers[0].terminations, 1);
    assert.equal(workers.length, 2);
    assert.equal(nextResult.status, 'pending');
    assert.equal(timers.size, 1, 'only the replacement Worker initialization watchdog remains');
    workers[0].result(bad.id);
    workers[1].ready();
    await tick();
    workers[1].result(next.id);
    await tick();
    assert.equal(nextResult.status, 'resolved');
    assert.equal(nextResult.value.ok, true);
    assert.equal(badResult.settlements, 1);
    assert.equal(timers.size, 0);
  });
}

test('cancellation while formatting a transfer error preserves the replacement Worker and job', async t => {
  const { compiler, workers, timers } = harness();
  t.after(() => compiler.dispose());
  const bad = compiler.submit({ get files() {
    throw { get message() { bad.cancel(); return 'request getter failed'; } };
  } });
  const badResult = observe(bad.result);
  const next = compiler.submit({});
  const nextResult = observe(next.result);
  workers[0].ready();
  await tick();
  rejected(badResult, 'cancelled');
  assert.equal(workers[0].terminations, 1);
  assert.equal(workers.length, 2);
  assert.equal(workers[1].terminations, 0);
  assert.equal(nextResult.status, 'pending');
  workers[1].ready();
  await tick();
  workers[1].result(next.id);
  await tick();
  assert.equal(nextResult.status, 'resolved');
  assert.equal(nextResult.value.ok, true);
  assert.equal(timers.size, 0);
});

test('a failed startup cannot retire a newer capability Worker before its rejection is handled', async t => {
  const { compiler, workers, timers } = harness({ initFailures: 1 });
  t.after(() => compiler.dispose());
  const firstResult = observe(compiler.compile({}));
  // The rejected startup promise resumes pump in a later microtask. Starting a
  // fresh generation in the meantime must not let that old catch terminate it.
  const caps = observe(compiler.capabilities());
  const next = compiler.submit({});
  const nextResult = observe(next.result);
  await tick();
  rejected(firstResult, 'init-error');
  assert.equal(workers.length, 2);
  assert.equal(workers[0].terminations, 1);
  assert.equal(workers[1].terminations, 0);
  assert.equal(caps.status, 'pending');
  workers[1].ready();
  await tick();
  assert.equal(caps.status, 'resolved');
  workers[1].result(next.id);
  await tick();
  assert.equal(nextResult.status, 'resolved');
  assert.equal(timers.size, 0);
});

test('cancelling a failed startup cannot retire a newer capability Worker', async t => {
  const { compiler, workers, timers } = harness({ initFailures: 1 });
  t.after(() => compiler.dispose());
  const first = compiler.submit({});
  const firstResult = observe(first.result);
  const caps = observe(compiler.capabilities());
  const next = compiler.submit({});
  const nextResult = observe(next.result);
  assert.equal(first.cancel(), true);
  await tick();
  rejected(firstResult, 'cancelled');
  assert.equal(workers.length, 2);
  assert.equal(workers[0].terminations, 1);
  assert.equal(workers[1].terminations, 0);
  assert.equal(caps.status, 'pending');
  workers[1].ready();
  await tick();
  assert.equal(caps.status, 'resolved');
  workers[1].result(next.id);
  await tick();
  assert.equal(nextResult.status, 'resolved');
  assert.equal(timers.size, 0);
});

test('initialization errors retire the failed Worker even for capabilities alone', async t => {
  const { compiler, workers, timers } = harness();
  t.after(() => compiler.dispose());
  const caps = observe(compiler.capabilities());
  workers[0].message({ type: 'init-error', error: { name: 'PackageError', message: 'missing compiler', file: 'clang.wasm' } });
  await tick();
  rejected(caps, null, /missing compiler/);
  assert.equal(caps.error.file, 'clang.wasm');
  assert.equal(workers[0].terminations, 1);
  assert.equal(timers.size, 0);
  const next = observe(compiler.capabilities());
  assert.equal(workers.length, 2);
  workers[0].ready();
  workers[1].ready();
  await tick();
  assert.equal(next.status, 'resolved');
  assert.equal(next.value.targets[0], 'wasm32-unknown-unknown');
});

for (const failure of ['init-error', 'worker-crashed', 'init-timeout']) {
  test(`${failure} during startup settles the current work and restarts the queue`, async t => {
    const h = harness();
    const { compiler, workers, timers } = h;
    t.after(() => compiler.dispose());
    const caps = observe(compiler.capabilities());
    const first = compiler.submit({});
    const firstResult = observe(first.result);
    const second = compiler.submit({});
    const secondResult = observe(second.result);
    if (failure === 'init-error') {
      workers[0].message({ type: 'init-error', error: { name: 'PackageError', message: 'invalid package' } });
    } else if (failure === 'worker-crashed') workers[0].crash();
    else h.fireTimer();
    await tick();
    rejected(caps, failure === 'init-error' ? null : failure);
    rejected(firstResult, failure);
    assert.equal(workers[0].terminations, 1);
    assert.equal(secondResult.status, 'pending');
    assert.equal(workers.length, 2);
    workers[1].ready();
    await tick();
    workers[1].result(second.id);
    await tick();
    assert.equal(secondResult.status, 'resolved');
    assert.equal(timers.size, 0);
  });
}

test('queued cancellation preserves the active Worker and successful jobs share it', async t => {
  const { compiler, workers, timers } = harness();
  t.after(() => compiler.dispose());
  const caps = observe(compiler.capabilities());
  const first = compiler.submit({});
  const firstResult = observe(first.result);
  const cancelled = compiler.submit({});
  const cancelledResult = observe(cancelled.result);
  const last = compiler.submit({});
  const lastResult = observe(last.result);
  assert.equal(cancelled.cancel(), true);
  workers[0].ready();
  await tick();
  rejected(cancelledResult, 'cancelled');
  assert.equal(caps.status, 'resolved');
  assert.equal(workers[0].messages.at(-1).jobId, first.id);
  workers[0].result(first.id);
  await tick();
  assert.equal(firstResult.status, 'resolved');
  assert.equal(workers[0].messages.at(-1).jobId, last.id);
  workers[0].result(last.id);
  await tick();
  assert.equal(lastResult.status, 'resolved');
  assert.equal(workers.length, 1);
  assert.equal(workers[0].terminations, 0);
  assert.equal(timers.size, 0);
});

test('a compile timeout retires its generation and the next job completes', async t => {
  const h = harness();
  const { compiler, workers, timers } = h;
  t.after(() => compiler.dispose());
  const first = compiler.submit({});
  const firstResult = observe(first.result);
  const second = compiler.submit({});
  const secondResult = observe(second.result);
  workers[0].ready();
  await tick();
  h.fireTimer();
  await tick();
  rejected(firstResult, 'timeout');
  assert.equal(workers[0].terminations, 1);
  assert.equal(workers.length, 2);
  workers[0].result(first.id);
  workers[1].ready();
  await tick();
  workers[1].result(second.id);
  await tick();
  assert.equal(secondResult.status, 'resolved');
  assert.equal(firstResult.settlements, 1);
  assert.equal(timers.size, 0);
});
