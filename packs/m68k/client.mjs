// Modular client for the optional M68k base-68000 freestanding pack.
import { cacheNameFor, installPackage, inspectPackage, removePackage } from '../../packages/core/llvm-install.mjs';
import { manifestSha256 } from './profile.mjs';
import { createCompiler } from './host.mjs';

const cacheName = cacheNameFor(manifestSha256);
export const installM68k = (url, { signal, onProgress } = {}) =>
  installPackage(url, { signal, onProgress, manifestSha256, storage: 'indexeddb' });
export const inspectM68k = () => inspectPackage(cacheName, { storage: 'indexeddb' });
export const removeM68k = () => removePackage(cacheName, { storage: 'indexeddb' });
export async function createM68kCompiler({ timeoutMs = 60000 } = {}) {
  return createCompiler({ cacheName, manifestSha256 }, { limits: { timeLimitMs: timeoutMs } });
}
