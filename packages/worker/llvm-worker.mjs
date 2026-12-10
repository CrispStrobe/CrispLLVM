// Module Worker hosting the compiler. Protocol (LLVM-01 subset; LLVM-02 extends it):
//   -> {type:'init', base}                 base: package URL (ends with '/')
//   <- {type:'ready', manifest, loadMs} | {type:'init-error', error}
//   -> {type:'compile', jobId, request}    request: see buildProject
//   <- {type:'result', jobId, result}      artifact transferred, never retained here
import { buildProject } from './llvm-core.mjs';
import { loadPackage } from './package-loader.mjs';

let toolchain = null;
let busy = Promise.resolve();

async function init(base) {
  const fetchBytes = async (path) => {
    const res = await fetch(new URL(path, base), { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };
  const manifest = JSON.parse(new TextDecoder().decode(await fetchBytes('manifest.json')));
  // Import the factory from the verified bytes, not by re-fetching its URL.
  const importFactory = async (_path, bytes) => {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
    try { return await import(url); } finally { URL.revokeObjectURL(url); }
  };
  toolchain = await loadPackage(manifest, { readBytes: fetchBytes, importFactory });
  return manifest;
}

self.onmessage = ({ data }) => {
  if (data.type === 'init') {
    init(data.base).then(
      (manifest) => self.postMessage({ type: 'ready', manifest, loadMs: toolchain.loadMs }),
      (e) => self.postMessage({ type: 'init-error', error: { name: e.name, message: e.message, file: e.file } }));
  } else if (data.type === 'compile') {
    // Jobs are serialized: one compiler instance set, one job at a time.
    busy = busy.then(async () => {
      if (!toolchain) {
        self.postMessage({ type: 'result', jobId: data.jobId, result: { ok: false, stage: 'init', artifact: null,
          diagnostics: [{ stage: 'init', severity: 'error', code: 'not-ready', message: 'compiler not initialized' }] } });
        return;
      }
      const result = await buildProject(toolchain, data.request);
      self.postMessage({ type: 'result', jobId: data.jobId, result },
        result.artifact ? [result.artifact.buffer] : []);
    });
  }
};
