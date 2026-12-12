import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256 } from './pack.mjs';
import { optionalDeployment, optionalRelease, checkOptional } from './optional-pages.mjs';

const index = (...packs) => JSON.stringify({ schema: 'crispllvm-pack-index/1', packs });
for (const family of ['mos', 'z80']) {
  const release = optionalRelease(family);
  const other = optionalRelease(family === 'mos' ? 'z80' : 'mos');
  const entry = { family, version: '0.1.0', tag: family + '-v0.1.0', url: 'packs/' + family + '/0.1.0/',
    manifestSha256: release.pin, files: release.files, bytes: release.bytes };
  const select = text => optionalDeployment(family, text, sha256(text));
  test(family + ' selects the reviewed deployment and rejects stale or ambiguous indexes', () => {
    const text = index(entry);
    assert.deepEqual(select(text), { family, indexSha256: sha256(text), published: '0.1.0' });
    assert.throws(() => optionalDeployment(family, text + '\n', sha256(text)), /differs from deployment/);
    assert.throws(() => select(index()), /empty optional index/);
    assert.throws(() => select(index(entry, entry)), /duplicate release/);
    assert.throws(() => select(text.replaceAll('0.1.0', '0.10.0')), /no reviewed/);
    assert.throws(() => select(text.replace('index/1', 'index/2')));
  });
  test(family + ' rejects the other family at the same version and changed inventory', () => {
    for (const changed of [{ family: other.family }, { url: 'packs/' + other.family + '/0.1.0/' },
      { tag: other.family + '-v0.1.0' }, { manifestSha256: other.pin }, { bytes: entry.bytes - 1 },
      { files: entry.files + 1 }]) {
      assert.throws(() => select(index({ ...entry, ...changed })));
    }
  });
  test(family + ' requires every build and the native image digest', async () => {
    const installation = { name: release.name, files: release.files, installedBytes: release.bytes };
    const evaluate = async () => ({ compiled: [], diagnostics: [] });
    await assert.rejects(checkOptional({ evaluate }, installation, release), assert.AssertionError);
    const changed = { profile: Object.keys(release.images)[0], factor: 7, bytes: [1, 2, 3] };
    await assert.rejects(checkOptional({ evaluate: async () => ({ compiled: [changed] }) }, installation, release),
      /differs from the native image/);
    await assert.rejects(checkOptional({ evaluate }, { ...installation, name: other.name }, release), assert.AssertionError);
  });
}
test('unregistered families and versions cannot supply a pin', () => {
  assert.throws(() => optionalRelease('general'), /unknown optional compiler/);
  assert.throws(() => optionalRelease('mos', '0.2.0'), /no reviewed/);
});
