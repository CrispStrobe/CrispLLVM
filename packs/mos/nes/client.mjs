// Modular client for the optional NES NROM pack.
import { cacheNameFor, installPackage, inspectPackage, removePackage } from '../../../packages/core/llvm-install.mjs';
import { manifestSha256 } from './profile.mjs';
import { createCompiler } from './host.mjs';

const cacheName = cacheNameFor(manifestSha256);
export const installNes = (url, { signal, onProgress } = {}) =>
  installPackage(url, { signal, onProgress, manifestSha256, storage: 'indexeddb' });
export const inspectNes = () => inspectPackage(cacheName, { storage: 'indexeddb' });
export const removeNes = () => removePackage(cacheName, { storage: 'indexeddb' });
export async function createNesCompiler({ timeoutMs = 60000 } = {}) {
  return createCompiler({ cacheName, manifestSha256 }, { limits: { timeLimitMs: timeoutMs } });
}
