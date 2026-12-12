import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifyCandidate } from '../packs/mos/package.mjs';
import { checkEvidence } from './mos-release.mjs';

// Use the exact artifacts selected by the release workflow, including the
// three real host results. Every mutation below must block publication.
const dir = process.env.MOS_REPORTS || 'evidence';
const candidate = verifyCandidate(process.env.MOS_CANDIDATE || 'candidate');
const read = file => JSON.parse(readFileSync(join(dir, file + '.json')));
const native = read('mos-reference');
const reports = ['mos-browser', 'mos-browser-firefox', 'mos-browser-webkit'].map(read);

test('all reports describe this package and the same native ROMs', () => {
  checkEvidence(candidate, native, reports);
});
for (const [name, mutate] of Object.entries({
  'duplicate browser': (_, r) => { r[2] = r[0]; },
  'wrong installed manifest': (_, r) => { r[1].record.manifestSha256 = 'x'; },
  'different inventory': (_, r) => { r[0].inventorySha256 = 'x'; },
  'different package': (_, r) => { r[2].checksumsSha256 = 'x'; },
  'missing adapter run': (_, r) => { r[0].bundledAdapter = false; },
  'missing LTO result': (_, r) => { r[1].cases.pop(); },
  'different ROM': (_, r) => { r[0].cases[2].sha256 = '0'.repeat(64); },
  'incomplete native refusals': n => { n.refusals.pop(); },
  'failed recovery': (_, r) => { r[2].recovered.result = 0; },
  'divergent project image': (_, r) => { r[1].projects[0].sha256 = '1'.repeat(64); }
})) test('refuse ' + name, () => {
  const [n, r] = structuredClone([native, reports]);
  mutate(n, r);
  assert.throws(() => checkEvidence(candidate, n, r), assert.AssertionError);
});
