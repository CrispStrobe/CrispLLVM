// Install a CrispLLVM package into Cache Storage for offline use (LLVM-03).
//
// Members are downloaded into a staging cache and verified against the manifest
// (length + SHA-256) one by one; only a fully verified set is copied into the
// installation's cache, and its install record is written last. An interrupted
// or corrupt download therefore never replaces or damages a working installation.
// Loading (cacheReader + loadPackage) verifies every byte again, so a member
// altered or evicted after installation is a PackageError, not a silent fallback.
//
// Cache layout (stable; consumers may rely on it):
//   cache name     options.cacheName, or crispllvm-pack-<manifest sha256>
//   member         https://crispllvm.pack/<path>  (manifest.json included)
//   install record https://crispllvm.pack/.crispllvm-installed.json
//   staging        <cache name>.staging, deleted on success and on failure
import { sha256Hex } from './llvm-core.mjs';
import { PackageError } from './package-loader.mjs';

const PREFIX = 'crispllvm-pack-';
const KEY_ORIGIN = 'https://crispllvm.pack/';
const RECORD = '.crispllvm-installed.json';
const keyFor = (path) => new URL(path, KEY_ORIGIN).href;

export function cacheNameFor(manifestSha256) {
  return `${PREFIX}${manifestSha256}`;
}

// sourceUrl: package base URL (ends with '/').
// options.cacheName: install under this name (one installation per name).
// options.manifestSha256: refuse a manifest with any other digest (a consumer's pin).
export async function installPackage(sourceUrl, { cacheName: requestedName, manifestSha256: pinned, onProgress } = {}) {
  const t0 = performance.now();
  const base = new URL('.', sourceUrl).href;
  const transfer = observeTransfer(base);
  const get = async (path) => {
    const url = new URL(path, base).href;
    let res;
    try { res = await fetch(url, { cache: 'no-store' }); } catch (e) { throw new PackageError(`${path}: download failed: ${e.message}`, path); }
    if (!res.ok) throw new PackageError(`${path}: download failed: HTTP ${res.status}`, path);
    return new Uint8Array(await res.arrayBuffer());
  };
  let manifestBytes;
  try { manifestBytes = await get('manifest.json'); } catch (e) { transfer.stop(); throw e; }
  const manifestSha256 = await sha256Hex(manifestBytes);
  if (pinned && manifestSha256 !== pinned) {
    transfer.stop();
    throw new PackageError(`manifest.json: sha256 ${manifestSha256} is not the pinned ${pinned}`, 'manifest.json');
  }
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  if (manifest.schema !== 'crispllvm-package/1') { transfer.stop(); throw new PackageError(`unsupported manifest schema ${manifest.schema}`); }
  const cacheName = requestedName || cacheNameFor(manifestSha256);
  const stagingName = `${cacheName}.staging`;
  await caches.delete(stagingName);
  const staging = await caches.open(stagingName);
  let installedBytes = 0;
  try {
    let done = 0;
    for (const f of manifest.files) {
      const bytes = await get(f.path);
      if (bytes.byteLength !== f.bytes) throw new PackageError(`${f.path}: ${bytes.byteLength} bytes, manifest says ${f.bytes}`, f.path);
      if (await sha256Hex(bytes) !== f.sha256) throw new PackageError(`${f.path}: sha256 mismatch`, f.path);
      await staging.put(keyFor(f.path), new Response(bytes));
      installedBytes += bytes.byteLength;
      onProgress?.({ file: f.path, done: ++done, total: manifest.files.length, bytes: installedBytes });
    }
    await staging.put(keyFor('manifest.json'), new Response(manifestBytes));
  } catch (e) {
    transfer.stop();
    await caches.delete(stagingName);
    throw e;
  }
  // Activate: replace the installation with the verified set, record last.
  // Until the record exists the cache does not count as an installation.
  await caches.delete(cacheName);
  const finalCache = await caches.open(cacheName);
  for (const req of await staging.keys()) await finalCache.put(req, await staging.match(req));
  await caches.delete(stagingName);
  const record = { cacheName, manifestSha256, name: manifest.name, version: manifest.version,
    files: manifest.files.length, installedBytes, installedAt: new Date().toISOString(), source: base };
  await finalCache.put(keyFor(RECORD), new Response(JSON.stringify(record)));
  await new Promise((r) => setTimeout(r, 50)); // let the last resource entries arrive
  return { ...record, installMs: performance.now() - t0, transfer: { expectedFiles: manifest.files.length + 1, ...transfer.stop() } };
}

// What the network actually carried, where the browser exposes it (same-origin
// or Timing-Allow-Origin). An observer, not the global buffer, which holds only
// 250 entries by default. Null fields mean the engine reported nothing.
function observeTransfer(base) {
  const seen = new Map();
  const take = (list) => { for (const e of list) if (e.name.startsWith(base)) seen.set(e.name, e); };
  let observer = null;
  try {
    observer = new PerformanceObserver((l) => take(l.getEntries()));
    observer.observe({ type: 'resource' });
  } catch { /* not supported: report nulls */ }
  return {
    stop() {
      if (!observer) return { reportedFiles: seen.size, transferSize: null, encodedBodySize: null };
      take(observer.takeRecords());
      observer.disconnect();
      observer = null;
      let transferSize = 0;
      let encodedBodySize = 0;
      for (const e of seen.values()) { transferSize += e.transferSize || 0; encodedBodySize += e.encodedBodySize || 0; }
      return { reportedFiles: seen.size, transferSize: seen.size ? transferSize : null, encodedBodySize: seen.size ? encodedBodySize : null };
    },
  };
}

export async function installRecord(cacheName) {
  if (!(await caches.has(cacheName))) return null;
  const res = await (await caches.open(cacheName)).match(keyFor(RECORD));
  return res ? res.json() : null;
}

// Installations under the default naming scheme. Consumers that choose their own
// cache names query them with installRecord()/inspectPackage().
export async function listInstalled() {
  const out = [];
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX) || name.endsWith('.staging')) continue;
    const record = await installRecord(name);
    if (record) out.push(record);
  }
  return out;
}

// Offline check of an installation without loading the compiler: which members
// are missing or altered. { installed, complete, record, missing[], invalid[], bytes }.
export async function inspectPackage(cacheName) {
  const record = await installRecord(cacheName);
  if (!record) return { installed: false, complete: false, record: null, missing: [], invalid: [], bytes: 0 };
  const cache = await caches.open(cacheName);
  const read = async (p) => { const r = await cache.match(keyFor(p)); return r ? new Uint8Array(await r.arrayBuffer()) : null; };
  const manifestBytes = await read('manifest.json');
  if (!manifestBytes || await sha256Hex(manifestBytes) !== record.manifestSha256) {
    return { installed: true, complete: false, record, missing: manifestBytes ? [] : ['manifest.json'],
      invalid: manifestBytes ? ['manifest.json'] : [], bytes: 0 };
  }
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  const missing = [];
  const invalid = [];
  let bytes = 0;
  for (const f of manifest.files) {
    const b = await read(f.path);
    if (!b) { missing.push(f.path); continue; }
    bytes += b.byteLength;
    if (b.byteLength !== f.bytes || await sha256Hex(b) !== f.sha256) invalid.push(f.path);
  }
  return { installed: true, complete: !missing.length && !invalid.length, record, missing, invalid, bytes };
}

export async function removePackage(cacheName) {
  await caches.delete(`${cacheName}.staging`);
  return caches.delete(cacheName);
}

// readBytes for loadPackage, backed by an installation. With manifestSha256 the
// installation must hold exactly that manifest (a consumer's pin).
export async function cacheReader(cacheName, manifestSha256) {
  const record = await installRecord(cacheName);
  if (!record) throw new PackageError(`${cacheName} is not installed`);
  if (manifestSha256 && record.manifestSha256 !== manifestSha256) {
    throw new PackageError(`${cacheName} holds manifest ${record.manifestSha256}, not the pinned ${manifestSha256}`, 'manifest.json');
  }
  const cache = await caches.open(cacheName);
  return async (path) => {
    const res = await cache.match(keyFor(path));
    if (!res) throw new Error('missing from the installed package (evicted or removed)');
    return new Uint8Array(await res.arrayBuffer());
  };
}
