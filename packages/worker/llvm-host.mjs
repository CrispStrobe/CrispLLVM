// Main-thread handle for the compiler Worker. Results are bound to the job ID
// that requested them; a result for any other job is ignored.
export function createCompiler(base) {
  const worker = new Worker(new URL('llvm-worker.mjs', base), { type: 'module' });
  const pending = new Map();
  let nextJob = 1;
  const ready = new Promise((resolve, reject) => {
    worker.addEventListener('message', function onInit({ data }) {
      if (data.type === 'ready') { worker.removeEventListener('message', onInit); resolve(data); }
      if (data.type === 'init-error') { worker.removeEventListener('message', onInit); reject(Object.assign(new Error(data.error.message), data.error)); }
    });
    worker.addEventListener('error', (e) => reject(new Error(`worker error: ${e.message}`)));
  });
  worker.addEventListener('message', ({ data }) => {
    if (data.type !== 'result') return;
    const p = pending.get(data.jobId);
    if (!p) return;
    pending.delete(data.jobId);
    p.resolve(data.result);
  });
  worker.postMessage({ type: 'init', base: new URL('.', base).href });
  return {
    ready,
    compile(request) {
      const jobId = `job-${nextJob++}`;
      return new Promise((resolve, reject) => {
        pending.set(jobId, { resolve, reject });
        worker.postMessage({ type: 'compile', jobId, request });
      });
    },
    terminate() {
      worker.terminate();
      for (const p of pending.values()) p.reject(new Error('compiler terminated'));
      pending.clear();
    },
  };
}
