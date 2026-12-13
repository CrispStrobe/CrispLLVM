// Installed classic ESP32 compiler acceptance. The reference is committed and
// pinned independently of the mirror; no report is trusted from the package.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { sha256 } from './pack.mjs';

const modes = ['-O0', '-Os', '-O2'];
const order = modes.flatMap(opt => [7, 8].map(factor => [opt, factor]));

export function readEsp32Reference(reference) {
  const bytes = readFileSync(new URL(reference.path, import.meta.url));
  assert.equal(sha256(bytes), reference.sha256, 'changed ESP32 native reference');
  const native = JSON.parse(bytes);
  assert.deepEqual(native.cases.map(c => [c.opt, c.factor]), order, 'incomplete ESP32 native reference');
  return native;
}

// Reject missing, repeated and altered compiler outputs before booting any ELF.
// The full hosted ELF pin is distinct from the native ELF's non-loaded metadata.
export function validateEsp32Builds(compiled, images) {
  assert.deepEqual(images.map(c => [c.opt, c.factor]), order, 'incomplete ESP32 image pins');
  assert.deepEqual(compiled.map(c => [c.opt, c.factor]), order, 'incomplete ESP32 builds');
  return compiled.map(({ opt, factor, bytes }, i) => {
    assert.ok(Array.isArray(bytes) && bytes.length &&
      bytes.every(b => Number.isInteger(b) && b >= 0 && b <= 255), 'invalid ESP32 image bytes');
    const image = Buffer.from(bytes), expected = images[i];
    assert.equal(image.length, expected.bytes, 'ESP32 ELF size differs from the reviewed image');
    assert.equal(sha256(image), expected.sha256, 'ESP32 ELF differs from the reviewed image');
    return { opt, factor, bytes: image };
  });
}

export async function compileEsp32({ installation, sources, modes }) {
  if (navigator.onLine || !(await window.adapter.inspectPackage(installation.cacheName)).complete) {
    throw new Error('ESP32 offline installation failed');
  }
  const compiler = window.adapter.createCompiler(installation);
  const compiled = [], diagnostics = [];
  try {
    for (const opt of modes) {
      for (const factor of [7, 8]) {
        if (factor === 8) {
          const message = await compiler.compile({ 'bad.c': 'int main(void) { return missing; }' }, { opt })
            .then(() => '', error => error.message);
          if (!/bad\.c:1:\d+:.*missing/.test(message)) throw new Error('missing C diagnostic: ' + message);
          diagnostics.push({ opt, message: message.split('\n')[0] });
        }
        const files = { ...sources, 'calc.h': sources['calc.h'].replace('FACTOR 7', 'FACTOR ' + factor) };
        const { elf } = await compiler.compile(files, { opt });
        compiled.push({ opt, factor, bytes: Array.from(elf) });
      }
    }
  } finally { compiler.dispose(); }
  return { compiled, diagnostics };
}

function bootImages(native, builds) {
  return new Promise((resolve, reject) => {
    // The simulator imports scripts/inputs.mjs, whose CLI inspects argv. Keep
    // this host-only Worker independent of verify-pages' command-line options.
    const worker = new Worker(new URL('./xtensa-pages-worker.mjs', import.meta.url), {
      argv: [], execArgv: [], workerData: { native, builds },
    });
    let finished = false;
    const finish = (error, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      worker.terminate();
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error('ESP32 simulator verification timed out')), 60_000);
    worker.once('message', value => finish(null, value));
    worker.once('error', error => finish(error));
    worker.once('exit', code => finish(new Error('ESP32 simulator exited without a result: ' + code)));
  });
}

export async function checkXtensa(page, installation, release) {
  assert.deepEqual([installation.name, installation.version, installation.manifestSha256, installation.storage],
    ['crispllvm-xtensa-esp32', release.version, release.pin, 'indexeddb']);
  const native = readEsp32Reference(release.reference);
  const sources = Object.fromEntries(['calc.c', 'calc.h', 'main.c'].map(path => [path, readFileSync(
    new URL('../../packs/xtensa/fixture/' + path, import.meta.url), 'utf8')]));
  const { compiled, diagnostics } = await page.evaluate(compileEsp32, { installation, sources, modes });
  assert.deepEqual(diagnostics.map(d => d.opt), modes, 'missing ESP32 diagnostic recovery');
  for (const { message } of diagnostics) assert.match(message, /bad\.c:1:\d+:.*missing/);
  const builds = validateEsp32Builds(compiled, release.images.esp32);
  const cases = await bootImages(native, builds);
  return { referenceRun: release.run, referenceRole: 'native-oracle', nativeSha256: release.reference.sha256,
    compiler: native.compiler.commit, board: native.board, simulator: native.engine, diagnostics, cases };
}
