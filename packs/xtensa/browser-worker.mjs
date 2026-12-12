// The single-file adapter embeds this module and the exact compiler identity.
import { sha256Hex } from '../../packages/core/llvm-core.mjs';
import { installationReader } from '../../packages/core/llvm-install.mjs';
import { loadPackage } from '../../packages/core/package-loader.mjs';
import { compileEsp32 } from './compiler.mjs';

async function importFactory(_path, bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
  try { return await import(url); } finally { URL.revokeObjectURL(url); }
}

async function openEsp32({ cacheName, manifestSha256 }) {
  const readBytes = await installationReader(cacheName, { manifestSha256, storage: 'indexeddb' });
  try {
    const bytes = await readBytes('manifest.json');
    if (await sha256Hex(bytes) !== manifestSha256) throw new Error('ESP32 manifest changed');
    const manifest = JSON.parse(new TextDecoder().decode(bytes));
    if (manifest.name !== ESP32_PROFILE.name || manifest.version !== ESP32_PROFILE.version ||
        manifest.targets?.xtensa?.cpu !== 'esp32' ||
        manifest.targets.xtensa.compiler !== ESP32_PROFILE.revision) throw new Error('wrong ESP32 package');
    const tools = await loadPackage(manifest, { readBytes, importFactory });
    return { tools, cacheName, manifestSha256 };
  } finally { readBytes.close(); }
}

let esp32Pack, compiling = false;
self.onmessage = async ({ data }) => {
  const { id, sources, opt, cacheName, manifestSha256 } = data;
  if (compiling) return self.postMessage({ id, type: 'error', message: 'ESP32 compiler busy' });
  compiling = true;
  try {
    esp32Pack ??= await openEsp32(data);
    if (esp32Pack.cacheName !== cacheName || esp32Pack.manifestSha256 !== manifestSha256) {
      throw new Error('ESP32 installation changed');
    }
    const { elf, stats } = await compileEsp32(esp32Pack.tools, sources, { opt });
    self.postMessage({ id, type: 'image', elf, stats }, [elf.buffer]);
  } catch (e) {
    self.postMessage({ id, type: 'error', message: String(e?.message ?? e).slice(0, 8192) });
  } finally { compiling = false; }
};
