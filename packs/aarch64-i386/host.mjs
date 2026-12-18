// Host client for the AArch64 + i386 browser pack Worker.
import { installPackage, inspectPackage, removePackage } from '../../packages/core/llvm-install.mjs';

export { installPackage, inspectPackage, removePackage };

export function createCompiler({ cacheName, manifestSha256, storage, workerUrl = null } = {}) {
  let worker = null;
  let nextId = 1;
  const pending = new Map();

  const ensureWorker = () => {
    if (worker) return worker;
    const url = workerUrl || (typeof EMBEDDED_WORKER_SOURCE === 'string'
      ? URL.createObjectURL(new Blob([EMBEDDED_WORKER_SOURCE], { type: 'text/javascript' }))
      : new URL('./browser-worker.mjs', import.meta.url));
    worker = new Worker(url, { type: 'module' });
    worker.onmessage = (event) => {
      const { id, ...rest } = event.data;
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      entry.resolve(rest);
    };
    worker.onerror = (err) => {
      for (const [, entry] of pending) entry.reject(new Error(err.message || 'worker error'));
      pending.clear();
    };
    return worker;
  };

  const call = (op, payload) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ensureWorker().postMessage({ id, op, payload: { cacheName, manifestSha256, storage, ...payload } });
  });

  return {
    init: () => call('init', {}),
    compile: (req) => call('compile', req),
    dispose: () => {
      if (worker) { worker.terminate(); worker = null; }
      for (const [, entry] of pending) entry.reject(new Error('compiler disposed'));
      pending.clear();
    },
  };
}
