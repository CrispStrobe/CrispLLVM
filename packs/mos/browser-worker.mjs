// This test Worker has no package URL. It is launched from the application
// origin after navigation, then instructed to compile once the network is off.
import { sha256Hex } from '../../packages/core/llvm-core.mjs';
import { installationReader } from '../../packages/core/llvm-install.mjs';
import { loadPackage } from '../../packages/core/package-loader.mjs';
import { compileEater, modes, target } from './compiler.mjs';

async function importFactory(_name, bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
  try { return await import(url); } finally { URL.revokeObjectURL(url); }
}

async function openPack({ manifestSha256, cacheName }) {
  const readBytes = await installationReader(cacheName, { manifestSha256 });
  try {
    const bytes = await readBytes('manifest.json');
    if (await sha256Hex(bytes) !== manifestSha256) throw new Error('MOS manifest changed');
    const manifest = JSON.parse(new TextDecoder().decode(bytes));
    if (manifest.name !== 'crispllvm-mos-test' || !manifest.targets[target]) throw new Error('wrong MOS pack');
    return await loadPackage(manifest, { readBytes, importFactory });
  } finally {
    readBytes.close();
  }
}

self.onmessage = async ({ data: { record, sdk, sources } }) => {
  try {
    if (navigator.onLine) throw new Error('expected offline worker');
    const tc = await openPack(record);
    for (const mode of modes) {
      for (const factor of [7, 8]) {
        const header = sources['calc.h'].replace('FACTOR 7', 'FACTOR ' + factor);
        const { rom, stats } = await compileEater(tc, sdk, { ...sources, 'calc.h': header }, mode);
        self.postMessage({ type: 'rom', ...mode, factor, rom, stats }, [rom.buffer]);
      }
    }
    self.postMessage({ type: 'done' });
  } catch (error) {
    self.postMessage({ type: 'error', message: error.stack || error.message });
  }
};
self.postMessage({ type: 'ready' });
