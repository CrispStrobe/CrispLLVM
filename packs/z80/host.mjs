// One handle owns one module Worker and one digest-pinned installation.
import { modes, projectUnits } from './compiler.mjs';

export function createCompiler({ cacheName, manifestSha256, storage = 'indexeddb' }, { limits = {} } = {}) {
  if (storage !== 'indexeddb' || typeof cacheName !== 'string' || !cacheName ||
      typeof manifestSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(manifestSha256)) {
    throw new Error('expected a pinned Z80 installation');
  }
  const timeoutMs = limits.timeLimitMs ?? 60000;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647) throw new Error('invalid timeout');
  const embedded = typeof EMBEDDED_WORKER_SOURCE === 'string';
  let worker, url, active, stopped, next = 0;

  function dispose(error = new Error('Z80 compiler stopped')) {
    if (stopped) return;
    stopped = error;
    worker?.terminate();
    if (embedded && url) URL.revokeObjectURL(url);
    if (active) {
      clearTimeout(active.timer);
      active.reject(error);
      active = null;
    }
  }

  function start() {
    url = embedded ? URL.createObjectURL(new Blob([EMBEDDED_WORKER_SOURCE], { type: 'text/javascript' })) :
      new URL('./browser-worker.mjs', import.meta.url);
    worker = new Worker(url, { type: 'module' });
    worker.onerror = e => dispose(new Error(e.message || 'Z80 Worker failed'));
    worker.onmessageerror = () => dispose(new Error('unreadable Z80 Worker message'));
    worker.onmessage = ({ data }) => {
      if (!active || active.id !== data?.id) return;
      const { resolve, reject, profile, timer } = active;
      active = null;
      clearTimeout(timer);
      const { type, bytes, symbols, stats } = data;
      const bench = profile === 'bench';
      if (type === 'error') reject(new Error(data.message));
      else if (type === 'image' && profile === data.profile && symbols?._start === (bench ? 0 : 0x100) &&
          bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= (bench ? 0x8000 : 0xde00) &&
          Array.isArray(stats)) resolve({ bytes, symbols, stats, profile });
      else reject(new Error('invalid Z80 response'));
    };
  }

  return {
    async compile(sources, { profile, opt = '-Os' } = {}) {
      if (stopped) throw stopped;
      if (active) throw new Error('Z80 compiler busy');
      projectUnits(sources, profile);
      if (!modes.includes(opt)) throw new Error('unsupported Z80 optimization mode');
      return new Promise((resolve, reject) => {
        const id = ++next;
        const timer = setTimeout(() => dispose(new Error('Z80 compiler timeout')), timeoutMs);
        active = { id, resolve, reject, profile, timer };
        try {
          if (!worker) start();
          worker.postMessage({ id, sources, profile, opt, cacheName, manifestSha256 });
        } catch (error) { dispose(error); }
      });
    },
    dispose: () => dispose(),
  };
}
