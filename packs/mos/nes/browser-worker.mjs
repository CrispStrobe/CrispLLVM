// One request at a time. Compiler binaries are loaded exclusively from IndexedDB.
import { sha256Hex } from '../../../packages/core/llvm-core.mjs';
import { installationReader } from '../../../packages/core/llvm-install.mjs';
import { loadPackage } from '../../../packages/core/package-loader.mjs';
import { compileNesNrom, target } from './compiler.mjs';
import { packName, packVersion, compilerRevision, sdk } from './profile.mjs';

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
    if ((await sha256Hex(bytes)) !== manifestSha256) throw new Error('MOS NES manifest changed');
    const manifest = JSON.parse(new TextDecoder().decode(bytes));
    const profile = manifest.targets?.[target];
    if (
      manifest.name !== packName ||
      manifest.version !== packVersion ||
      profile?.compiler !== compilerRevision ||
      profile.sdk !== sdk.commit
    ) {
      throw new Error('wrong MOS NES pack');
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
    self.postMessage({ type: 'error', id, message: 'MOS NES compiler busy' });
    return;
  }
  busy = true;
  try {
    compiler ??= await openPack(data);
    const { rom, elf, ines, debugMap, validatedInstructions, stats } = await compileNesNrom(
      compiler,
      sdk,
      sources,
      options,
    );
    const inesSummary = {
      format: ines.format,
      mapper: ines.mapper,
      submapper: ines.submapper,
      timing: ines.timing,
      mirroring: ines.mirroring,
      prgRomKiB: ines.prgRomKiB,
      chrRomKiB: ines.chrRomKiB,
      prgBase: ines.prgBase,
      prgBytes: ines.prgBytes,
      chrBytes: ines.chrBytes,
      totalBytes: ines.totalBytes,
      vectors: ines.vectors,
    };
    self.postMessage(
      { type: 'nes', id, rom, elf, ines: inesSummary, debugMap, validatedInstructions, stats },
      [rom.buffer, elf.buffer],
    );
  } catch (error) {
    self.postMessage({ type: 'error', id, message: String(error.message ?? error).slice(0, 8192) });
  } finally {
    busy = false;
  }
};
