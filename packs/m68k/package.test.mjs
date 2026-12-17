import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digest, runtimeMembers, stageCandidate, verifyCandidate } from './package.mjs';
import { target } from './compiler.mjs';

const input = (p) => Buffer.from('mock ' + p);

function temp(t) {
  const path = mkdtempSync(join(tmpdir(), 'm68k-package-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return join(path, 'candidate');
}

test('AMIGA-06 M68k pack stages exact reproducible inventory with crt0, original mul/divmod, and 22 compiler-rt builtins', (t) => {
  const dir = temp(t);
  const { manifest, pin, inventory, sumsText, sums } = stageCandidate(dir, input);
  assert.equal(stageCandidate(temp(t), input).sumsText, sumsText);
  assert.equal(verifyCandidate(dir).pin, pin);
  assert.equal(pin, inventory.manifestSha256);
  assert.equal(pin, digest(readFileSync(join(dir, 'pack/manifest.json'))));
  assert.deepEqual(Object.keys(manifest.targets), [target]);
  assert.equal(manifest.targets[target].cpu, 'M68000');
  assert.equal(manifest.targets[target].endian, 'big');

  const entries = new Map(manifest.files.map((f) => [f.path, f]));
  assert.equal(entries.size, manifest.files.length);
  assert.equal(runtimeMembers().length, 25); // crt0.o + mulsi3.o + divmodsi3.o + 22 compiler-rt builtins
  for (const name of runtimeMembers()) {
    const e = entries.get('runtime/' + target + '/' + name);
    assert.ok(e, 'missing M68k runtime entry ' + name);
    assert.equal(
      e.component,
      (name === 'crt0.o' || name === 'builtins/mulsi3.o' || name === 'builtins/divmodsi3.o')
        ? 'crispllvm-m68k-crt0'
        : 'llvm-compiler-rt-m68k',
    );
  }
  assert.ok(manifest.files.every((f) => f.license && f.inventory && f.sha256 === sums.get('pack/' + f.path)));
  assert.match(readFileSync(join(dir, 'client/packs/m68k/profile.mjs'), 'utf8'), new RegExp(pin));
});

test('AMIGA-06 M68k single-file adapter imports cleanly and validates pins, paths and even loadAddress', async (t) => {
  const dir = temp(t);
  const { pin } = stageCandidate(dir, input);
  const code = readFileSync(join(dir, 'pack/crispllvm-adapter.js'));
  const adapter = await import('data:text/javascript;base64,' + code.toString('base64'));
  assert.deepEqual(Object.keys(adapter), ['createCompiler', 'inspectPackage', 'installPackage', 'removePackage']);

  const where = { manifestSha256: pin, cacheName: 'test-m68k' };
  assert.throws(() => adapter.createCompiler({ ...where, storage: 'cache' }), /pinned/);
  const handle = adapter.createCompiler(where);
  await assert.rejects(handle.compile({ 'bad.o': '' }), /invalid source path/);
  await assert.rejects(handle.compile({ 'main.c': 'int main(void){return 0;}' }, { loadAddress: 0x1001 }), /even address/);
  handle.dispose();
  await assert.rejects(handle.compile({ 'x.c': '' }), /stopped/);
});

test('AMIGA-06 M68k pack verifier rejects tampered or extra files', (t) => {
  const dir = temp(t);
  stageCandidate(dir, input);
  const adapterPath = join(dir, 'pack/crispllvm-adapter.js');
  const orig = readFileSync(adapterPath);
  writeFileSync(adapterPath, 'tampered');
  assert.throws(() => verifyCandidate(dir), /changed package file/);
  writeFileSync(adapterPath, orig);
  writeFileSync(join(dir, 'pack/kickstart.rom'), 'unauthorized');
  assert.throws(() => verifyCandidate(dir), /unexpected package members/);
});
