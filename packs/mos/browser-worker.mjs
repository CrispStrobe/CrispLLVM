// Experimental, one request at a time. The app ships this module and its
// dependencies. Compiler binaries are loaded exclusively from IndexedDB.
import { sha256Hex } from '../../packages/core/llvm-core.mjs';
import { cacheNameFor, installationReader } from '../../packages/core/llvm-install.mjs';
import { loadPackage } from '../../packages/core/package-loader.mjs';
import { compileEater, target } from './compiler.mjs';
import { manifestSha256, compilerRevision, sdk } from './profile.mjs';

async function importFactory(_name, bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
  try { return await import(url); } finally { URL.revokeObjectURL(url); }
}

async function openPack() {
  const readBytes = await installationReader(cacheNameFor(manifestSha256), { manifestSha256 });
  try {
    const bytes = await readBytes('manifest.json');
    if (await sha256Hex(bytes) !== manifestSha256) throw new Error('MOS manifest changed');
    const manifest = JSON.parse(new TextDecoder().decode(bytes));
    const profile = manifest.targets?.[target];
    if (manifest.name !== 'crispllvm-mos-test' || profile?.compiler !== compilerRevision ||
        profile.sdk !== sdk.commit) throw new Error('wrong MOS pack');
    return await loadPackage(manifest, { readBytes, importFactory });
  } finally {
    readBytes.close();
  }
}

let compiler, busy = false;
self.onmessage = async ({ data }) => {
  const { id, sources, opt, lto } = data || {};
  if (busy) {
    self.postMessage({ type: 'error', id, message: 'MOS compiler busy' });
    return;
  }
  busy = true;
  try {
    compiler ??= await openPack();
    const { rom, stats } = await compileEater(compiler, sdk, sources, { opt, lto });
    self.postMessage({ type: 'rom', id, rom, stats }, [rom.buffer]);
  } catch (error) {
    self.postMessage({ type: 'error', id, message: String(error.message ?? error).slice(0, 8192) });
  } finally { busy = false; }
};
self.postMessage({ type: 'ready' });
