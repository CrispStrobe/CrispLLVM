// One handle owns one Worker, scoped to one digest-pinned IndexedDB M68k install.
import { normalizeM68kOptions, projectUnits } from './compiler.mjs';

export function createCompiler({ cacheName, manifestSha256, storage = 'indexeddb' }, { limits = {} } = {}) {
  if (storage !== 'indexeddb' || typeof cacheName !== 'string' || !cacheName || !/^[a-f0-9]{64}$/.test(manifestSha256)) {
    throw new Error('expected a pinned M68k installation');
  }
  const timeoutMs = limits.timeLimitMs ?? 60000;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647) throw new Error('invalid timeout');
  const embedded = typeof EMBEDDED_WORKER_SOURCE === 'string';
  let worker, url, timer, active, stopped, next = 0;

  function dispose(error = new Error('M68k compiler stopped')) {
    stopped = error;
    clearTimeout(timer);
    worker?.terminate();
    if (embedded && url) URL.revokeObjectURL(url);
    url = null;
    active?.reject(error);
    active = null;
  }

  function start() {
    url = embedded
      ? URL.createObjectURL(new Blob([EMBEDDED_WORKER_SOURCE], { type: 'text/javascript' }))
      : new URL('./browser-worker.mjs', import.meta.url);
    worker = new Worker(url, { type: 'module' });
    worker.onerror = (e) => dispose(new Error(e.message || 'M68k Worker failed'));
    worker.onmessageerror = () => dispose(new Error('unreadable M68k Worker message'));
    worker.onmessage = ({ data }) => {
      if (!active || active.id !== data.id) return;
      const { resolve, reject } = active;
      active = null;
      clearTimeout(timer);
      if (
        data.type === 'm68k' &&
        data.image instanceof Uint8Array &&
        data.elf instanceof Uint8Array &&
        data.debugMap?.schema === 'crispllvm-m68k-debug-map/1'
      ) {
        resolve({
          image: data.image,
          elf: data.elf,
          entry: data.entry,
          layout: data.layout,
          debugMap: data.debugMap,
          isaCheck: data.isaCheck,
          stats: data.stats,
        });
      } else {
        reject(new Error(data.message || 'invalid M68k response'));
      }
    };
  }

  return {
    async compile(sources, rawOptions = {}) {
      if (stopped) throw stopped;
      if (active) throw new Error('M68k compiler busy');
      projectUnits(sources);
      const options = normalizeM68kOptions(rawOptions);
      return new Promise((resolve, reject) => {
        const id = ++next;
        active = { id, resolve, reject };
        timer = setTimeout(() => dispose(new Error('M68k compiler timeout')), timeoutMs);
        try {
          if (!worker) start();
          worker.postMessage({ id, sources, options, cacheName, manifestSha256 });
        } catch (e) {
          dispose(e);
        }
      });
    },
    dispose: () => dispose(),
  };
}
