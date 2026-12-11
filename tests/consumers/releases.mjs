// Only reviewed main builds are eligible for LLVM-08 release evidence.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifyReports } from '../../scripts/verify-reports.mjs';
import { sha256 } from './pack.mjs';

const releases = {
  '0.3.0': {
    commit: '82cf6a67c9885cd13ddd1b2164d5f384c9c69dba', run: 48728361365,
    pin: '527242d220700e02f58b95ba425cb378f1c2f15462532cc967e7326d32dddc4b',
  },
  '0.4.0': {
    commit: 'e0f6f4d26daa6726a1182ef1d2cdc2ad0c3c863f', run: 48857514162,
    pin: 'a923bbc6d0b2973dea97632080d31050e5ca03d1e05309c1741fc7869ec08987',
  },
};

export function selectRelease(version, request) {
  // Pages follows the one-file proposal. A manual run can revisit an older tag.
  const automatic = !version || version === 'auto';
  if (automatic) {
    request ??= JSON.parse(readFileSync(new URL('../../.github/release.json', import.meta.url)));
    assert.match(request.tag, /^v\d+\.\d+\.\d+$/);
    version = request.tag.slice(1);
  }
  assert.ok(Object.hasOwn(releases, version), 'no reviewed release pin for ' + version);
  const release = releases[version];
  if (automatic) {
    assert.equal(request.commit, release.commit, 'different source commit');
    assert.equal(request.run, release.run, 'different main run');
  }
  return { version, ...release };
}

// The v0.3.0 tag predates full manifest pins on every qualification report.
function verifyLegacyReports(dir, manifest, pin) {
  const report = (name) => JSON.parse(readFileSync(join(dir, name + '.json')));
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
}

export async function verifyRelease(dir, { version, pin, commit }, fetchMirror = fetch) {
  const bytes = readFileSync(join(dir, 'manifest.json'));
  assert.equal(sha256(bytes), pin, 'release manifest differs from the reviewed pin');
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.version, version);
  assert.equal(manifest.inputs.sourceRevision, commit);
  assert.equal(Object.keys(manifest.targets).length, 5);
  const notes = readFileSync(join(dir, 'NOTES.md'), 'utf8');
  for (const name of Object.keys(manifest.targets)) assert.ok(notes.includes('`' + name + '`'), name);
  assert.ok(notes.includes(pin));
  const reports = join(dir, 'reports');
  if (version === '0.3.0') {
    verifyLegacyReports(reports, manifest, pin);
  } else {
    assert.ok(manifest.targets['wasm32-wasi-console']?.libcxx, 'missing WASI libc++ profile');
    verifyReports(reports, manifest, pin);
  }
  const mirror = `https://crispstrobe.github.io/CrispLLVM/packs/${version}/manifest.json`;
  const response = await fetchMirror(mirror, { cache: 'no-store' });
  assert.equal(response.status, 200, mirror);
  assert.ok(bytes.equals(Buffer.from(await response.arrayBuffer())), 'Pages differs from the published release');
}
