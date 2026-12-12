import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { sha256 } from './pack.mjs';
import { checkOptional, optionalDeployment, optionalRelease } from './optional-pages.mjs';
import { compileEsp32, readEsp32Reference, validateEsp32Builds } from './xtensa-pages.mjs';

const modes = ['-O0', '-Os', '-O2'];
const reference = { path: './xtensa-0.1.0-native.json',
  sha256: '06e4f42e33c6f6961cdf939ef4d994d2aef1b67b6b10ebf7b58bf84bcba1788b' };

// Small synthetic byte strings exercise binding controls only. They are never
// executed and cannot establish compiler or simulator acceptance.
function fixture() {
  const compiled = modes.flatMap((opt, index) => [7, 8].map(factor =>
    ({ opt, factor, bytes: [0x7f, 0x45, index, factor] })));
  const images = compiled.map(({ opt, factor, bytes }) =>
    ({ opt, factor, bytes: bytes.length, sha256: sha256(Buffer.from(bytes)) }));
  const release = { family: 'xtensa', version: '0.1.0', name: 'crispllvm-xtensa-esp32',
    files: 15, bytes: 42, pin: '1'.repeat(64), reference, images: { esp32: images } };
  const installation = { name: release.name, version: release.version, files: release.files,
    installedBytes: release.bytes, manifestSha256: release.pin, storage: 'indexeddb' };
  const diagnostics = modes.map(opt => ({ opt, message: "bad.c:1:25: error: use of undeclared identifier 'missing'" }));
  return { compiled, images, release, installation, diagnostics };
}

test('ESP32 deployment selects only the reviewed candidate pin and exact family inventory', () => {
  const release = optionalRelease('xtensa');
  const entry = { family: 'xtensa', version: '0.1.0', tag: 'xtensa-v0.1.0', url: 'packs/xtensa/0.1.0/',
    manifestSha256: release.pin, files: release.files, bytes: release.bytes };
  const index = (...packs) => JSON.stringify({ schema: 'crispllvm-pack-index/1', packs });
  const select = text => optionalDeployment('xtensa', text, sha256(text));
  const text = index(entry);
  assert.deepEqual(select(text), { family: 'xtensa', indexSha256: sha256(text), published: '0.1.0' });
  assert.throws(() => optionalDeployment('xtensa', text + '\n', sha256(text)), /differs from deployment/);
  assert.throws(() => select(index()), /empty optional index/);
  assert.throws(() => select(index(entry, entry)), /duplicate release/);
  assert.throws(() => select(text.replaceAll('0.1.0', '0.2.0')), /no reviewed/);
  const z80 = optionalRelease('z80');
  for (const changed of [{ family: 'z80' }, { tag: 'z80-v0.1.0' }, { url: 'packs/z80/0.1.0/' },
    { manifestSha256: z80.pin }, { files: 18 }, { bytes: entry.bytes - 1 }]) {
    assert.throws(() => select(index({ ...entry, ...changed })));
  }
});

test('ESP32 native snapshot is pinned and contains all six reference cases', t => {
  const native = readEsp32Reference(reference);
  assert.deepEqual(native.cases.map(c => c.result), [42, 48, 42, 48, 42, 48]);
  assert.throws(() => readEsp32Reference({ ...reference, sha256: '0'.repeat(64) }), /changed ESP32 native reference/);
  const dir = mkdtempSync(join(tmpdir(), 'esp32-mirror-reference-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'reference.json');
  native.cases.pop();
  writeFileSync(path, JSON.stringify(native));
  assert.throws(() => readEsp32Reference({ path: pathToFileURL(path).href,
    sha256: sha256(readFileSync(path)) }), /incomplete ESP32 native reference/);
});

test('ESP32 binding requires every mode and header edit exactly once', () => {
  const { compiled, images } = fixture();
  assert.equal(validateEsp32Builds(compiled, images).length, 6);
  for (const changed of [[], compiled.slice(0, -1), [...compiled, compiled[0]],
    [compiled[1], compiled[0], ...compiled.slice(2)], [...compiled.slice(0, -1), compiled[0]]]) {
    assert.throws(() => validateEsp32Builds(changed, images), /incomplete ESP32 builds/);
  }
  assert.throws(() => validateEsp32Builds(compiled, images.slice(0, -1)), /incomplete ESP32 image pins/);
});

test('ESP32 binding rejects changed bytes, truncation and lossy byte conversion', () => {
  const { compiled, images } = fixture();
  for (const bytes of [[0x7f, 0x45, 99, 7], [0x7f, 0x45, 0], [0x7f, 0x45, 256, 7],
    [0x7f, 0x45, -1, 7], [0x7f, 0x45, 0.5, 7], [0x7f, 0x45, '0', 7]]) {
    assert.throws(() => validateEsp32Builds([{ ...compiled[0], bytes }, ...compiled.slice(1)], images),
      /ESP32 (ELF|image bytes)/);
  }
  const wrong = images.map(c => ({ ...c }));
  wrong[0].sha256 = '0'.repeat(64);
  assert.throws(() => validateEsp32Builds(compiled, wrong), /ESP32 ELF differs from the reviewed image/);
});

test('ESP32 acceptance rejects another installation before compiling', async () => {
  const { release, installation } = fixture();
  const page = { evaluate: async () => { throw new Error('must not compile'); } };
  for (const changed of [{ name: 'crispllvm-z80' }, { version: '0.1.0-dev' }, { files: 18 },
    { installedBytes: 43 }, { manifestSha256: '2'.repeat(64) }, { storage: 'cache' }]) {
    await assert.rejects(checkOptional(page, { ...installation, ...changed }, release), assert.AssertionError);
  }
  assert.throws(() => optionalRelease('xtensa', '0.2.0'), /no reviewed xtensa release/);
});

test('ESP32 acceptance requires located diagnostic recovery and all compiled images', async () => {
  const { compiled, release, installation, diagnostics } = fixture();
  for (const changed of [[], diagnostics.slice(0, -1), [...diagnostics].reverse(),
    diagnostics.map(d => ({ ...d, message: 'unrelated error' }))]) {
    await assert.rejects(checkOptional({ evaluate: async () => ({ compiled, diagnostics: changed }) },
      installation, release), assert.AssertionError);
  }
  await assert.rejects(checkOptional({ evaluate: async () => ({ compiled: [], diagnostics }) },
    installation, release), /incomplete ESP32 builds/);
  const changed = structuredClone(compiled);
  changed[5].bytes[0] ^= 1;
  await assert.rejects(checkOptional({ evaluate: async () => ({ compiled: changed, diagnostics }) },
    installation, release), /ESP32 ELF differs from the reviewed image/);
});

test('ESP32 browser probe proves diagnostic recovery and disposes the compiler', async () => {
  let disposed = false;
  const edits = [];
  const compiler = { dispose() { disposed = true; }, async compile(files, { opt }) {
    if (files['bad.c']) throw new Error("bad.c:1:25: error: use of undeclared identifier 'missing'");
    edits.push([opt, files['calc.h']]);
    return { elf: [1, 2, 3] };
  } };
  const probe = runInNewContext('(' + compileEsp32.toString() + ')', {
    navigator: { onLine: false }, window: { adapter: {
      inspectPackage: async () => ({ complete: true }), createCompiler: () => compiler,
    } },
  });
  const result = await probe({ installation: {}, modes, sources: { 'calc.h': '#define FACTOR 7\n' } });
  assert.equal(disposed, true);
  assert.deepEqual(edits, modes.flatMap(opt => [7, 8].map(factor => [opt, '#define FACTOR ' + factor + '\n'])));
  assert.equal(result.diagnostics.length, 3);
  assert.equal(result.compiled.length, 6);
});

test('ESP32 browser probe refuses missing diagnostics and cleans up on compiler failure', async () => {
  for (const fail of ['no-diagnostic', 'compiler-failure']) {
    let disposed = false;
    const probe = runInNewContext('(' + compileEsp32.toString() + ')', {
      navigator: { onLine: false }, window: { adapter: {
        inspectPackage: async () => ({ complete: true }), createCompiler: () => ({
          dispose() { disposed = true; }, async compile() {
            if (fail === 'compiler-failure') throw new Error('broken compiler');
            return { elf: [1, 2, 3] };
          },
        }),
      } },
    });
    await assert.rejects(probe({ installation: {}, modes, sources: { 'calc.h': '#define FACTOR 7\n' } }),
      /missing C diagnostic|broken compiler/);
    assert.equal(disposed, true);
  }
});
