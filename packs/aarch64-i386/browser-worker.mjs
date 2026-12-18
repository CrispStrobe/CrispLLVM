// Module Worker for the AArch64 + i386 CrispLLVM browser pack.
// Loads verified Wasm tools and runtimes from Cache Storage / IndexedDB via
// CrispLLVM's shared installer/package-loader and compiles freestanding C.
import { loadPackage } from '../../packages/core/package-loader.mjs';
import { installationReader } from '../../packages/core/llvm-install.mjs';
import { compileProject } from './compiler.mjs';

let toolchain = null;

async function ensureLoaded({ cacheName, manifestSha256, storage }) {
  if (toolchain) return toolchain;
  const read = await installationReader(cacheName, { manifestSha256, storage });
  try {
    const manifest = JSON.parse(new TextDecoder().decode(await read('manifest.json')));
    toolchain = await loadPackage(manifest, {
      readBytes: read,
      importFactory: async (p, bytes) => {
        const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
        try { return await import(url); } finally { URL.revokeObjectURL(url); }
      },
    });
  } finally {
    read.close();
  }
  return toolchain;
}

self.onmessage = async (event) => {
  const { id, op, payload } = event.data;
  try {
    if (op === 'init') {
      await ensureLoaded(payload);
      self.postMessage({ id, ok: true });
    } else if (op === 'compile') {
      const tc = await ensureLoaded(payload);
      const res = await compileProject(tc, payload);
      const transfer = res.ok && res.elf ? [res.elf.buffer] : [];
      self.postMessage({ id, ...res }, transfer);
    } else {
      throw new Error(`unknown worker operation "${op}"`);
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: err?.message || String(err) });
  }
};
