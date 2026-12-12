// Module Worker hosting the compiler. One job at a time; the host (llvm-host.mjs)
// owns queueing, cancellation and time limits, and terminates this Worker to stop
// a running job. Protocol:
//   -> {type:'init', source, limits}     source: {url} package base URL, or
//                                         {cacheName, manifestSha256?, storage?} an installation (llvm-install.mjs)
//   <- {type:'stage', stage}             init progress, so a stall can be named
//   <- {type:'ready', capabilities} | {type:'init-error', error}
//   -> {type:'compile', jobId, request}
//   <- {type:'result', jobId, result}     artifact transferred, never retained here
//   -> {type:'dispose'}
//   <- {type:'disposed'}                  compiled modules and resource bytes dropped
import { ADAPTER_VERSION, DEFAULT_LIMITS, OPERATIONS, OPT_LEVELS, TARGETS, buildProject, sha256Hex } from './llvm-core.mjs';
import { loadPackage } from './package-loader.mjs';
import { installationReader } from './llvm-install.mjs';

let toolchain = null;
let capabilities = null;
let limits = DEFAULT_LIMITS;

const stage = (name) => self.postMessage({ type: 'stage', stage: name });

async function init(source, requestedLimits) {
  limits = { ...DEFAULT_LIMITS, ...(requestedLimits || {}) };
  stage(source.cacheName ? 'open-installation' : 'fetch-manifest');
  const fetchBytes = source.cacheName ? await installationReader(source.cacheName,
    { manifestSha256: source.manifestSha256, storage: source.storage }) : async (path) => {
    const res = await fetch(new URL(path, source.url), { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };
  let manifestBytes;
  try { manifestBytes = await fetchBytes('manifest.json'); } catch (e) { fetchBytes.close?.(); throw e; }
  stage('verify-members');
  const manifestSha256 = await sha256Hex(manifestBytes);
  if (source.manifestSha256 && manifestSha256 !== source.manifestSha256) {
    fetchBytes.close?.();
    throw Object.assign(new Error(`manifest.json: sha256 ${manifestSha256} is not the pinned ${source.manifestSha256}`),
      { name: 'PackageError', file: 'manifest.json' });
  }
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  // Import the factory from the verified bytes, not by re-fetching its URL.
  const importFactory = async (_path, bytes) => {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
    try { return await import(url); } finally { URL.revokeObjectURL(url); }
  };
  try {
    toolchain = await loadPackage(manifest, { readBytes: fetchBytes, importFactory, onStage: stage });
  } finally {
    fetchBytes.close?.(); // every member is now in memory
  }
  capabilities = {
    adapter: ADAPTER_VERSION,
    operations: OPERATIONS,
    package: { name: manifest.name, version: manifest.version, manifestSha256 },
    source: source.cacheName ? { cacheName: source.cacheName, storage: source.storage || 'indexeddb' } : { url: source.url },
    targets: Object.keys(TARGETS).filter((t) => !manifest.targets || manifest.targets[t]),
    cxxLibraries: toolchain.libcxxHeaders ? { 'wasm32-wasi-console': ['libc++'] } : {},
    optLevels: OPT_LEVELS,
    limits,
    maxMemoryBytes: (manifest.host && manifest.host.maxMemoryBytes) || null,
    loadMs: toolchain.loadMs,
  };
  return capabilities;
}

function packageMismatch(request) {
  const want = request && request.package;
  if (!want) return null;
  const have = capabilities.package;
  for (const k of ['name', 'version', 'manifestSha256']) {
    if (want[k] !== undefined && want[k] !== have[k]) return `${k} ${want[k]} requested, ${have[k]} loaded`;
  }
  return null;
}

self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try {
      self.postMessage({ type: 'ready', capabilities: await init(data.source, data.limits) });
    } catch (e) {
      self.postMessage({ type: 'init-error', error: { name: e.name, message: e.message, file: e.file } });
    }
  } else if (data.type === 'compile') {
    let result;
    const mismatch = toolchain ? packageMismatch(data.request) : null;
    if (!toolchain) {
      result = { ok: false, stage: 'init', artifact: null,
        diagnostics: [{ stage: 'init', severity: 'error', code: 'not-ready', message: 'compiler not initialized' }] };
    } else if (mismatch) {
      result = { ok: false, stage: 'request', artifact: null,
        diagnostics: [{ stage: 'request', severity: 'error', code: 'package-mismatch', message: mismatch }] };
    } else {
      result = await buildProject(toolchain, data.request, limits,
        { onStage: (stage) => self.postMessage({ type: 'job-stage', jobId: data.jobId, stage }) });
    }
    self.postMessage({ type: 'result', jobId: data.jobId, result }, result.artifact ? [result.artifact.buffer] : []);
  } else if (data.type === 'dispose') {
    toolchain = null;
    capabilities = null;
    self.postMessage({ type: 'disposed' });
  }
};
