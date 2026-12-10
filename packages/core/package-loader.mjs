// Load a CrispLLVM package through its manifest. Every byte used is checked
// against the manifest's length and SHA-256 before it reaches the compiler;
// a missing, truncated or changed member is a PackageError, never a fallback.
import { Toolchain, sha256Hex } from './llvm-core.mjs';

export class PackageError extends Error {
  constructor(message, file) { super(message); this.name = 'PackageError'; this.file = file; }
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
  return Toolchain.load({ clangFactory: clangNs.default, lldFactory: lldNs.default, clangWasm, lldWasm, resourceFiles, runtimeFiles });
}
