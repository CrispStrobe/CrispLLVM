// Copy the entire staged client tree into the app. Only the initial install
// fetches the separate compiler pack. Each handle owns one dedicated Worker.
import { cacheNameFor, installPackage, removePackage } from '../../packages/core/llvm-install.mjs';
import { manifestSha256 } from './profile.mjs';
export const installEater = (url, { signal, onProgress } = {}) =>
  installPackage(url, { signal, onProgress, manifestSha256, storage: 'indexeddb' });
export const removeEater = () => removePackage(cacheNameFor(manifestSha256), { storage: 'indexeddb' });

export async function createEaterCompiler({ timeoutMs = 60000 } = {}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647) throw new Error('invalid timeout');
  const worker = new Worker(new URL('./browser-worker.mjs', import.meta.url), { type: 'module' });
  let timer, active, disposed = false, next = 0;
  function dispose(error = new Error('MOS compiler stopped')) {
    disposed = true;
    clearTimeout(timer);
    worker.terminate();
    active?.reject(error);
    active = null;
  }
  function wait(id) {
    return new Promise((resolve, reject) => {
      active = { id, resolve, reject };
      timer = setTimeout(() => dispose(new Error('MOS compiler timeout')), timeoutMs);
    });
  }
  worker.onerror = (e) => dispose(new Error(e.message || 'MOS Worker failed'));
  worker.onmessageerror = () => dispose(new Error('unreadable MOS Worker message'));
  worker.onmessage = ({ data }) => {
    if (!active || active.id !== data.id) return;
    const { resolve, reject } = active;
    active = null;
    clearTimeout(timer);
    if (data.type === 'ready' && data.id === undefined) resolve();
    else if (data.type === 'rom' && data.rom?.byteLength === 32768) resolve({ rom: data.rom, stats: data.stats });
    else reject(new Error(data.message || 'invalid MOS response'));
  };
  await wait(undefined);
  return {
    async compile(sources, { opt = '-Os', lto = false } = {}) {
      if (disposed) throw new Error('MOS compiler stopped');
      if (active) throw new Error('MOS compiler busy');
      const id = ++next;
      const pending = wait(id);
      try { worker.postMessage({ id, sources, opt, lto }); }
      catch (e) { dispose(e); }
      return pending;
    },
    dispose: () => dispose(),
  };
}
