import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundledWorker, digest, stageCandidate, verifyCandidate } from './package.mjs';
import { runtimeMembers, target } from './compiler.mjs';

// Small stand-ins only for packaging tests. The offline gate uses the two
// independently reproduced tool trees and the complete native qualification.
const { compiler, oracle, builtins } = JSON.parse(readFileSync(new URL('./inputs.json', import.meta.url)));
const stub = path => Buffer.from('test ' + path);
const native = { schema: 'crispllvm-z80-native/2', pass: true, projectMatches: 12,
  version: compiler.commit, oracle: oracle.sha256,
  runtimeHashes: Object.fromEntries(runtimeMembers.map(p => [p, digest(stub('.cache/z80-runtime/' + p))])) };
function input(path) {
  if (path === '.cache/z80-reference.json') return Buffer.from(JSON.stringify(native));
  if (path === 'z80-wasm/revision.txt') return Buffer.from(compiler.commit);
  return stub(path);
}
function temp(t) {
  const path = mkdtempSync(join(tmpdir(), 'z80-package-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return join(path, 'candidate');
}

test('the same five runtime members and tool inputs yield the same package and separate notices', t => {
  const dir = temp(t);
  const { manifest, pin, inventory, sums } = stageCandidate(dir, input);
  assert.deepEqual(stageCandidate(temp(t), input).sums, sums);
  verifyCandidate(dir, sums);
  assert.equal(pin, inventory.manifestSha256);
  assert.equal(pin, digest(readFileSync(join(dir, 'pack/manifest.json'))));
  assert.equal(manifest.inputs.llvm.commit, compiler.commit);
  assert.deepEqual(Object.keys(manifest.targets), [target]);
  assert.deepEqual(manifest.targets.z80.profiles, ['bench', 'cpm']);
  const entries = new Map(manifest.files.map(f => [f.path, f]));
  assert.equal(entries.size, manifest.files.length);
  assert.equal(entries.size, 18);
  assert.equal(manifest.files.reduce((n, f) => n + f.bytes, 0), inventory.installedBytes);
  for (const { path, embeds, component, license, sha256 } of manifest.files) {
    assert.equal(sha256, sums.get('pack/' + path));
    for (const key of embeds ?? []) {
      const host = manifest.licenses.compilerHostComponents[key];
      assert.equal(entries.get(host.notice).license, host.license);
    }
    if (component) {
      const runtime = manifest.licenses.targetRuntimeComponents[component];
      assert.equal(license, runtime.license);
      assert.equal(entries.get(runtime.notice).license, license);
    }
  }
  assert.deepEqual([...entries.keys()].filter(p => p.startsWith('runtime/')), runtimeMembers.map(p => 'runtime/z80/' + p));
  assert.equal(entries.get('runtime/z80/helpers.a').license, builtins.selected);
  assert.ok(entries.has('notices/LLVM-Z80-NOTICE'));
  for (const path of sums.keys()) assert.doesNotMatch(path, /\.(bin|elf|rom|com|xz|c|h)$/i);
  assert.match(readFileSync(join(dir, 'client/packs/z80/profile.mjs'), 'utf8'), new RegExp(pin));
});

test('bundled Worker parses independently and adapter requires a pinned installation and explicit profile', async t => {
  const dir = temp(t);
  const { pin } = stageCandidate(dir, input);
  const asModule = code => import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
  const worker = bundledWorker();
  assert.doesNotMatch(worker, /^import /m);
  await asModule('const self = {};\n' + worker);
  const adapter = await asModule(readFileSync(join(dir, 'pack/crispllvm-adapter.js')));
  assert.deepEqual(Object.keys(adapter), ['createCompiler', 'inspectPackage', 'installPackage', 'removePackage']);
  assert.throws(() => adapter.createCompiler({ cacheName: 'test' }), /pinned/);
  const handle = adapter.createCompiler({ manifestSha256: pin, cacheName: 'test' });
  await assert.rejects(handle.compile({ 'bad.c': '' }), /profile/);
  handle.dispose();
  await assert.rejects(handle.compile({ 'x.c': '' }, { profile: 'bench' }), /stopped/);
});

test('reject stale native results, substituted runtime and incorrect tool revision', t => {
  const bad = (path, value) => () => stageCandidate(temp(t), p => p === path ? Buffer.from(value) : input(p));
  assert.throws(bad('.cache/z80-reference.json', JSON.stringify({ ...native, projectMatches: 6 })), /qualification/);
  assert.throws(bad('.cache/z80-runtime/helpers.a', 'replacement'), /runtime differs/);
  assert.throws(bad('z80-wasm/revision.txt', 'wrong'), /revision/);
  assert.throws(bad('z80-wasm/lld.wasm', ''), /empty/);
});

test('reject changed, extra, linked or missing members, even if the checksum list changes', t => {
  const dir = temp(t);
  const { sums } = stageCandidate(dir, input);
  for (const file of ['pack/clang.wasm', 'pack/manifest.json', 'pack/crispllvm-adapter.js',
    'client/packs/z80/profile.mjs', 'pack/notices/LLVM-Z80-NOTICE', 'inventory.json', 'SHA256SUMS']) {
    const path = join(dir, file);
    const original = readFileSync(path);
    writeFileSync(path, 'changed');
    assert.throws(() => verifyCandidate(dir, sums), /changed member/);
    writeFileSync(path, original);
  }
  const extra = join(dir, 'pack/firmware.bin');
  writeFileSync(extra, 'extra');
  assert.throws(() => verifyCandidate(dir, sums), /unexpected/);
  rmSync(extra);
  symlinkSync('LICENSE', extra);
  assert.throws(() => verifyCandidate(dir, sums), /non-file member/);
  rmSync(extra);
  rmSync(join(dir, 'pack/notices/NOTICE'));
  assert.throws(() => verifyCandidate(dir, sums), /missing package/);
});
