// The 0.3.0 release predates full manifest pins on every qualification report.
// Check its original report format together with the separately pinned archive.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from './pack.mjs';

const dir = process.argv[2];
const bytes = readFileSync(join(dir, 'manifest.json'));
const pin = sha256(bytes);
const manifest = JSON.parse(bytes);
const notes = readFileSync(join(dir, 'NOTES.md'), 'utf8');
const report = (name) => JSON.parse(readFileSync(join(dir, 'reports', name + '.json'), 'utf8'));
assert.equal(pin, process.env.PACK_SHA256);
assert.equal(manifest.version, '0.3.0');
assert.equal(manifest.inputs.sourceRevision, '82cf6a67c9885cd13ddd1b2164d5f384c9c69dba');
assert.equal(Object.keys(manifest.targets).length, 5);
for (const name of Object.keys(manifest.targets)) assert.ok(notes.includes('`' + name + '`'), name);
assert.ok(notes.includes(pin));
const repro = report('reproducibility');
assert.ok(repro.identical && !repro.differing.length && repro.files === manifest.files.length);
assert.ok(report('node').pass && report('node').package === manifest.version);
for (const engine of ['chromium', 'firefox', 'webkit']) {
  assert.equal(report('llvm01-' + engine).package.manifestSha256, pin);
  for (const suite of ['llvm01', 'lifecycle', 'offline', 'offline-cache', 'bundle']) {
    if (engine === 'webkit' && suite === 'offline-cache') continue;
    const name = suite + '-' + engine;
    const r = report(name);
    assert.ok(r.pass === true && r.browser.name === engine, name);
  }
}
const mirror = 'https://crispstrobe.github.io/CrispLLVM/packs/0.3.0/manifest.json';
const response = await fetch(mirror, { cache: 'no-store' });
assert.equal(response.status, 200, mirror);
assert.ok(bytes.equals(Buffer.from(await response.arrayBuffer())), 'Pages differs from the published release');
console.log('Verified release, reports and Pages manifest SHA-256', pin);
