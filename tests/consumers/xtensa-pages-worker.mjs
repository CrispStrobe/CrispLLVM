// Host-only simulator check; the browser receives neither this code nor the
// independent native reference. Both simulator files are verified by loadSimulator.
import assert from 'node:assert/strict';
import { parentPort, workerData } from 'node:worker_threads';
import { checkReference, compareEsp32 } from '../../packs/xtensa/compare.mjs';
import { loadSimulator } from '../../packs/xtensa/esp32.mjs';

assert.ok(parentPort, 'ESP32 mirror simulator requires a Worker');
const { native, builds } = workerData;
checkReference(native);
assert.equal(builds.length, native.cases.length);
const Simulator = await loadSimulator();
const cases = builds.map(({ opt, factor, bytes }, i) => {
  const expected = native.cases[i];
  assert.deepEqual([opt, factor], [expected.opt, expected.factor]);
  return { profile: 'esp32', ...compareEsp32(Simulator, Buffer.from(bytes), expected) };
});
parentPort.postMessage(cases);
