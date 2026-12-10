// Install a CrispLLVM package into Cache Storage for offline use (LLVM-03).
//
// Members are downloaded into a staging cache and verified against the manifest
// (length + SHA-256) one by one; only a fully verified set is copied into the
// package's own cache and recorded as installed. An interrupted or corrupt
// download therefore never replaces or damages a working installation.
// Loading (cacheReader + loadPackage) verifies every byte again, so a member
// altered or evicted after installation is a PackageError, not a silent fallback.
import { sha256Hex } from './llvm-core.mjs';
import { PackageError } from './package-loader.mjs';

const PREFIX = 'crispllvm-pack-';
const REGISTRY = 'crispllvm-registry';
const KEY_ORIGIN = 'https://crispllvm.pack/';
const keyFor = (path) => new URL(path, KEY_ORIGIN).href;

export function cacheNameFor(manifestSha256) {
  return `${PREFIX}${manifestSha256}`;
}

// sourceUrl: package base URL (ends with '/'). Returns install record + measurements.
export async function installPackage(sourceUrl, { onProgress } = {}) {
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
  const manifestBytes = await get('manifest.json');
  const manifestSha256 = await sha256Hex(manifestBytes);
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  if (manifest.schema !== 'crispllvm-package/1') throw new PackageError(`unsupported manifest schema ${manifest.schema}`);
  const cacheName = cacheNameFor(manifestSha256);
  const stagingName = `${cacheName}.staging`;
  await caches.delete(stagingName);
  const staging = await caches.open(stagingName);
  let installedBytes = 0;
  try {
    let done = 0;
    for (const f of manifest.files) {
      // A release publishes members flat under assetName; a plain directory by path.
      const bytes = await get((manifest.assetName && manifest.assetName[f.path]) || f.path);
      if (bytes.byteLength !== f.bytes) throw new PackageError(`${f.path}: ${bytes.byteLength} bytes, manifest says ${f.bytes}`, f.path);
      if (await sha256Hex(bytes) !== f.sha256) throw new PackageError(`${f.path}: sha256 mismatch`, f.path);
      await staging.put(keyFor(f.path), new Response(bytes));
      installedBytes += bytes.byteLength;
      onProgress?.({ file: f.path, done: ++done, total: manifest.files.length });
    }
    await staging.put(keyFor('manifest.json'), new Response(manifestBytes));
  } catch (e) {
    transfer.stop();
    await caches.delete(stagingName);
    throw e;
  }
  // Activate: copy the verified set, then record it. Until the record exists the
  // package is not listed as installed, whatever its cache holds.
  await caches.delete(cacheName);
  const finalCache = await caches.open(cacheName);
  for (const req of await staging.keys()) await finalCache.put(req, await staging.match(req));
  await caches.delete(stagingName);
  const record = { cacheName, manifestSha256, name: manifest.name, version: manifest.version,
    files: manifest.files.length, installedBytes, installedAt: new Date().toISOString(), source: base };
  const registry = await caches.open(REGISTRY);
  await registry.put(keyFor(`installed/${cacheName}`), new Response(JSON.stringify(record)));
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
      if (!observer) return { reportedFiles: 0, transferSize: null, encodedBodySize: null };
      take(observer.takeRecords());
      observer.disconnect();
      let transferSize = 0;
      let encodedBodySize = 0;
      for (const e of seen.values()) { transferSize += e.transferSize || 0; encodedBodySize += e.encodedBodySize || 0; }
      return { reportedFiles: seen.size, transferSize: seen.size ? transferSize : null, encodedBodySize: seen.size ? encodedBodySize : null };
    },
  };
}

export async function listInstalled() {
  const registry = await caches.open(REGISTRY);
  const out = [];
  for (const req of await registry.keys()) out.push(await (await registry.match(req)).json());
  return out;
}

export async function removePackage(cacheName) {
  const registry = await caches.open(REGISTRY);
  await registry.delete(keyFor(`installed/${cacheName}`));
  await caches.delete(`${cacheName}.staging`);
  return caches.delete(cacheName);
}

// readBytes for loadPackage, backed by an installed package's cache.
export async function cacheReader(cacheName) {
  const installed = (await listInstalled()).find((r) => r.cacheName === cacheName);
  if (!installed) throw new PackageError(`${cacheName} is not installed`);
  const cache = await caches.open(cacheName);
  return async (path) => {
    const res = await cache.match(keyFor(path));
    if (!res) throw new Error('missing from the installed package (evicted or removed)');
    return new Uint8Array(await res.arrayBuffer());
  };
}
