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
  const verifyNavigation = () => verifyReports(tmp, { ...manifest, navigation: {} }, pin);
  assert.throws(verifyNavigation, /node.json: missing navigation/);
  const navigation = { pass: true, checks: Array.from({ length: 21 }, () => ({ pass: true })),
    samples: { hover: { peakBytes: 1, astBytes: 2 }, definition: { peakBytes: 1, astBytes: 3 }, build: { peakBytes: 1 } } };
  write('node.json', { ...node, navigation });
  assert.throws(verifyNavigation, /bundle-chromium/);
  for (const name of ['chromium', 'firefox', 'webkit']) {
    const file = `bundle-${name}.json`;
    const browser = JSON.parse(readFileSync(join(tmp, file)));
    write(file, { ...browser, navigation: { ...navigation, offline: true } });
  }
  verifyNavigation();
  write('node.json', node);
  const buffered = { mode: 'buffered', maxBytes: 1 << 20 };
  const verifyInput = () => verifyReports(tmp, { ...manifest,
    targets: { 'wasm32-wasi-console': { stdin: buffered } } }, pin);
  assert.throws(verifyInput, /node.json:.*stdin/);
  const stdin = { pass: true, bytes: 42, sha256: sha256('read'),
    checks: ['utf8', 'binary', 'empty', 'default', 'type', 'limit'].map(name => ({ name, pass: true })) };
  write('node.json', { ...node, stdin });
  assert.throws(verifyInput, /node.json:.*stdin/);
  write('node.json', { ...node, stdin, native: { ...node.native, artifacts: { stdin: stdin.sha256 } } });
  assert.throws(verifyInput, /node.json:.*stdin/);
  write('node.json', { ...node, stdin, native: { artifacts: { stdin: stdin.sha256 },
    checks: [{ pass: true, native: stdin.sha256, wasmHosted: stdin.sha256 }] } });
  for (const name of ['chromium', 'firefox', 'webkit']) {
    const file = `bundle-${name}.json`;
    const browser = JSON.parse(readFileSync(join(tmp, file)));
    for (const change of [{ offline: false }, { sha256: sha256('wrong') }, { bytes: 1 },
      { checks: Array(6).fill(stdin.checks[0]) }, { checks: stdin.checks.slice(1) }]) {
      write(file, { ...browser, stdin: { ...stdin, offline: true, ...change } });
      assert.throws(verifyInput, new RegExp(file + ':.*stdin'));
    }
    write(file, { ...browser, stdin: { ...stdin, offline: true } });
  }
  verifyInput();
  write('node.json', node);
  // A pack advertising libc++ needs native output, binary identity and
  // offline evidence for precisely the same program on each browser.
  const withLibrary = { ...manifest, targets: { 'wasm32-wasi-console': { libcxx: {} } } };
  const verifyLibrary = () => verifyReports(tmp, withLibrary, pin);
  assert.throws(verifyLibrary, /libc\+\+/);
  const libcxx = { pass: true, hostCompiler: 'test', checks: [], measurements: {} };
  for (const opt of ['-O0', '-O2']) {
    const m = libcxx.measurements[opt] = {};
    for (const label of ['original', 'header-edited']) {
      const sha = sha256(label + opt);
      m[label] = { peakMemoryBytes: 1, artifactBytes: 1, sha256: sha };
      libcxx.checks.push({ pass: true, host: {}, name: `libc++ ${label} ${opt} stdout` },
        { pass: true, native: sha, hosted: sha });
    }
  }
  write('node.json', { ...node, libcxx });
  assert.throws(verifyLibrary, /bundle-chromium/);
  for (const name of ['chromium', 'firefox', 'webkit']) {
    const file = `bundle-${name}.json`;
    const browser = JSON.parse(readFileSync(join(tmp, file)));
    browser.libcxx = { pass: true, exitCode: 42, offline: true, sha256: sha256('original-O0') };
    write(file, browser);
  }
  verifyLibrary();
  const chrome = JSON.parse(readFileSync(join(tmp, 'bundle-chromium.json')));
  chrome.libcxx.sha256 = sha256('header-edited-O0');
  write('bundle-chromium.json', chrome);
  assert.throws(verifyLibrary, /bundle-chromium/);
  write('node.json', { ...node, native: null });
  assert.throws(verify, /node.json/);
  write('node.json', node);
  const bundle = JSON.parse(readFileSync(join(tmp, 'bundle-webkit.json')));
  for (const invalid of [{ pass: false }, { suite: 'lifecycle' }, { package: { ...pkg, manifestSha256: 'stale' } }]) {
    write('bundle-webkit.json', { ...bundle, ...invalid });
    assert.throws(verify, /bundle-webkit/);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
await import('./consumers/releases.test.mjs');
console.log('release checks: ok');
