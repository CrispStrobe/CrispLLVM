// The staged modular client carries the manifest digest. Apps loading the
// single-file adapter supply the same pin from their own package inventory.
import { cacheNameFor, installPackage, inspectPackage, removePackage } from '../../packages/core/llvm-install.mjs';
import { manifestSha256 } from './profile.mjs';
import { createCompiler } from './host.mjs';

const cacheName = cacheNameFor(manifestSha256);
export const installZ80 = (url, { signal, onProgress } = {}) =>
  installPackage(url, { signal, onProgress, manifestSha256, storage: 'indexeddb' });
export const inspectZ80 = () => inspectPackage(cacheName, { storage: 'indexeddb' });
export const removeZ80 = () => removePackage(cacheName, { storage: 'indexeddb' });
export function createZ80Compiler({ timeoutMs = 60000 } = {}) {
  return createCompiler({ cacheName, manifestSha256 }, { limits: { timeLimitMs: timeoutMs } });
}
