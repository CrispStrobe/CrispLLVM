// Install a CrispLLVM package for offline use (LLVM-03).
//
// Members are downloaded into an inactive staging area and verified against the
// manifest (length + SHA-256) one by one; only a fully verified set becomes the
// active installation, and the install record is written last. An interrupted or
// corrupt download therefore never replaces or damages a working installation.
// Loading (installationReader + loadPackage) verifies every byte again, so a
// member altered or evicted after installation is a PackageError, not a silent
// fallback.
//
// Two storage backends, chosen with options.storage:
//   'indexeddb' (default) — database <name>, object store 'entries':
//       'active'              -> { generation, record }
//       '<generation>:<path>' -> Uint8Array (manifest.json included)
//     A new generation is written beside the active one and activated by one
//     small write; older generations are then deleted.
//   'cache' — Cache Storage <name>: record { generation, record } at
//     https://crispllvm.pack/.crispllvm-installed.json; members below
//     https://crispllvm.pack/.crispllvm-generations/<generation>/.
//     Replacing the record activates the verified generation without copying it.
//     Legacy installations with a flat record and root member paths remain readable.
//     Playwright's Linux WebKit drops Cache Storage entries across navigations,
//     which is why IndexedDB is the default.
// The installation name is options.cacheName, or crispllvm-pack-<manifest sha256>.
import { sha256Hex } from './llvm-core.mjs';
import { PackageError } from './package-loader.mjs';

const PREFIX = 'crispllvm-pack-';
const KEY_ORIGIN = 'https://crispllvm.pack/';
const RECORD = '.crispllvm-installed.json';
const GENERATIONS = '.crispllvm-generations/';
const keyFor = (path) => new URL(path, KEY_ORIGIN).href;
const randomGeneration = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
export const DEFAULT_STORAGE = 'indexeddb';

export function cacheNameFor(manifestSha256) {
  return `${PREFIX}${manifestSha256}`;
}

// ---- Cache Storage backend -------------------------------------------------

const generationPrefix = (generation) => keyFor(`${GENERATIONS}${generation}/`);
function memberKey(path, generation) {
  if (!generation) return keyFor(path); // published flat Cache Storage layout
  const prefix = generationPrefix(generation);
  const key = new URL(path, prefix).href;
  if (!key.startsWith(prefix)) throw new PackageError(`${path}: member escapes its installation generation`, path);
  return key;
}
class CacheRecordError extends PackageError {
  constructor() { super('invalid Cache Storage installation record', RECORD); }
}
function validInstallRecord(record) {
  return record && typeof record === 'object' && !Array.isArray(record) &&
    typeof record.manifestSha256 === 'string' && /^[0-9a-f]{64}$/.test(record.manifestSha256);
}
async function cacheActive(cache) {
  const response = await cache.match(keyFor(RECORD));
  if (!response) return null;
  // Storage/body read errors are not malformed metadata and must propagate.
  const text = await response.text();
  let saved;
  try { saved = JSON.parse(text); }
  catch (error) {
    if (error instanceof SyntaxError) throw new CacheRecordError();
    throw error;
  }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new CacheRecordError();
  if (!Object.hasOwn(saved, 'generation')) {
    if (!validInstallRecord(saved)) throw new CacheRecordError();
    return { generation: null, record: saved };
  }
  if (typeof saved.generation !== 'string' || !/^[0-9a-f]{16}$/.test(saved.generation) ||
      !validInstallRecord(saved.record)) {
    throw new CacheRecordError();
  }
  return saved;
}
async function deleteCacheKeys(cache, keep) {
  for (const request of await cache.keys()) {
    if (!keep(typeof request === 'string' ? request : request.url)) await cache.delete(request);
  }
}

const cacheBackend = {
  async begin(name) {
    await caches.delete(`${name}.staging`); // abandoned staging from the flat layout
    const cache = await caches.open(name);
    let active = null, damagedRecord = false;
    try { active = await cacheActive(cache); }
    catch (error) {
      if (!(error instanceof CacheRecordError)) throw error;
      damagedRecord = true;
    }
    // Collect only inactive data. Legacy root members stay live until activation.
    // When the record is damaged, its active generation is unknown: preserve all
    // previous bytes until the replacement commits, including on failed repair.
    if (!damagedRecord) {
      await deleteCacheKeys(cache, (key) => key === keyFor(RECORD) || (active &&
        (active.generation ? key.startsWith(generationPrefix(active.generation)) : !key.startsWith(keyFor(GENERATIONS)))));
    }
    const generation = randomGeneration();
    const prefix = generationPrefix(generation);
    let activated = false;
    return {
      put: (path, bytes) => cache.put(memberKey(path, generation), new Response(bytes)),
      async commit(record) {
        // A failed put leaves the previous record and all its members untouched.
        await cache.put(keyFor(RECORD), new Response(JSON.stringify({ generation, record })));
        activated = true;
        // Activation has committed. Collection failure must not roll it back or
        // report that a working installation failed; the next writer retries it.
        try { await deleteCacheKeys(cache, (key) => key === keyFor(RECORD) || key.startsWith(prefix)); } catch {}
      },
      async abort() {
        if (activated) return;
        if (!active && !damagedRecord) await caches.delete(name);
        else await deleteCacheKeys(cache, (key) => !key.startsWith(prefix));
      },
    };
  },
  async open(name) {
    if (!(await caches.has(name))) return null;
    const cache = await caches.open(name);
    const active = await cacheActive(cache);
    if (!active) return null;
    return {
      record: active.record,
      async read(path) {
        const r = await cache.match(memberKey(path, active.generation));
        return r ? new Uint8Array(await r.arrayBuffer()) : null;
      },
      close() {},
    };
  },
  async remove(name) {
    await caches.delete(`${name}.staging`);
    return caches.delete(name);
  },
  async names() {
    return (await caches.keys()).filter((n) => !n.endsWith('.staging'));
  },
  async footprint() {
    return Promise.all((await caches.keys()).map(async (n) => ({ name: n, entries: (await (await caches.open(n)).keys()).length })));
  },
};

// ---- IndexedDB backend -----------------------------------------------------

const STORE = 'entries';
const request = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
function openDb(name) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close(); // never block a removal
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error(`${name}: database is blocked`));
  });
}
async function withStore(db, mode, fn) {
  const tx = db.transaction(STORE, mode);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
  });
  const operation = (async () => {
    try { return await fn(tx.objectStore(STORE)); }
    catch (error) {
      try { tx.abort(); } catch {} // it may already have aborted
      throw error;
    }
  })();
  // A failed request also rejects the transaction. Observe both and wait for
  // settlement before closing the connection or starting rollback work.
  const [result, completion] = await Promise.allSettled([operation, done]);
  if (result.status === 'rejected') throw result.reason;
  if (completion.status === 'rejected') throw completion.reason;
  return result.value;
}
async function deleteKeys(db, keep) {
  await withStore(db, 'readwrite', (store) => new Promise((resolve, reject) => {
    const cursor = store.openKeyCursor();
    cursor.onsuccess = () => {
      try {
        const c = cursor.result;
        if (!c) { resolve(); return; }
        if (!keep(String(c.key))) store.delete(c.key);
        c.continue();
      } catch (error) { reject(error); }
    };
    cursor.onerror = () => reject(cursor.error);
  }));
}
async function databaseExists(name) {
  if (typeof indexedDB.databases === 'function') return (await indexedDB.databases()).some((d) => d.name === name);
  return true; // engines without databases(): open() creates an empty one, which reads as "not installed"
}
const indexedDbBackend = {
  async begin(name) {
    const db = await openDb(name);
    const generation = randomGeneration();
    try {
      const active = await withStore(db, 'readonly', (s) => request(s.get('active')));
      // Leftovers of an interrupted earlier install are not the active generation.
      await deleteKeys(db, (k) => k === 'active' || (active && k.startsWith(`${active.generation}:`)));
    } catch (error) { db.close(); throw error; }
    let activated = false;
    return {
      put: (path, bytes) => withStore(db, 'readwrite', (s) => request(s.put(bytes, `${generation}:${path}`))),
      async commit(record) {
        await withStore(db, 'readwrite', (s) => request(s.put({ generation, record }, 'active')));
        activated = true;
        try { await deleteKeys(db, (k) => k === 'active' || k.startsWith(`${generation}:`)); }
        catch {} // a later writer retries collection of the retired generation
        finally { db.close(); }
      },
      async abort() {
        try { if (!activated) await deleteKeys(db, (k) => !k.startsWith(`${generation}:`)); }
        finally { db.close(); }
      },
    };
  },
  async open(name) {
    if (!(await databaseExists(name))) return null;
    const db = await openDb(name);
    let active;
    try { active = await withStore(db, 'readonly', (s) => request(s.get('active'))); }
    catch (error) { db.close(); throw error; }
    if (!active) { db.close(); return null; }
    return {
      record: active.record,
      async read(path) {
        const v = await withStore(db, 'readonly', (s) => request(s.get(`${active.generation}:${path}`)));
        if (!v) return null;
        return v instanceof Uint8Array ? v : new Uint8Array(v);
      },
      close: () => db.close(),
    };
  },
  async remove(name) {
    const existed = await databaseExists(name);
    await new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase(name);
      let timer = null;
      req.onsuccess = () => { clearTimeout(timer); resolve(); };
      req.onerror = () => { clearTimeout(timer); reject(req.error); };
      // Blocked means another connection is still open; it proceeds when that
      // closes. Bound the wait so removal reports the problem instead of hanging.
      req.onblocked = () => {
        timer = setTimeout(() => reject(new PackageError(`${name}: removal blocked by an open connection (close compilers first)`)), 10000);
      };
    });
    return existed;
  },
  async names() {
    return typeof indexedDB.databases === 'function' ? (await indexedDB.databases()).map((d) => d.name) : [];
  },
  async footprint() {
    const out = [];
    for (const name of await this.names()) {
      const db = await openDb(name);
      try { out.push({ name, entries: await withStore(db, 'readonly', (s) => request(s.count())) }); }
      finally { db.close(); }
    }
    return out;
  },
};

const BACKENDS = { cache: cacheBackend, indexeddb: indexedDbBackend };
function backend(storage = DEFAULT_STORAGE) {
  const b = BACKENDS[storage];
  if (!b) throw new PackageError(`unknown storage backend ${storage}`);
  return b;
}

// ---- installation API ------------------------------------------------------

// Both stores clean abandoned staging data. Another writer must not start
// its cleanup while a live install still owns that staging area. The lock
// spans begin through commit/abort, including across tabs and adapter copies.
const localWriters = new Map();
async function withWriter(storage = DEFAULT_STORAGE, name, signal, action) {
  signal?.throwIfAborted();
  const key = `crispllvm:writer:${storage}:${name}`;
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request(key, signal ? { signal } : {}, action);

  // Older hosts can still serialize callers of this adapter instance.
  const previous = localWriters.get(key) || Promise.resolve();
  const job = previous.then(() => {
    signal?.throwIfAborted();
    return action();
  });
  const finished = job.catch(() => {});
  localWriters.set(key, finished);
  try {
    return await job;
  } finally {
    if (localWriters.get(key) === finished) localWriters.delete(key);
  }
}

// Retry only transport failures, before a member reaches the integrity check.
// Abort promptly even while waiting to retry; preserve the caller's reason.
function waitBeforeDownloadRetry(ms, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// sourceUrl: package base URL (ends with '/').
// options.cacheName: install under this name (one installation per name).
// options.manifestSha256: refuse a manifest with any other digest (a consumer's pin).
// options.storage: 'indexeddb' (default) or 'cache'.
// options.signal: an AbortSignal; aborting discards the staged members and leaves
//   any existing installation untouched. onProgress gets {file, done, total, bytes, totalBytes}.
export async function installPackage(sourceUrl, { cacheName: requestedName, manifestSha256: pinned, onProgress, storage, signal } = {}) {
  const store = backend(storage);
  const t0 = performance.now();
  const base = new URL('.', sourceUrl).href;
  const transfer = observeTransfer(base);
  let downloadRetries = 0;
  const get = async (path) => {
    const url = new URL(path, base).href;
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      let failure, retryable;
      try {
        const res = await fetch(url, { cache: 'no-store', signal });
        if (res.ok) {
          const bytes = new Uint8Array(await res.arrayBuffer());
          signal?.throwIfAborted();
          return bytes;
        }
        failure = `HTTP ${res.status}`;
        // Do not retry missing/forbidden members or rate-limit responses.
        retryable = [408, 500, 502, 503, 504].includes(res.status);
        res.body?.cancel().catch(() => {});
      } catch (error) {
        signal?.throwIfAborted();
        if (error?.name === 'AbortError') throw error;
        // A fetch can fail while reading the body as well as before headers.
        failure = error?.message ?? String(error);
        retryable = true;
      }
      signal?.throwIfAborted();
      if (!retryable || attempt === 2) {
        const suffix = attempt ? ` (after ${attempt + 1} attempts)` : '';
        throw new PackageError(`${path}: download failed: ${failure}${suffix}`, path);
      }
      await waitBeforeDownloadRetry(150 * (attempt + 1), signal);
      downloadRetries++;
    }
  };
  try {
    const manifestBytes = await get('manifest.json');
    const manifestSha256 = await sha256Hex(manifestBytes);
    if (pinned && manifestSha256 !== pinned) {
      throw new PackageError(`manifest.json: sha256 ${manifestSha256} is not the pinned ${pinned}`, 'manifest.json');
    }
    const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
    if (manifest.schema !== 'crispllvm-package/1') throw new PackageError(`unsupported manifest schema ${manifest.schema}`);
    const cacheName = requestedName || cacheNameFor(manifestSha256);
    const totalBytes = manifest.files.reduce((n, f) => n + f.bytes, 0);
    const record = await withWriter(storage, cacheName, signal, async () => {
      const staged = await store.begin(cacheName);
      let installedBytes = 0;
      try {
        let done = 0;
        for (const f of manifest.files) {
          signal?.throwIfAborted();
          const bytes = await get(f.path);
          if (bytes.byteLength !== f.bytes) throw new PackageError(`${f.path}: ${bytes.byteLength} bytes, manifest says ${f.bytes}`, f.path);
          if (await sha256Hex(bytes) !== f.sha256) throw new PackageError(`${f.path}: sha256 mismatch`, f.path);
          await staged.put(f.path, bytes);
          installedBytes += bytes.byteLength;
          onProgress?.({ file: f.path, done: ++done, total: manifest.files.length, bytes: installedBytes, totalBytes });
        }
        signal?.throwIfAborted();
        await staged.put('manifest.json', manifestBytes);
        signal?.throwIfAborted();
        // Cancellation stops before activation. Once the record write starts,
        // finish commit/collection even if the caller aborts in the meantime.
        const next = { cacheName, storage: storage || DEFAULT_STORAGE, manifestSha256, name: manifest.name, version: manifest.version,
          files: manifest.files.length, installedBytes, installedAt: new Date().toISOString(), source: base };
        await staged.commit(next);
        return next;
      } catch (e) {
        // Cleanup can itself fail (for example after a storage device error).
        // Keep the original failure; begin() collects the abandoned generation.
        try { await staged.abort(); } catch {}
        throw e;
      }
    });
    await new Promise((r) => setTimeout(r, 50)); // let the last resource entries arrive
    return { ...record, installMs: performance.now() - t0, downloadRetries, transfer: { expectedFiles: manifest.files.length + 1, ...transfer.stop() } };
  } catch (error) {
    transfer.stop();
    throw error;
  }
}

// What the network actually carried, where the browser exposes it (same-origin
// or Timing-Allow-Origin). An observer, not the global buffer, which holds only
// 250 entries by default. Null fields mean the engine reported nothing.
function observeTransfer(base) {
  const files = new Set();
  const seen = new Map();
  const take = (list) => {
    for (const e of list) {
      if (!e.name.startsWith(base)) continue;
      files.add(e.name);
      // Retries have the same URL but distinct request timings. A repeated
      // entry from the callback/final drain must still contribute only once.
      seen.set(JSON.stringify([e.name, e.startTime, e.duration]), e);
    }
  };
  let observer = null;
  try {
    observer = new PerformanceObserver((l) => take(l.getEntries()));
    observer.observe({ type: 'resource' });
  } catch {
    observer?.disconnect();
    observer = null; // not supported: report nulls
  }
  return {
    stop() {
      if (!observer) return { reportedFiles: files.size, transferSize: null, encodedBodySize: null };
      take(observer.takeRecords());
      observer.disconnect();
      observer = null;
      let transferSize = 0;
      let encodedBodySize = 0;
      for (const e of seen.values()) { transferSize += e.transferSize || 0; encodedBodySize += e.encodedBodySize || 0; }
      return { reportedFiles: files.size, transferSize: seen.size ? transferSize : null, encodedBodySize: seen.size ? encodedBodySize : null };
    },
  };
}

export async function installRecord(cacheName, { storage } = {}) {
  const opened = await backend(storage).open(cacheName);
  if (!opened) return null;
  opened.close();
  return opened.record;
}

// Installations under the default naming scheme. Consumers that choose their own
// names query them with installRecord()/inspectPackage().
export async function listInstalled({ storage } = {}) {
  const out = [];
  for (const name of await backend(storage).names()) {
    if (!name.startsWith(PREFIX)) continue;
    const record = await installRecord(name, { storage });
    if (record) out.push(record);
  }
  return out;
}

// Diagnostics for tests: every installation-related store and its entry count.
export async function storageFootprint({ storage } = {}) {
  return (await backend(storage).footprint()).filter((f) => f.name.startsWith(PREFIX) || f.name.includes('crispllvm') || f.name.includes('llvm'));
}

// Offline check of an installation without loading the compiler: which members
// are missing or altered. { installed, complete, record, missing[], invalid[], bytes }.
export async function inspectPackage(cacheName, { storage } = {}) {
  const opened = await backend(storage).open(cacheName);
  if (!opened) return { installed: false, complete: false, record: null, missing: [], invalid: [], bytes: 0 };
  try {
    const { record } = opened;
    const manifestBytes = await opened.read('manifest.json');
    if (!manifestBytes || await sha256Hex(manifestBytes) !== record.manifestSha256) {
      return { installed: true, complete: false, record, missing: manifestBytes ? [] : ['manifest.json'],
        invalid: manifestBytes ? ['manifest.json'] : [], bytes: 0 };
    }
    const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
    const missing = [];
    const invalid = [];
    let bytes = 0;
    for (const f of manifest.files) {
      const b = await opened.read(f.path);
      if (!b) { missing.push(f.path); continue; }
      bytes += b.byteLength;
      if (b.byteLength !== f.bytes || await sha256Hex(b) !== f.sha256) invalid.push(f.path);
    }
    return { installed: true, complete: !missing.length && !invalid.length, record, missing, invalid, bytes };
  } finally {
    opened.close();
  }
}

export async function removePackage(cacheName, { storage } = {}) {
  const store = backend(storage);
  return withWriter(storage, cacheName, undefined, () => store.remove(cacheName));
}

// readBytes for loadPackage, backed by an installation. With manifestSha256 the
// installation must hold exactly that manifest (a consumer's pin).
export async function installationReader(cacheName, { manifestSha256, storage } = {}) {
  const opened = await backend(storage).open(cacheName);
  if (!opened) throw new PackageError(`${cacheName} is not installed`);
  if (manifestSha256 && opened.record.manifestSha256 !== manifestSha256) {
    opened.close();
    throw new PackageError(`${cacheName} holds manifest ${opened.record.manifestSha256}, not the pinned ${manifestSha256}`, 'manifest.json');
  }
  const read = async (path) => {
    const bytes = await opened.read(path);
    if (!bytes) throw new Error('missing from the installed package (evicted or removed)');
    return bytes;
  };
  // Callers close as soon as they have read what they need: an open IndexedDB
  // connection in a terminated Worker can otherwise block removePackage().
  read.close = () => opened.close();
  return read;
}

// Adapter 0.3 name, kept for callers that pass a manifest digest positionally.
export const cacheReader = (cacheName, manifestSha256, storage) => installationReader(cacheName, { manifestSha256, storage });
