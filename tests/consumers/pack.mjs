// LLVM-08 release probes use the extracted pack's own driver, compiler and WASI
// runner together. A local checkout may already target the next adapter version.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function option(argv, name, fallback = null) {
  const i = argv.indexOf(name);
  if (i < 0) return fallback;
  if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`missing value for ${name}`);
  return argv[i + 1];
}

export async function openConsumerPack(dir, expectedSha256) {
  const read = (path) => readFileSync(join(dir, path));
  const url = (path) => pathToFileURL(join(dir, path)).href;
  const bytes = read('manifest.json');
  const manifestSha256 = sha256(bytes);
  if (expectedSha256 != null && expectedSha256 !== manifestSha256) throw new Error('manifest.json does not match the pin');
  const manifest = JSON.parse(bytes);
  if (!manifest.targets?.['wasm32-wasi-console']) throw new Error('pack needs wasm32-wasi-console');
  const file = 'crispllvm-adapter.js';
  const entry = manifest.files.find((f) => f.path === file);
  const bundle = read(file);
  if (!entry || entry.bytes !== bundle.length || sha256(bundle) !== entry.sha256) {
    throw new Error(`${file} does not match the manifest`);
  }
  const adapterUrl = url(file);
  const adapter = await import(adapterUrl);
  if (adapter.ADAPTER_VERSION !== manifest.adapter) throw new Error('adapter version mismatch');
  const tc = await adapter.loadPackage(manifest, {
    readBytes: (path) => new Uint8Array(read(path)),
    importFactory: (path) => import(url(path)),
  });
  return { manifest, manifestSha256, adapterUrl, tc, buildProject: adapter.buildProject, runWasiConsole: adapter.runWasiConsole };
}

// Keep a looping guest from blocking the rest of the corpus. Both consumers
// compare byte strings so high-bit characters must survive output collection.
export function runLimited(adapterUrl, bytes, ms = 20_000, stdin = undefined) {
  return new Promise((resolve) => {
    const worker = new Worker(`
      const { parentPort, workerData } = require('node:worker_threads');
      import(workerData.adapterUrl)
        .then(({ runWasiConsole }) => runWasiConsole(workerData.bytes, { stdoutEncoding: 'latin1', stdin: workerData.stdin }))
        .then((result) => parentPort.postMessage(result));
    `, { eval: true, workerData: { adapterUrl, bytes, stdin } });
    const finish = (result) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ timeout: true }), ms);
    worker.once('message', finish);
    worker.once('error', (e) => finish({ error: e.message }));
    worker.once('exit', (code) => {
      clearTimeout(timer);
      resolve({ error: `runner exited without a result (code ${code})` });
    });
  });
}
