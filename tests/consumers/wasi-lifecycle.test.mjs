import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { bundleAdapter, strip } from '../../scripts/bundle-adapter.mjs';

// Run both the source host and the generated consumer adapter without LLVM.
// Real structuredClone transfers catch invalid messages and accidental
// detachment of caller buffers; controlled events make cleanup races repeatable.
const sources = {
  source: ['packages/runner/wasi-console.mjs', 'packages/runner/wasi-worker.mjs']
    .map(path => strip(path)).join('\n'),
  bundled: bundleAdapter().replace(/^export \{[^\n]*\};$/m, ''),
};
const artifact = () => new Uint8Array([0, 97, 115, 109]);
const exit = { exitCode: 42, stdout: 'done\n', stderr: '', truncated: false };
const unprintableErrors = () => [
  Object.create(null),
  { get message() { throw new Error('message getter failed'); } },
  { toString() { throw new Error('string conversion failed'); } },
];

function harness(mode, { constructorFailures = 0, urlFailures = 0,
  constructorError = new Error('Worker construction refused') } = {}) {
  const workers = [], urls = [], revoked = [], timers = new Map();
  let nextTimer = 1;
  class Worker {
    constructor(url, options) {
      if (constructorFailures-- > 0) throw constructorError;
      this.url = url;
      this.options = options;
      this.messages = [];
      this.terminations = 0;
      workers.push(this);
    }
    postMessage(data, transfer) { this.messages.push(structuredClone(data, { transfer })); }
    terminate() { this.terminations++; }
    message(data) { this.onmessage({ data }); }
    output(text = 'done\n', fd = 1) { this.message({ type: 'output', fd, text }); }
    exit(value = exit) { this.message({ type: 'exit', result: value }); }
    crash() {
      let prevented = false;
      this.onerror({ message: 'Worker crashed', preventDefault() { prevented = true; } });
      assert.equal(prevented, true, 'Worker errors must not also escape to the page');
    }
  }
  const context = createContext({ Blob, Worker, TextEncoder, Uint8Array,
    URL: {
      createObjectURL(blob) {
        if (urlFailures-- > 0) throw new Error('Blob URL refused');
        const url = `blob:run-${urls.length + 1}`;
        urls.push({ url, blob });
        return url;
      },
      revokeObjectURL(url) { revoked.push(url); },
    },
    setTimeout(fn, delay) { const id = nextTimer++; timers.set(id, { fn, delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  const api = runInContext(sources[mode] + '\n({ runWasiInWorker });', context);
  return { ...api, workers, urls, revoked, timers,
    run(bytes = artifact(), options = {}) {
      return api.runWasiInWorker(bytes, { ...(mode === 'source' ? { workerSource: 'source-worker' } : {}), ...options });
    },
    fireTimer() {
      assert.equal(timers.size, 1, 'one run watchdog must be active');
      const [[id, { fn }]] = timers;
      timers.delete(id);
      fn();
    },
    released() {
      assert.equal(timers.size, 0, 'no watchdog remains');
      assert.deepEqual(revoked, urls.map(({ url }) => url), 'each owned URL is released exactly once');
      for (const worker of workers) assert.equal(worker.terminations, 1, 'each created Worker is terminated exactly once');
    },
  };
}

for (const mode of Object.keys(sources)) {
  test(`${mode}: invalid artifacts and stdin still throw before allocating a Worker`, () => {
    const h = harness(mode);
    for (const bytes of [undefined, null, new Uint8Array()]) {
      assert.throws(() => h.runWasiInWorker(bytes, { workerSource: 'source-worker' }), /no artifact/);
    }
    assert.throws(() => h.run(artifact(), { stdin: 42 }), { name: 'TypeError' });
    assert.throws(() => h.run(artifact(), { stdin: new Uint8Array((1 << 20) + 1) }), { name: 'RangeError' });
    assert.throws(() => h.run(artifact(), { stdin: 'é'.repeat((1 << 19) + 1) }), { name: 'RangeError' });
    assert.equal(h.workers.length, 0);
    assert.equal(h.urls.length, 0);
    h.released();
  });

  for (const failure of ['url', 'constructor']) {
    test(`${mode}: ${failure} refusal rejects the returned handle and permits a fresh run`, async () => {
      const h = harness(mode, { [`${failure}Failures`]: 1 });
      const failed = h.run();
      await assert.rejects(failed.result, { code: 'failed', message: /refused/ });
      failed.stop();
      h.released();
      const fresh = h.run();
      h.workers.at(-1).exit();
      assert.deepEqual(await fresh.result, exit);
      h.released();
    });
  }

  test(`${mode}: an uncloneable request rejects promptly without a hidden timeout`, async () => {
    const h = harness(mode);
    const bytes = artifact(), stdin = new Uint8Array([54, 32, 55, 10]);
    const run = h.run(bytes, { args: ['program', () => {}], stdin });
    await assert.rejects(run.result, { code: 'failed', message: /clone/i });
    assert.deepEqual(bytes, artifact(), 'the caller artifact is still reusable');
    assert.deepEqual([...stdin], [54, 32, 55, 10], 'the caller input was not transferred');
    run.stop();
    h.released();
  });

  test(`${mode}: successful runs stream output and preserve caller subviews and options`, async () => {
    const h = harness(mode), streamed = [];
    const backing = new Uint8Array([99, 0, 97, 115, 109, 88]);
    const bytes = new DataView(backing.buffer, 1, 4);
    const stdinBacking = new Uint8Array([9, 54, 32, 55, 10, 9]);
    const stdin = stdinBacking.subarray(1, 5);
    const options = { stdin, args: ['program', 'one'], env: { MODE: 'two' }, stdoutEncoding: 'latin1',
      maxOutputBytes: 123, timeoutMs: 200, onOutput: (fd, text) => streamed.push([fd, text]) };
    const run = h.run(bytes, options);
    const worker = h.workers[0], message = worker.messages[0];
    assert.equal(worker.options.type, 'module');
    assert.equal(h.timers.values().next().value.delay, 200);
    assert.deepEqual([...message.bytes], [...artifact()]);
    assert.deepEqual([...message.stdin], [54, 32, 55, 10]);
    assert.deepEqual(message.args, ['program', 'one']);
    assert.deepEqual(message.env, { MODE: 'two' });
    assert.equal(message.stdoutEncoding, 'latin1');
    assert.equal(message.maxOutputBytes, 123);
    assert.equal(backing.byteLength, 6);
    assert.equal(stdinBacking.byteLength, 6);
    stdin.fill(0);
    assert.deepEqual([...message.stdin], [54, 32, 55, 10], 'input was snapshotted');
    worker.output();
    worker.output('warning\n', 2);
    worker.exit({ ...exit, stderr: 'warning\n' });
    assert.deepEqual(await run.result, { ...exit, stderr: 'warning\n' });
    worker.output('late\n');
    worker.exit({ ...exit, exitCode: 99 });
    worker.crash();
    run.stop();
    assert.deepEqual(streamed, [[1, 'done\n'], [2, 'warning\n']]);
    h.released();
    const again = h.run(bytes);
    h.workers[1].exit();
    assert.deepEqual(await again.result, exit);
    h.released();
  });

  for (const reason of ['stopped', 'timeout']) {
    test(`${mode}: ${reason} settles once and ignores queued output, results and errors`, async () => {
      const h = harness(mode), streamed = [];
      const run = h.run(artifact(), { onOutput: (fd, text) => streamed.push([fd, text]) });
      const error = assert.rejects(run.result, { code: reason });
      const worker = h.workers[0];
      worker.output('started\n');
      if (reason === 'stopped') run.stop(); else h.fireTimer();
      await error;
      worker.output('late\n');
      worker.exit();
      worker.crash();
      worker.onmessageerror({});
      run.stop();
      assert.deepEqual(streamed, [[1, 'started\n']]);
      h.released();
    });
  }

  for (const failure of ['error', 'crash', 'messageerror']) {
    test(`${mode}: Worker ${failure} rejects failed and releases its resources`, async () => {
      const h = harness(mode), run = h.run();
      const result = assert.rejects(run.result, { code: 'failed' });
      const worker = h.workers[0];
      if (failure === 'error') worker.message({ type: 'error', message: 'program refused' });
      else if (failure === 'crash') worker.crash();
      else worker.onmessageerror({});
      await result;
      worker.exit();
      run.stop();
      h.released();
    });
  }

  test(`${mode}: output callback exceptions reject failed without escaping the message handler`, async () => {
    const h = harness(mode);
    const run = h.run(artifact(), { onOutput() { throw new Error('output destination failed'); } });
    const result = assert.rejects(run.result, { code: 'failed', message: 'output destination failed' });
    assert.doesNotThrow(() => h.workers[0].output());
    await result;
    h.workers[0].output('late\n');
    h.workers[0].exit();
    h.released();
  });

  test(`${mode}: unprintable callback errors still reject promptly and release the Worker`, async () => {
    for (const error of unprintableErrors()) {
      const h = harness(mode);
      const run = h.run(artifact(), { onOutput() { throw error; } });
      const result = assert.rejects(run.result, { code: 'failed', message: 'the run Worker failed' });
      assert.doesNotThrow(() => h.workers[0].output());
      await result;
      h.released();
    }
  });

  test(`${mode}: unprintable startup errors still return a rejected handle and release the URL`, async () => {
    for (const constructorError of unprintableErrors()) {
      const h = harness(mode, { constructorFailures: 1, constructorError });
      const run = h.run();
      await assert.rejects(run.result, { code: 'failed', message: 'the run Worker failed' });
      h.released();
    }
  });

  test(`${mode}: a callback may stop its own run and later exceptions cannot change that outcome`, async () => {
    const h = harness(mode);
    const run = h.run(artifact(), { onOutput() { run.stop(); throw new Error('after stop'); } });
    const result = assert.rejects(run.result, { code: 'stopped' });
    assert.doesNotThrow(() => h.workers[0].output());
    await result;
    h.released();
  });
}

test('source: a missing Worker source is still a synchronous validation error', () => {
  const h = harness('source');
  assert.throws(() => h.runWasiInWorker(artifact()), /single-file adapter/);
  assert.equal(h.urls.length, 0);
  h.released();
});
