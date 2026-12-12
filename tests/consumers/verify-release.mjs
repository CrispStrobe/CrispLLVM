import assert from 'node:assert/strict';
import { selectRelease, verifyRelease } from './releases.mjs';

const [dir, version] = process.argv.slice(2);
const release = selectRelease(version);
if (dir === '--select') {
  console.log('PACK_VERSION=' + release.version);
  console.log('PACK_SHA256=' + release.pin);
} else {
  assert.equal(process.env.PACK_SHA256, release.pin, 'unexpected pack pin');
  await verifyRelease(dir, release);
  console.log('Verified release, reports and Pages manifest SHA-256', release.pin);
}
