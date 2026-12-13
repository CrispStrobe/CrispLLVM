// Main-thread handle for the compiler Worker (LLVM-02).
//
//   const compiler = createCompiler(packageUrl, { limits });
//   const compiler = createCompiler({ adapterUrl, packageUrl }, options);
//   const compiler = createCompiler({ adapterUrl, cacheName, manifestSha256 }, options);   // installed, offline
//   const compiler = createCompiler({ workerUrl, cacheName }, options);    // explicit Worker script URL
//   const caps = await compiler.capabilities();
//   const job = compiler.submit(request);   // { id, result: Promise, cancel() }
//   const result = await job.result;        // or: await compiler.compile(request)
//   compiler.dispose();
//
// Jobs run one at a time. Cancelling a queued job removes it; cancelling the
// running job (or exceeding limits.timeLimitMs) terminates the Worker, and the
// next job starts in a fresh one. Every Worker belongs to a generation: messages
// from a terminated or replaced Worker are ignored, so a late result can never be
// attributed to a later job.
import { DEFAULT_LIMITS } from './llvm-core.mjs';

export class CompileStopped extends Error {
  constructor(code, message) { super(message); this.name = 'CompileStopped'; this.code = code; }
}

// adapterUrl: where llvm-worker.mjs and its imports live (shipped with the app).
// packageUrl / cacheName: where the compiler payload comes from.
function resolveSource(where) {
  if (typeof where === 'string' || where instanceof URL) {
    const base = new URL('.', where).href;
    return { workerUrl: new URL('llvm-worker.mjs', base).href, source: { url: base } };
  }
  const workerUrl = where.workerUrl ? String(where.workerUrl) : defaultWorkerUrl(where.adapterUrl);
  if (where.cacheName) {
    return { workerUrl, source: { cacheName: where.cacheName, manifestSha256: where.manifestSha256, storage: where.storage } };
  }
  return { workerUrl, source: { url: new URL('.', where.packageUrl).href, manifestSha256: where.manifestSha256 } };
}

// The single-file adapter (crispllvm-adapter.js) replaces this with a Blob URL
// of its embedded Worker source; the module tree uses the sibling file.
let embeddedWorkerUrl = null;
function defaultWorkerUrl(adapterUrl) {
  // eslint-disable-next-line no-undef
  if (typeof EMBEDDED_WORKER_SOURCE === 'string') {
    embeddedWorkerUrl ||= URL.createObjectURL(new Blob([EMBEDDED_WORKER_SOURCE], { type: 'text/javascript' })); // eslint-disable-line no-undef
    return embeddedWorkerUrl;
  }
  if (!adapterUrl) throw new Error('createCompiler needs adapterUrl or workerUrl');
  return new URL('llvm-worker.mjs', new URL('.', adapterUrl)).href;
}

export function createCompiler(where, options = {}) {
  const { workerUrl, source } = resolveSource(where);
  const limits = { ...DEFAULT_LIMITS, ...(options.limits || {}) };
  const queue = [];
  let slot = null; // { worker, generation, ready, rejectReady, initTimer }
  let generation = 0;
  let running = null; // { id, resolve, reject, timer, generation }
  let nextJob = 1;
  let disposed = false;
  const stats = { workersStarted: 0, workersTerminated: 0, ignoredMessages: 0 };
  const failureMessage = (error) => {
    // postMessage can propagate arbitrary values thrown by request getters.
    // Formatting one must not interrupt Worker retirement or promise settlement.
    try { return String(error?.message ?? error); }
    catch { return 'the compiler Worker failed'; }
  };

  function startWorker() {
    const gen = ++generation;
    let settleReady;
    let initStage = 'start-worker';
    const ready = new Promise((resolve, reject) => { settleReady = { resolve, reject }; });
    ready.catch(() => {}); // observed through capabilities()/jobs
    const s = { worker: null, generation: gen, ready, rejectReady: settleReady.reject, initTimer: null };
    slot = s;
    let worker;
    try {
      worker = new Worker(workerUrl, { type: 'module' });
      s.worker = worker;
      stats.workersStarted++;
    } catch (e) {
      replaceWorker(new CompileStopped('init-error', `compiler Worker could not start: ${failureMessage(e)}`), s);
      return s;
    }
    // A Worker that never finishes loading is stopped and named, not awaited forever.
    s.initTimer = setTimeout(() => {
      if (!slot || slot.generation !== gen) return;
      const e = new CompileStopped('init-timeout', `compiler did not load within ${limits.initTimeLimitMs} ms (stalled at ${initStage})`);
      replaceWorker(e, s);
      failRunning('init-timeout', e.message);
    }, limits.initTimeLimitMs);
    ready.then(() => clearTimeout(s.initTimer), () => clearTimeout(s.initTimer));
    worker.onmessage = ({ data }) => {
      if (!slot || slot.generation !== gen) { stats.ignoredMessages++; return; }
      if (data.type === 'stage') { initStage = data.stage; stats.lastInitStage = data.stage; } else if (data.type === 'ready') settleReady.resolve(data.capabilities);
      else if (data.type === 'init-error') {
        const e = Object.assign(new Error(data.error.message), data.error);
        replaceWorker(e, s);
        failRunning('init-error', e.message);
      } else if (data.type === 'job-stage') {
        if (running && running.id === data.jobId && running.generation === gen) running.stage = data.stage;
      } else if (data.type === 'result') {
        if (!running || running.id !== data.jobId || running.generation !== gen) { stats.ignoredMessages++; return; }
        const r = running;
        running = null;
        clearTimeout(r.timer);
        r.resolve({ ...data.result, jobId: data.jobId });
        pump();
      }
    };
    worker.onerror = (e) => {
      if (!slot || slot.generation !== gen) return;
      e.preventDefault?.();
      const error = new CompileStopped('worker-crashed', `compiler worker failed: ${e.message}`);
      replaceWorker(error, s);
      failRunning(error.code, error.message);
    };
    try {
      worker.postMessage({ type: 'init', source, limits });
    } catch (e) {
      replaceWorker(new CompileStopped('init-error', `compiler Worker initialization could not be sent: ${failureMessage(e)}`), s);
    }
    return s;
  }

  function replaceWorker(error, expected = slot) {
    if (!expected || slot !== expected) return;
    slot = null; // the next job starts a new generation
    clearTimeout(expected.initTimer);
    // capabilities() and jobs may both be waiting for this generation. Every
    // retirement settles its ready promise, including Stop/dispose before init.
    expected.rejectReady(error);
    if (expected.worker) {
      expected.worker.terminate();
      stats.workersTerminated++;
    }
  }

  function failRunning(code, message) {
    if (!running) return;
    const r = running;
    running = null;
    clearTimeout(r.timer);
    r.reject(new CompileStopped(code, message));
    pump();
  }

  async function pump() {
    if (running || disposed || queue.length === 0) return;
    const job = queue.shift();
    const s = slot || startWorker();
    running = { ...job, generation: s.generation, timer: null };
    const mine = running;
    try {
      await s.ready;
    } catch (e) {
      if (running === mine) {
        replaceWorker(e, s);
        failRunning(e instanceof CompileStopped ? e.code : 'init-error', e.message);
      }
      return;
    }
    if (running !== mine) return; // cancelled while the Worker was starting
    mine.timer = setTimeout(() => {
      if (running !== mine) return;
      const e = new CompileStopped('timeout', `compile exceeded ${limits.timeLimitMs} ms${mine.stage ? ` (last stage: ${mine.stage})` : ''}`);
      replaceWorker(e, s);
      failRunning(e.code, e.message);
    }, limits.timeLimitMs);
    try {
      s.worker.postMessage({ type: 'compile', jobId: mine.id, request: mine.request });
    } catch (e) {
      if (running !== mine) return;
      const error = new CompileStopped('worker-crashed', `compiler request could not be sent: ${failureMessage(e)}`);
      // Reading a caller-thrown value can itself cancel or replace this job.
      if (running !== mine) return;
      replaceWorker(error, s);
      failRunning(error.code, error.message);
    }
  }

  function submit(request) {
    if (disposed) {
      return { id: null, result: Promise.reject(new CompileStopped('disposed', 'compiler disposed')), cancel() {} };
    }
    const id = `job-${nextJob++}`;
    let resolve;
    let reject;
    const result = new Promise((res, rej) => { resolve = res; reject = rej; });
    queue.push({ id, request, resolve, reject });
    pump();
    return { id, result, cancel: () => cancel(id) };
  }

  function cancel(id) {
    const i = queue.findIndex((j) => j.id === id);
    if (i >= 0) {
      const [job] = queue.splice(i, 1);
      job.reject(new CompileStopped('cancelled', `${id} cancelled before it started`));
      return true;
    }
    if (running && running.id === id) {
      const e = new CompileStopped('cancelled', `${id} cancelled`);
      if (slot?.generation === running.generation) replaceWorker(e);
      failRunning(e.code, e.message);
      return true;
    }
    return false;
  }

  async function capabilities() {
    if (disposed) throw new CompileStopped('disposed', 'compiler disposed');
    return (slot || startWorker()).ready;
  }

  // Release everything: queued and running jobs are rejected, the Worker (with its
  // compiled modules, heaps and virtual filesystems) is terminated.
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const job of queue.splice(0)) job.reject(new CompileStopped('disposed', 'compiler disposed'));
    const e = new CompileStopped('disposed', 'compiler disposed');
    replaceWorker(e);
    failRunning(e.code, e.message);
  }

  return {
    submit,
    compile: (request) => submit(request).result,
    cancel,
    capabilities,
    dispose,
    get stats() { return { ...stats, generation, queued: queue.length, running: running ? running.id : null }; },
  };
}
