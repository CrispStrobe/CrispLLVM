// One pinned IndexedDB installation, one lazily started module Worker.
import { modes, projectUnits } from './compiler.mjs';

export function createCompiler(installation, { limits = {} } = {}) {
  const { cacheName, manifestSha256, storage } = installation ?? {};
  if (storage !== 'indexeddb' || typeof cacheName !== 'string' || !cacheName.trim() ||
      typeof manifestSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(manifestSha256)) {
    throw new Error('expected a pinned ESP32 IndexedDB installation');
  }
  const timeout = limits.timeLimitMs ?? 60000;
  if (!Number.isInteger(timeout) || timeout <= 0 || timeout > 2147483647) throw new Error('invalid timeout');
  if (typeof EMBEDDED_WORKER_SOURCE !== 'string' || !EMBEDDED_WORKER_SOURCE.trim()) {
    throw new Error('missing embedded ESP32 Worker');
  }
  let worker, url, active, stopped, next = 0;

  function stop(error) {
    if (stopped) return;
    stopped = error;
    worker?.terminate();
    if (url) URL.revokeObjectURL(url);
    if (active) {
      clearTimeout(active.timer);
      active.reject(error);
      active = null;
    }
  }

  function start() {
    url = URL.createObjectURL(new Blob([EMBEDDED_WORKER_SOURCE], { type: 'text/javascript' }));
    worker = new Worker(url, { type: 'module' });
    worker.onerror = e => stop(new Error(e.message || 'ESP32 Worker failed'));
    worker.onmessageerror = () => stop(new Error('unreadable ESP32 Worker message'));
    worker.onmessage = ({ data }) => {
      if (!active || active.id !== data?.id) return;
      const { resolve, reject, timer } = active;
      active = null;
      clearTimeout(timer);
      const { type, message, elf, stats } = data;
      if (type === 'error' && typeof message === 'string') reject(new Error(message));
      else if (type === 'image' && elf instanceof Uint8Array && elf.length >= 52 && Array.isArray(stats)) {
        resolve({ elf, stats });
      } else reject(new Error('invalid ESP32 response'));
    };
  }

  return {
    async compile(sources, { opt = '-Os' } = {}) {
      if (stopped) throw stopped;
      if (active) throw new Error('ESP32 compiler busy');
      if (!modes.includes(opt)) throw new Error('unsupported ESP32 optimization mode');
      projectUnits(sources);
      return new Promise((resolve, reject) => {
        const id = ++next;
        const timer = setTimeout(() => stop(new Error('ESP32 compiler timeout')), timeout);
        active = { id, resolve, reject, timer };
        try {
          if (!worker) start();
          worker.postMessage({ id, sources, opt, cacheName, manifestSha256 });
        } catch (error) { stop(error); }
      });
    },
    dispose: () => stop(new Error('ESP32 compiler stopped')),
  };
}
