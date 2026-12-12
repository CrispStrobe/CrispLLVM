// A client copied into the app gets its manifest pin from the staged profile.
// The single-file adapter instead accepts the pin from the app's inventory.
import { cacheNameFor, installPackage, inspectPackage, removePackage } from '../../packages/core/llvm-install.mjs';
import { manifestSha256 } from './profile.mjs';
import { createCompiler } from './host.mjs';

const cacheName = cacheNameFor(manifestSha256);
export const installEater = (url, { signal, onProgress } = {}) =>
  installPackage(url, { signal, onProgress, manifestSha256, storage: 'indexeddb' });
export const inspectEater = () => inspectPackage(cacheName, { storage: 'indexeddb' });
export const removeEater = () => removePackage(cacheName, { storage: 'indexeddb' });
export async function createEaterCompiler({ timeoutMs = 60000 } = {}) {
  return createCompiler({ cacheName, manifestSha256 }, { limits: { timeLimitMs: timeoutMs } });
}
