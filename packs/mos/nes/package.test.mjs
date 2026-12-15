import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digest, stageCandidate, verifyCandidate } from './package.mjs';
import { runtimeMembers, target } from './compiler.mjs';

const { compiler, sdk } = JSON.parse(readFileSync(new URL('./inputs.json', import.meta.url)));
const input = (p) => Buffer.from(p === 'mos-wasm/revision.txt' ? compiler.commit : 'test ' + p);

function temp(t) {
  const path = mkdtempSync(join(tmpdir(), 'mos-nes-package-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return join(path, 'candidate');
}

test('NES pack stages exact reproducible inventory with separate licenses and no Eater/W65C02 artifacts', (t) => {
  const dir = temp(t);
  const { manifest, pin, inventory, sumsText, sums } = stageCandidate(dir, input);
  assert.equal(stageCandidate(temp(t), input).sumsText, sumsText);
  assert.equal(verifyCandidate(dir).pin, pin);
  assert.equal(pin, inventory.manifestSha256);
  assert.equal(pin, digest(readFileSync(join(dir, 'pack/manifest.json'))));
  assert.deepEqual(Object.keys(manifest.targets), [target]);
  assert.equal(manifest.targets[target].cpu, 'mos6502');
  assert.equal(manifest.targets[target].image.format, 'ines2');

  const entries = new Map(manifest.files.map((f) => [f.path, f]));
  assert.equal(entries.size, manifest.files.length);
  assert.equal(manifest.files.reduce((n, f) => n + f.bytes, 0), inventory.installedBytes);
  assert.ok(manifest.files.every((f) => f.license && f.inventory && f.sha256 === sums.get('pack/' + f.path)));
  for (const name of runtimeMembers(sdk)) {
    const entry = entries.get('runtime/' + target + '/' + name);
    assert.ok(entry, 'missing runtime entry ' + name);
    assert.equal(entry.component, 'llvm-mos-sdk-nes');
    assert.doesNotMatch(name, /eater|halt\.S/i);
  }
  assert.match(readFileSync(join(dir, 'pack/notices/NOTICE'), 'utf8'), /Groepaz\/Hitmen/);
  assert.match(readFileSync(join(dir, 'client/packs/mos/nes/profile.mjs'), 'utf8'), new RegExp(pin));
});

test('NES single-file adapter imports cleanly and validates pins, paths and NROM geometry', async (t) => {
  const dir = temp(t);
  const { pin } = stageCandidate(dir, input);
  const code = readFileSync(join(dir, 'pack/crispllvm-adapter.js'));
  const adapter = await import('data:text/javascript;base64,' + code.toString('base64'));
  assert.deepEqual(Object.keys(adapter), ['createCompiler', 'inspectPackage', 'installPackage', 'removePackage']);

  const where = { manifestSha256: pin, cacheName: 'test-nes' };
  assert.throws(() => adapter.createCompiler({ ...where, storage: 'cache' }), /pinned/);
  assert.throws(() => adapter.createCompiler({ ...where, manifestSha256: '' }), /pinned/);
  const handle = adapter.createCompiler(where);
  await assert.rejects(handle.compile({ 'bad.o': '' }), /invalid source path/);
  await assert.rejects(handle.compile({ 'main.c': 'int main(void){return 0;}' }, { prgRomKiB: 64 }), /PRG-ROM size 64/);
  await assert.rejects(handle.compile({ 'main.c': 'int main(void){return 0;}' }, { chrRomKiB: 16 }), /CHR-ROM size 16/);
  handle.dispose();
  await assert.rejects(handle.compile({ 'x.c': '' }), /stopped/);
});

test('NES pack verifier rejects tampered or extra files', (t) => {
  const dir = temp(t);
  stageCandidate(dir, input);
  const targetFile = join(dir, 'pack/crispllvm-adapter.js');
  const orig = readFileSync(targetFile);
  writeFileSync(targetFile, 'tampered');
  assert.throws(() => verifyCandidate(dir), /changed package file/);
  writeFileSync(targetFile, orig);
  writeFileSync(join(dir, 'pack/extra.nes'), 'extra');
  assert.throws(() => verifyCandidate(dir), /unexpected package members/);
});
