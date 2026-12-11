// Compiler-free controls for the two clean builds and release evidence gate.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyReports } from '../scripts/verify-reports.mjs';
import { openConsumerPack, sha256 } from './consumers/pack.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'crispllvm-qualification-'));
try {
  const file = 'crispllvm-adapter.js';
  const payload = 'throw new Error("must not execute")';
  const manifest = { version: '0.3.1', targets: { 'wasm32-wasi-console': {} },
    files: [{ path: file, bytes: payload.length, sha256: sha256(payload) }] };
  const write = (name, obj) => writeFileSync(join(tmp, name), JSON.stringify(obj));
  const a = join(tmp, 'a'), b = join(tmp, 'b');
  for (const dir of ['a', 'b']) {
    mkdirSync(join(tmp, dir));
    write(join(dir, 'manifest.json'), manifest);
    writeFileSync(join(tmp, dir, file), payload);
  }
  const pin = sha256(JSON.stringify(manifest));
  const compare = fileURLToPath(new URL('../scripts/compare-packages.mjs', import.meta.url));
  const compareBuilds = (expected) => {
    const report = join(tmp, 'reproducibility.json');
    const r = spawnSync(process.execPath, [compare, a, b, '--report', report], { encoding: 'utf8' });
    assert.equal(r.status, expected ? 0 : 1, r.stderr);
    const result = JSON.parse(readFileSync(report));
    assert.equal(result.identical, expected);
    return result;
  };
  const good = compareBuilds(true);
  assert.equal(good.manifestSha256, pin);
  await assert.rejects(openConsumerPack(a, '0'.repeat(64)), /does not match the pin/);
  writeFileSync(join(b, file), payload.toUpperCase());
  await assert.rejects(openConsumerPack(b, pin), /does not match the manifest/);
  assert.equal(compareBuilds(false).differing[0].path, file);
  writeFileSync(join(a, file), payload.toUpperCase());
  compareBuilds(false); // even two identical corrupt payloads fail
  for (const dir of [a, b]) writeFileSync(join(dir, file), payload);
  write('b/manifest.json', { ...manifest, version: '0.4.0' });
  assert.equal(compareBuilds(false).differing[0].path, 'manifest.json');
  write('b/manifest.json', manifest);
  write('b/extra', {});
  compareBuilds(false);
  rmSync(join(b, 'extra'));
  rmSync(join(b, file));
  compareBuilds(false);

  const verify = () => verifyReports(tmp, manifest, pin);
  const pkg = { version: manifest.version, manifestSha256: pin };
  const node = { pass: true, package: manifest.version, manifestSha256: pin, native: { checks: [{ pass: true }] } };
  write('node.json', node);
  assert.throws(verify, /reproducibility/);
  write('reproducibility.json', good);
  assert.throws(verify, /llvm01-chromium/);
  for (const name of ['chromium', 'firefox', 'webkit']) {
    for (const suite of ['llvm01', 'lifecycle', 'bundle', 'offline', 'offline-cache']) {
      if (name === 'webkit' && suite === 'offline-cache') continue;
      const cache = suite === 'offline-cache';
      write(`${suite}-${name}.json`, { browser: { name }, suite: cache ? 'offline' : suite,
        storage: cache ? 'cache' : 'indexeddb', pass: true, package: pkg });
    }
  }
  verify();
  write('node.json', { ...node, native: null });
  assert.throws(verify, /node.json/);
  write('node.json', node);
  const bundle = JSON.parse(readFileSync(join(tmp, 'bundle-webkit.json')));
  for (const invalid of [{ pass: false }, { suite: 'lifecycle' }, { package: { ...pkg, manifestSha256: 'stale' } }]) {
    write('bundle-webkit.json', { ...bundle, ...invalid });
    assert.throws(verify, /bundle-webkit/);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
console.log('release checks: ok');
