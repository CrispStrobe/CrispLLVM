// One handle owns one Worker, scoped to one digest-pinned IndexedDB install.
import { projectUnits } from './compiler.mjs';

export function createCompiler({ cacheName, manifestSha256, storage = 'indexeddb' }, { limits = {} } = {}) {
  if (storage !== 'indexeddb' || typeof cacheName !== 'string' || !cacheName || !/^[a-f0-9]{64}$/.test(manifestSha256)) {
    throw new Error('expected a pinned MOS installation');
  }
  const timeoutMs = limits.timeLimitMs ?? 60000;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647) throw new Error('invalid timeout');
  const embedded = typeof EMBEDDED_WORKER_SOURCE === 'string';
  let worker, url, timer, active, stopped, next = 0;
  function dispose(error = new Error('MOS compiler stopped')) {
    stopped = error;
    clearTimeout(timer);
    worker?.terminate();
    if (embedded && url) URL.revokeObjectURL(url);
    url = null;
    active?.reject(error);
    active = null;
  }
  function start() {
    url = embedded ? URL.createObjectURL(new Blob([EMBEDDED_WORKER_SOURCE], { type: 'text/javascript' })) :
      new URL('./browser-worker.mjs', import.meta.url);
    worker = new Worker(url, { type: 'module' });
    worker.onerror = e => dispose(new Error(e.message || 'MOS Worker failed'));
    worker.onmessageerror = () => dispose(new Error('unreadable MOS Worker message'));
    worker.onmessage = ({ data }) => {
      if (!active || active.id !== data.id) return;
      const { resolve, reject } = active;
      active = null;
      clearTimeout(timer);
      if (data.type === 'rom' && data.rom instanceof Uint8Array && data.rom.length === 32768) {
        resolve({ rom: data.rom, stats: data.stats });
      } else reject(new Error(data.message || 'invalid MOS response'));
    };
  }
  return {
    async compile(sources, { opt = '-Os', lto = false } = {}) {
      if (stopped) throw stopped;
      if (active) throw new Error('MOS compiler busy');
      projectUnits(sources);
      return new Promise((resolve, reject) => {
        const id = ++next;
        active = { id, resolve, reject };
        timer = setTimeout(() => dispose(new Error('MOS compiler timeout')), timeoutMs);
        try {
          if (!worker) start();
          worker.postMessage({ id, sources, opt, lto, cacheName, manifestSha256 });
        } catch (e) { dispose(e); }
      });
    },
    dispose: () => dispose(),
  };
}
