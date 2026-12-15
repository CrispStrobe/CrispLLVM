// One request at a time. Compiler binaries are loaded exclusively from IndexedDB.
import { sha256Hex } from '../../packages/core/llvm-core.mjs';
import { installationReader } from '../../packages/core/llvm-install.mjs';
import { loadPackage } from '../../packages/core/package-loader.mjs';
import { compileM68k, target } from './compiler.mjs';
import { buildM68kDebugMap } from './debug.mjs';
import { packName, packVersion, compilerRevision } from './profile.mjs';

async function importFactory(_name, bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
  try {
    return await import(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function openPack({ cacheName, manifestSha256 }) {
  const readBytes = await installationReader(cacheName, { manifestSha256 });
  try {
    const bytes = await readBytes('manifest.json');
    if ((await sha256Hex(bytes)) !== manifestSha256) throw new Error('M68k manifest changed');
    const manifest = JSON.parse(new TextDecoder().decode(bytes));
    const profile = manifest.targets?.[target];
    if (manifest.name !== packName || manifest.version !== packVersion || profile?.compiler !== compilerRevision) {
      throw new Error('wrong M68k pack');
    }
    return await loadPackage(manifest, { readBytes, importFactory });
  } finally {
    readBytes.close();
  }
}

let compiler, busy = false;
self.onmessage = async ({ data }) => {
  const { id, sources, options } = data || {};
  if (busy) {
    self.postMessage({ type: 'error', id, message: 'M68k compiler busy' });
    return;
  }
  busy = true;
  try {
    compiler ??= await openPack(data);
    const linked = await compileM68k(compiler, sources, options);
    const imageSha256 = await sha256Hex(linked.image);
    const debugMap = buildM68kDebugMap(linked, { imageSha256 });
    self.postMessage(
      {
        type: 'm68k',
        id,
        image: linked.image,
        entry: linked.entry,
        layout: linked.layout,
        debugMap,
        isaCheck: linked.isaCheck,
        stats: linked.stats,
      },
      [linked.image.buffer],
    );
  } catch (error) {
    self.postMessage({ type: 'error', id, message: String(error.message ?? error).slice(0, 8192) });
  } finally {
    busy = false;
  }
};
