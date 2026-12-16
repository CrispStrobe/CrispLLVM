// One request at a time. Compiler binaries are loaded exclusively from IndexedDB.
// Uses Clang-only Toolchain (packs/m68k/linker.mjs links EM_68K in JS, so no lld.wasm).
import { Toolchain, sha256Hex } from '../../packages/core/llvm-core.mjs';
import { installationReader } from '../../packages/core/llvm-install.mjs';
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
    const byPath = new Map(manifest.files.map((f) => [f.path, f]));
    const verified = async (path) => {
      const entry = byPath.get(path);
      if (!entry) throw new Error(`${path} is not a manifest member`);
      const data = await readBytes(path);
      if (data.byteLength !== entry.bytes) throw new Error(`${path}: byte length mismatch`);
      if ((await sha256Hex(data)) !== entry.sha256) throw new Error(`${path}: sha256 mismatch`);
      return data;
    };
    const settled = async (promises) => {
      const results = await Promise.allSettled(promises);
      const failed = results.find((r) => r.status === 'rejected');
      if (failed) throw failed.reason;
      return results.map((r) => r.value);
    };
    const [clangJs, clangWasm] = await settled([manifest.host.clang.js, manifest.host.clang.wasm].map(verified));
    const runtimeFiles = {};
    const resourceFiles = {};
    await settled(
      manifest.files
        .filter((f) => f.path.startsWith('runtime/'))
        .map(async (f) => { runtimeFiles[f.path.slice('runtime/'.length)] = await verified(f.path); }),
    );
    await settled(
      manifest.files
        .filter((f) => f.path.startsWith('resource/'))
        .map(async (f) => { resourceFiles[f.path.slice('resource/'.length)] = await verified(f.path); }),
    );
    const [clangNs, clangModule] = await Promise.all([
      importFactory(manifest.host.clang.js, clangJs),
      WebAssembly.compile(clangWasm),
    ]);
    const tc = new Toolchain();
    tc.tools = { clang: { factory: clangNs.default, module: clangModule, argv0: 'clang' } };
    tc.resourceFiles = resourceFiles;
    tc.runtimeFiles = runtimeFiles;
    return tc;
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
    const [imageSha256, elfSha256] = await Promise.all([sha256Hex(linked.image), sha256Hex(linked.elf)]);
    const debugMap = buildM68kDebugMap(linked, { imageSha256, elfSha256 });
    self.postMessage(
      {
        type: 'm68k',
        id,
        image: linked.image,
        elf: linked.elf,
        entry: linked.entry,
        layout: linked.layout,
        debugMap,
        isaCheck: linked.isaCheck,
        stats: linked.stats,
      },
      [linked.image.buffer, linked.elf.buffer],
    );
  } catch (error) {
    self.postMessage({ type: 'error', id, message: String(error.message ?? error).slice(0, 8192) });
  } finally {
    busy = false;
  }
};
