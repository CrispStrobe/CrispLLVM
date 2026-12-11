// A real browser profile may hold unrelated applications and compiler packs.
// Inspect only our random test database. Never enumerate or clear their stores.
function isolated(install, cacheName, manifestSha256) {
  if (typeof indexedDB.databases !== 'function') throw new Error('Cannot verify cleanup without indexedDB.databases()');
  const exists = async () => (await indexedDB.databases()).some((d) => d.name === cacheName);
  return {
    installPackage: (url, opts) => install.installPackage(url, { ...opts, cacheName, manifestSha256 }),
    async listInstalled(opts) {
      const record = await install.installRecord(cacheName, opts);
      return record ? [record] : [];
    },
    async storageFootprint() {
      if (!(await exists())) return [];
      const db = await new Promise((resolve, reject) => {
        const q = indexedDB.open(cacheName);
        q.onsuccess = () => resolve(q.result);
        q.onerror = () => reject(q.error);
      });
      try {
        const entries = await new Promise((resolve, reject) => {
          const q = db.transaction('entries').objectStore('entries').count();
          q.onsuccess = () => resolve(q.result);
          q.onerror = () => reject(q.error);
        });
        return [{ name: cacheName, entries }];
      } finally { db.close(); }
    },
    removePackage(name, opts) {
      if (name !== cacheName) throw new Error('Unexpected installation name');
      return install.removePackage(name, opts);
    },
  };
}

export async function run({ phase, pkgUrl, pin, cacheName, samples }) {
  const status = document.querySelector('#status');
  const post = async (data) => {
    const response = await fetch(location.href, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data) });
    if (!response.ok) throw new Error('Harness HTTP ' + response.status);
    return response.json();
  };
  const t0 = performance.now();
  let result, install;
  try {
    const { createCompiler } = await import('/adapter/llvm-host.mjs');
    const { runExport } = await import('/adapter/freestanding-runner.mjs');
    const { FIXTURE_FILES, qualify } = await import('/tests/cases.mjs');
    const adapterUrl = new URL('/adapter/', location.href);
    const packageUrl = new URL(pkgUrl);
    const fixture = {};
    for (const file of FIXTURE_FILES) fixture[file] = await (await fetch('/fixtures/two-file/' + file)).text();
    if (phase === 'llvm01') {
      const c = createCompiler({ adapterUrl, packageUrl, manifestSha256: pin });
      try {
        const caps = await c.capabilities();
        result = { readyMs: performance.now() - t0, workerLoadMs: caps.loadMs, package: caps.package,
          ...await qualify({ fixture, compile: (r) => c.compile(r), run: runExport }) };
      } finally { c.dispose(); }
    } else {
      install = await import('/adapter/llvm-install.mjs');
      const { offlinePhase } = await import('/tests/offline.mjs');
      result = await offlinePhase(phase, { ...isolated(install, cacheName, pin), adapterUrl, packageUrl,
        createCompiler: (where) => createCompiler({ ...where, manifestSha256: pin }), fixture, runExport,
        samples, storage: 'indexeddb', harness: (cmd, arg) => post({ cmd, arg }) });
    }
  } catch (error) { result = { pass: false, error: String(error) }; }
  if (install && !result.pass) {
    try { await install.removePackage(cacheName, { storage: 'indexeddb' }); }
    catch (error) { result.cleanupError = String(error); }
  }
  result.totalMs = performance.now() - t0;
  try {
    const { next, pass } = await post({ cmd: 'report', result, userAgent: navigator.userAgent, webdriver: navigator.webdriver });
    if (next) location.replace(next);
    else status.textContent = pass ? 'PASS · Both reports saved.' : 'FAIL · See the report on the host.';
  } catch (error) { status.textContent = 'Could not submit results. ' + error.message; }
}
