// Load Clang and LLD once per Worker, exclusively from the verified installation.
import { sha256Hex } from '../../packages/core/llvm-core.mjs';
import { installationReader } from '../../packages/core/llvm-install.mjs';
import { loadPackage } from '../../packages/core/package-loader.mjs';
import { compileZ80, target } from './compiler.mjs';
import { readZ80Image } from './image.mjs';
import { packName, packVersion, compilerRevision } from './profile.mjs';

async function importFactory(_name, bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
  try { return await import(url); } finally { URL.revokeObjectURL(url); }
}

async function openPack({ cacheName, manifestSha256 }) {
  const readBytes = await installationReader(cacheName, { manifestSha256, storage: 'indexeddb' });
  try {
    const bytes = await readBytes('manifest.json');
    if (await sha256Hex(bytes) !== manifestSha256) throw new Error('Z80 manifest changed');
    const manifest = JSON.parse(new TextDecoder().decode(bytes));
    if (manifest.name !== packName || manifest.version !== packVersion ||
        manifest.targets?.[target]?.compiler !== compilerRevision) throw new Error('wrong Z80 pack');
    const tools = await loadPackage(manifest, { readBytes, importFactory });
    return { tools, cacheName, manifestSha256 };
  } finally { readBytes.close(); }
}

let pack, busy = false;
self.onmessage = async ({ data }) => {
  const { id, sources, profile, opt, cacheName, manifestSha256 } = data || {};
  if (busy) {
    self.postMessage({ type: 'error', id, message: 'Z80 compiler busy' });
    return;
  }
  busy = true;
  try {
    pack ??= await openPack(data);
    if (pack.cacheName !== cacheName || pack.manifestSha256 !== manifestSha256) {
      throw new Error('Z80 installation changed');
    }
    const { elf, stats } = await compileZ80(pack.tools, sources, { profile, opt });
    const { bytes, symbols } = readZ80Image(elf, profile);
    self.postMessage({ type: 'image', id, profile, bytes, symbols, stats }, [bytes.buffer]);
  } catch (error) {
    self.postMessage({ type: 'error', id, message: String(error.message ?? error).slice(0, 8192) });
  } finally { busy = false; }
};
