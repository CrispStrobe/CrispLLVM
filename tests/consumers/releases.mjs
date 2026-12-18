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
  '0.5.0': {
    commit: '48205f55395781db45ad6d8fa37dd7f240ba590b', run: 48941474097,
    candidatePin: 'c2020bc8214b024583fd094916420ad68f8196709a62dd293a28aecea548f269',
    pin: 'fc261c0e8d072383a44f36f4546d7dc2ebad50509c8dcb08767c724a9d9d90ff',
    adapter: '0.8.0', navigation: ['hover', 'definition'],
  },
  '0.6.0': {
    commit: 'a20c9ed0c9c9f893c6511cc543c2ba888ac7b634', run: 49077885188,
    candidatePin: '0147722f74c19772ea1b8107b0fe9e586e61ef6c2907850ff0c4d30e7485c80e',
    pin: '1f177f6fc6a17a175308e976eaf1784f8906a3076bf5bc171ed5bb60437a5383',
    adapter: '0.8.0', navigation: ['hover', 'definition'],
    stdin: { mode: 'buffered', maxBytes: 1 << 20 },
  },
  '0.6.1': {
    commit: '3092ee5f34b8a6a2df91f9eff43df1aa3d7ce6c3', run: 49119674804,
    candidatePin: '0f0ce83eefce924335e0bdbc4a823fed16fbd0759016c72dfaacc5a020475877',
    pin: '3165971c11cc11074bc7c68db43978ad981bf5d6e400a19de6e99c1dbb53da55',
    adapter: '0.8.0', navigation: ['hover', 'definition'],
    stdin: { mode: 'buffered', maxBytes: 1 << 20 },
  },
  '0.6.2': {
    commit: '7f26e24e8d9531cb00bd3a92fadd194c66ab5224', run: 49731119617,
    candidatePin: 'ad1034ff1f01c8560a0d5aa933bedc9f6e803795f6977b58e1859912a25550c3',
    pin: 'ee5f8b34210a2b51d2ac4a3812f34c4cdf40fba01f467a401912913add3886e6',
    adapter: '0.8.0', navigation: ['hover', 'definition'],
    stdin: { mode: 'buffered', maxBytes: 1 << 20 },
  },
  '0.7.0': {
    commit: '75708d93306a8d4ea609b14f61cb7dca698fad30', run: 50006123155,
    candidatePin: 'fbfef3057034aaea768ab8a4ccbc8090e0119c361a407d307a6d69ce4b19d5f7',
    pin: 'b053515d8124500581e3f23cafc5c886e5eca5ce1179b108bf980e0ec3c84ea3',
    adapter: '0.8.0', navigation: ['hover', 'definition'],
    stdin: { mode: 'buffered', maxBytes: 1 << 20 },
    targetCount: 13,
  },
  '0.7.1': {
    commit: 'f2568cddc720dc07a9c93bf9215d8d857d452a28', run: 50238200370,
    candidatePin: '5557df238c4329383bf35b7cc3130ce0c5683fdc8e982b2ebe4dc28219b2ad26',
    pin: '24a986647aea1b23478042125acfe2c996b39ef12fb514dcf799f60f164a8f2c',
    adapter: '0.8.0', navigation: ['hover', 'definition'],
    stdin: { mode: 'buffered', maxBytes: 1 << 20 },
    targetCount: 13,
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

// A Pages refresh can run while a proposed tag is still building. Bind
// selection to the exact index staged by this deployment, so a stale copy
// from the CDN cannot turn a missing new release into a passing old one.
export function selectDeployment(text, indexSha256, request) {
  assert.equal(sha256(text), indexSha256, 'live index differs from deployment');
  const index = JSON.parse(text);
  assert.equal(index.schema, 'crispllvm-pack-index/1');
  assert.ok(Array.isArray(index.packs) && index.packs.length, 'empty release index');
  const requested = selectRelease('auto', request);
  for (const entry of index.packs) {
    assert.match(entry.version, /^\d+\.\d+\.\d+$/);
    assert.equal(entry.tag, 'v' + entry.version);
    assert.equal(entry.url, 'packs/' + entry.version + '/');
  }
  const [published] = index.packs.sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }));
  const release = selectRelease(published.version);
  assert.equal(published.manifestSha256, release.pin, 'unreviewed mirror digest');
  return { indexSha256, requested: requested.version, published: release.version };
}

// A main build and a tagged pack have distinct pins. Verify the original
// bytes before projection and never install a rewritten manifest.
export function verifyCandidateManifest(bytes, { version, commit, candidatePin, pin }) {
  assert.equal(sha256(bytes), candidatePin, 'different main build manifest');
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.inputs.sourceRevision, commit, 'different source revision');
  assert.equal(manifest.version, '0.0.0-ci.' + commit.slice(0, 12), 'expected CI version');
  const projected = JSON.stringify({ ...manifest, version }, null, 2) + '\n';
  assert.equal(sha256(projected), pin, 'projected release pin differs');
  return manifest;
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

export async function verifyRelease(dir, { version, pin, commit, adapter, navigation, stdin, targetCount = 5 }, fetchMirror = fetch) {
  const bytes = readFileSync(join(dir, 'manifest.json'));
  assert.equal(sha256(bytes), pin, 'release manifest differs from the reviewed pin');
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.version, version);
  assert.equal(manifest.inputs.sourceRevision, commit);
  assert.equal(Object.keys(manifest.targets).length, targetCount);
  if (adapter) assert.equal(manifest.adapter, adapter, 'expected navigation adapter');
  if (navigation) {
    assert.deepEqual(manifest.navigation?.operations, navigation, 'missing navigation operations');
  }
  if (stdin) assert.deepEqual(manifest.targets['wasm32-wasi-console']?.stdin, stdin, 'missing buffered stdin capability');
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
