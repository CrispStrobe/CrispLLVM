#!/usr/bin/env node
// Deterministic pack assembler for the optional AArch64 + i386 browser Wasm pack.
// Usage:
//   node packs/aarch64-i386/package.mjs --wasm-dir <dir> --runtime-root <dir> --out <dir>
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TARGETS } from './compiler.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const pkgMeta = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const inputsLock = JSON.parse(readFileSync(join(ROOT, 'lock/inputs.json'), 'utf8'));

export function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function walkFiles(dir, rel = '') {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const r = rel ? `${rel}/${name}` : name;
    if (statSync(full).isDirectory()) out.push(...walkFiles(full, r));
    else out.push({ full, rel: r });
  }
  return out;
}

export function assemblePack({ wasmDir, runtimeRoot, outDir, version = pkgMeta.version }) {
  const srcWasm = resolve(wasmDir);
  const srcRuntime = resolve(runtimeRoot);
  const dst = resolve(outDir);
  mkdirSync(dst, { recursive: true });

  const entries = [];
  const addFile = (relPath, bytes) => {
    assert.ok(bytes.byteLength > 0, `empty pack member: ${relPath}`);
    const outPath = join(dst, relPath);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, bytes);
    entries.push({ path: relPath, bytes: bytes.byteLength, sha256: digest(bytes) });
  };

  for (const name of ['clang.mjs', 'clang.wasm', 'lld.mjs', 'lld.wasm']) {
    addFile(name, readFileSync(join(srcWasm, name)));
  }
  for (const f of walkFiles(join(srcWasm, 'resource'))) {
    addFile(`resource/${f.rel}`, readFileSync(f.full));
  }
  for (const target of Object.keys(TARGETS).sort()) {
    for (const f of walkFiles(join(srcRuntime, target))) {
      addFile(`runtime/${target}/${f.rel}`, readFileSync(f.full));
    }
  }
  for (const f of walkFiles(join(srcWasm, 'notices'))) {
    addFile(`notices/${f.rel}`, readFileSync(f.full));
  }
  addFile('notices/CrispLLVM-LICENSE', readFileSync(join(ROOT, 'LICENSE')));

  entries.sort((a, b) => a.path.localeCompare(b.path));
  const manifest = {
    schema: 'crispllvm-package/1',
    name: pkgMeta.name,
    version,
    license: pkgMeta.license,
    inputs: {
      llvm: {
        release: inputsLock.sources['llvm-project'].release,
        commit: inputsLock.sources['llvm-project'].commit,
      },
    },
    host: {
      clang: { js: 'clang.mjs', wasm: 'clang.wasm' },
      lld: { js: 'lld.mjs', wasm: 'lld.wasm' },
    },
    targets: Object.fromEntries(Object.entries(TARGETS).map(([id, spec]) => [
      id, { board: spec.board, llvmTarget: spec.llvmTarget, output: 'elf' },
    ])),
    files: entries,
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  writeFileSync(join(dst, 'manifest.json'), manifestBytes);
  const manifestSha256 = digest(manifestBytes);
  return { manifest, manifestSha256, fileCount: entries.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
  const wasmDir = opt('--wasm-dir');
  const runtimeRoot = opt('--runtime-root');
  const outDir = opt('--out');
  const version = opt('--version') || pkgMeta.version;
  if (!wasmDir || !runtimeRoot || !outDir) {
    console.error('usage: node packs/aarch64-i386/package.mjs --wasm-dir <dir> --runtime-root <dir> --out <dir> [--version <semver>]');
    process.exit(2);
  }
  const res = assemblePack({ wasmDir, runtimeRoot, outDir, version });
  console.log(`Assembled ${pkgMeta.name} ${version}: ${res.fileCount} files, manifestSha256=${res.manifestSha256}`);
}
