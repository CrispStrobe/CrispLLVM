import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadLock } from '../../scripts/inputs.mjs';
import { stageEsp32, digest } from './package.mjs';
import { checkReference, compareEsp32 } from './compare.mjs';
import { loadSimulator } from './esp32.mjs';

const { compiler } = loadLock(new URL('./inputs.json', import.meta.url));
// An empty module with a custom section exercises staging without executing tools.
function fixture(path) {
  if (path.endsWith('revision.txt')) return Buffer.from(compiler.commit + '\n');
  if (path.endsWith('.wasm')) {
    const note = Buffer.from(compiler.repository + ' ' + compiler.commit);
    assert.ok(note.length < 126);
    return Buffer.concat([Buffer.from([0,97,115,109,1,0,0,0,0,note.length + 1,0]), note]);
  }
  return Buffer.from('fixture: ' + path);
}

test('the explicit payload and adapter reproduce in clean directories', t => {
  const dir = mkdtempSync(join(tmpdir(), 'xtensa-pack-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dest = join(dir, 'a');
  const a = stageEsp32(dest, fixture);
  assert.deepEqual(stageEsp32(join(dir, 'b'), fixture), a);
  assert.equal(a.manifestSha256, digest(readFileSync(join(dest, 'manifest.json'))));
  assert.deepEqual(Object.keys(a.manifest.targets), ['xtensa']);
  assert.equal(a.manifest.targets.xtensa.compiler, compiler.commit);
  const files = a.manifest.files;
  assert.equal(files.length, 15);
  assert.deepEqual(files.filter(f => f.inventory === 'target-runtime').map(f => f.path),
    ['runtime/xtensa/boot.s', 'runtime/xtensa/esp32.ld']);
  for (const f of files) {
    const bytes = readFileSync(join(dest, f.path));
    assert.equal(bytes.length, f.bytes);
    assert.equal(digest(bytes), f.sha256);
    assert.ok(f.license);
  }
  assert.throws(() => stageEsp32(dest, fixture), /EEXIST/);
});

for (const [path, pattern] of [['revision.txt', /revision/], ['clang.wasm', /unversioned clang/],
  ['lld.wasm', /unversioned lld/], ['notices/LLD-LICENSE.TXT', /empty member/]]) {
  test('refuse a damaged ' + path, t => {
    const dir = mkdtempSync(join(tmpdir(), 'xtensa-bad-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    assert.throws(() => stageEsp32(join(dir, 'bad'),
      p => p === 'xtensa-wasm/' + path ? Buffer.alloc(0) : fixture(p)), pattern);
  });
}

test('compare CPU-visible bytes and execution against the exact six-case oracle', async () => {
  const ref = loadLock('.cache/xtensa-reference/report.json');
  const elf = readFileSync('.cache/xtensa-reference/program.elf');
  checkReference(ref);
  assert.throws(() => checkReference({ ...ref, board: 'wrong' }));
  assert.throws(() => checkReference({ ...ref, cases: ref.cases.slice(1) }));
  const Simulator = await loadSimulator();
  const expected = ref.cases[0];
  assert.equal(compareEsp32(Simulator, elf, expected).sha256, expected.sha256);
  for (const key of ['iramSha256', 'dramSha256', 'symbols', 'relocations', 'uart', 'steps', 'products']) {
    assert.throws(() => compareEsp32(Simulator, elf, { ...expected, [key]: null }), assert.AssertionError, key);
  }
});
