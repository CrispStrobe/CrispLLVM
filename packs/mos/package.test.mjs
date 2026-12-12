import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digest, stageCandidate, verifyCandidate } from './package.mjs';
import { runtimeMembers, target } from './compiler.mjs';

const { compiler, sdk } = JSON.parse(readFileSync(new URL('./inputs.json', import.meta.url)));
// Tiny deterministic stand-ins exercise the inventory in isolation. Only the
// separate three-browser gate uses the distributable Clang, LLD and SDK.
const input = p => Buffer.from(p === 'mos-wasm/revision.txt' ? compiler.commit : 'test ' + p);
function temp(t) {
  const path = mkdtempSync(join(tmpdir(), 'mos-package-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return join(path, 'candidate');
}

test('exact pack inventory, separate licenses and reproducible checksums', t => {
  const dir = temp(t);
  const { manifest, pin, inventory, sumsText, sums } = stageCandidate(dir, input);
  assert.equal(stageCandidate(temp(t), input).sumsText, sumsText);
  assert.equal(verifyCandidate(dir).pin, pin);
  assert.equal(pin, inventory.manifestSha256);
  assert.equal(pin, digest(readFileSync(join(dir, 'pack/manifest.json'))));
  assert.equal(manifest.inputs.llvm.commit, compiler.commit);
  assert.equal(manifest.inputs.sdk.commit, sdk.commit);
  assert.deepEqual(Object.keys(manifest.targets), [target]);
  const entries = new Map(manifest.files.map(f => [f.path, f]));
  assert.equal(entries.size, manifest.files.length);
  assert.equal(entries.size, 48);
  assert.equal(manifest.files.reduce((n, f) => n + f.bytes, 0), inventory.installedBytes);
  assert.ok(manifest.files.every(f => f.license && f.inventory && f.sha256 === sums.get('pack/' + f.path)));
  for (const { path, embeds, component, license } of manifest.files) {
    for (const key of embeds ?? []) {
      const host = manifest.licenses.compilerHostComponents[key];
      assert.equal(entries.get(host.notice).license, host.license);
    }
    if (component) {
      const runtime = manifest.licenses.targetRuntimeComponents[component];
      assert.equal(license, runtime.license);
      assert.equal(entries.get(runtime.notice).license, license);
    }
    assert.doesNotMatch(path, /(?:\.bin|\.elf|\.rom|\.c|\.h|\.xz)$/);
  }
  const prefix = 'runtime/' + target + '/';
  for (const name of runtimeMembers(sdk)) {
    assert.equal(entries.get(prefix + name).component, name === 'halt.S.o' ? 'crispllvm-halt' : 'llvm-mos-sdk');
  }
  assert.match(readFileSync(join(dir, 'pack/notices/NOTICE'), 'utf8'), /Rhys Weatherley/);
  assert.match(readFileSync(join(dir, 'client/packs/mos/profile.mjs'), 'utf8'), new RegExp(pin));
});

test('single-file adapter loads independently and requires a valid installation pin', async t => {
  const dir = temp(t);
  const { pin } = stageCandidate(dir, input);
  const code = readFileSync(join(dir, 'pack/crispllvm-adapter.js'));
  const adapter = await import('data:text/javascript;base64,' + code.toString('base64'));
  assert.deepEqual(Object.keys(adapter), ['createCompiler', 'inspectPackage', 'installPackage', 'removePackage']);
  const where = { manifestSha256: pin, cacheName: 'test' };
  assert.throws(() => adapter.createCompiler({ ...where, storage: 'cache' }), /pinned/);
  assert.throws(() => adapter.createCompiler({ ...where, manifestSha256: '' }), /pinned/);
  assert.throws(() => adapter.createCompiler(where, { limits: { timeLimitMs: 0 } }), /timeout/);
  const handle = adapter.createCompiler(where);
  await assert.rejects(handle.compile({ 'bad.o': '' }), /invalid source path/);
  handle.dispose();
  await assert.rejects(handle.compile({ 'x.c': '' }), /stopped/);
});

test('reject unpinned, missing, changed and additional package members', t => {
  assert.throws(() => stageCandidate(temp(t), () => Buffer.from('different')), /strictly equal/);
  assert.throws(() => stageCandidate(temp(t), p => p === 'mos-wasm/lld.wasm' ? Buffer.alloc(0) : input(p)), /empty/);
  const dir = temp(t);
  stageCandidate(dir, input);
  for (const file of ['pack/clang.wasm', 'pack/manifest.json', 'pack/crispllvm-adapter.js',
    'client/packs/mos/profile.mjs', 'pack/notices/SDK-LICENSE', 'inventory.json', 'SHA256SUMS']) {
    const path = join(dir, file);
    const original = readFileSync(path);
    writeFileSync(path, 'changed');
    assert.throws(() => verifyCandidate(dir), /changed package file/);
    writeFileSync(path, original);
  }
  const extra = join(dir, 'pack/firmware.bin');
  writeFileSync(extra, 'extra');
  assert.throws(() => verifyCandidate(dir), /unexpected package members/);
  rmSync(extra);
  symlinkSync('LICENSE', extra);
  assert.throws(() => verifyCandidate(dir), /non-file member/);
  rmSync(extra);
  rmSync(join(dir, 'pack/notices/NOTICE'));
  assert.throws(() => verifyCandidate(dir), /ENOENT/);
});
