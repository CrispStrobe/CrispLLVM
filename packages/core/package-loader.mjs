// Load a CrispLLVM package through its manifest. Every byte used is checked
// against the manifest's length and SHA-256 before it reaches the compiler;
// a missing, truncated or changed member is a PackageError, never a fallback.
import { Toolchain, sha256Hex } from './llvm-core.mjs';

export class PackageError extends Error {
  constructor(message, file) { super(message); this.name = 'PackageError'; this.file = file; }
}

// Decode on first use in this Worker, after the compressed member's integrity
// check. Bound expansion and validate every path before writing to MEMFS.
export async function decodeLibcxxHeaders(compressed, info) {
  const { encodedBytes, headerCount, headerBytes } = info;
  if (info.headers !== 'gzip-json-v1' || !Number.isSafeInteger(encodedBytes) ||
      encodedBytes < 1 || encodedBytes > 32 * 1024 * 1024) throw new PackageError('invalid libc++ header envelope');
  const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const buf = new Uint8Array(encodedBytes);
  let i = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.length > encodedBytes - i) {
      await reader.cancel();
      throw new PackageError('oversized libc++ header envelope');
    }
    buf.set(value, i);
    i += value.length;
  }
  if (i !== encodedBytes) throw new PackageError('truncated libc++ header envelope');
  const entries = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf));
  const headers = new Map();
  const encoder = new TextEncoder();
  let size = 0;
  if (!Array.isArray(entries) || entries.length !== headerCount) throw new PackageError('incorrect libc++ header count');
  for (const row of entries) {
    if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string' || typeof row[1] !== 'string' ||
        !row[0].split('/').every((name) => /^[A-Za-z0-9_+.-]+$/.test(name) && name !== '.' && name !== '..') ||
        headers.has(row[0])) throw new PackageError('invalid libc++ header entry');
    const bytes = encoder.encode(row[1]);
    headers.set(row[0], bytes);
    size += bytes.length;
  }
  if (size !== headerBytes || ['__config_site', 'vector', 'string', 'algorithm'].some((p) => !headers.has(p))) {
    throw new PackageError('incomplete libc++ headers');
  }
  return headers;
}

// readBytes(path) -> Uint8Array; importFactory(path, verifiedBytes) -> module namespace
export async function loadPackage(manifest, { readBytes, importFactory, onStage = () => {} }) {
  if (manifest.schema !== 'crispllvm-package/1') throw new PackageError(`unsupported manifest schema ${manifest.schema}`);
  const byPath = new Map(manifest.files.map((f) => [f.path, f]));
  const verified = async (path) => {
    const entry = byPath.get(path);
    if (!entry) throw new PackageError(`${path} is not a manifest member`, path);
    let bytes;
    try { bytes = await readBytes(path); } catch (e) { throw new PackageError(`${path}: unreadable: ${e.message}`, path); }
    if (bytes.byteLength !== entry.bytes) throw new PackageError(`${path}: ${bytes.byteLength} bytes, manifest says ${entry.bytes}`, path);
    const digest = await sha256Hex(bytes);
    if (digest !== entry.sha256) throw new PackageError(`${path}: sha256 mismatch`, path);
    return bytes;
  };
  // Settle every read before reporting a failure: abandoning in-flight reads and
  // then terminating the Worker can leave a storage connection open (WebKit).
  const settled = async (promises) => {
    const results = await Promise.allSettled(promises);
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
    return results.map((r) => r.value);
  };
  const host = manifest.host;
  const [clangJs, lldJs, clangWasm, lldWasm] = await settled(
    [host.clang.js, host.lld.js, host.clang.wasm, host.lld.wasm].map(verified));
  const resourceFiles = {};
  const runtimeFiles = {};
  await settled(manifest.files
    .filter((f) => f.path.startsWith('runtime/'))
    .map(async (f) => { runtimeFiles[f.path.slice('runtime/'.length)] = await verified(f.path); }));
  await settled(manifest.files
    .filter((f) => f.path.startsWith('resource/'))
    .map(async (f) => { resourceFiles[f.path.slice('resource/'.length)] = await verified(f.path); }));
  onStage('import-factories');
  const [clangNs, lldNs] = await Promise.all([
    importFactory(host.clang.js, clangJs), importFactory(host.lld.js, lldJs)]);
  onStage('compile-modules');
  const tc = await Toolchain.load({ clangFactory: clangNs.default, lldFactory: lldNs.default, clangWasm, lldWasm, resourceFiles, runtimeFiles });
  const info = manifest.targets?.['wasm32-wasi-console']?.libcxx;
  if (info) {
    const base = 'wasm32-wasi-console/libcxx/';
    for (const name of ['headers.bin', 'lib/libc++.a', 'lib/libc++abi.a']) {
      if (!runtimeFiles[base + name]?.length) throw new PackageError(`missing libc++ member: ${name}`, 'runtime/' + base + name);
    }
    let headers;
    tc.libcxxHeaders = () => (headers ??= decodeLibcxxHeaders(runtimeFiles[base + 'headers.bin'], info));
  }
  return tc;
}
