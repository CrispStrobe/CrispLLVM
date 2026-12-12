// Test the release selection and Pages gate without downloading a compiler.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256 } from './pack.mjs';
import { selectDeployment, selectRelease, verifyRelease, verifyCandidateManifest } from './releases.mjs';

const old = selectRelease('0.3.0');
const current = selectRelease('0.4.0');
const request = { tag: 'v0.4.0', commit: current.commit, run: current.run };
assert.deepEqual(selectRelease('', request), current);
assert.deepEqual(selectRelease('auto', request), current);
assert.deepEqual(selectRelease('0.3.0', request), old);
assert.notEqual(current.pin, old.pin);
const next = selectRelease('0.5.0');
assert.deepEqual(selectRelease('auto', { tag: 'v0.5.0', commit: next.commit, run: next.run }), next);
assert.notEqual(next.candidatePin, next.pin);
assert.throws(() => selectRelease('0.6.0'), /no reviewed release pin/);
assert.throws(() => selectRelease('auto', { ...request, tag: 'v0.5.0' }), /source commit/);
const encode = m => Buffer.from(JSON.stringify(m, null, 2) + '\n');
const candidate = { version: '0.0.0-ci.' + next.commit.slice(0, 12), inputs: { sourceRevision: next.commit }, files: [] };
const bytes = encode(candidate);
const releaseBytes = encode({ ...candidate, version: next.version });
const pins = { ...next, candidatePin: sha256(bytes), pin: sha256(releaseBytes) };
assert.deepEqual(verifyCandidateManifest(bytes, pins), candidate);
assert.deepEqual(bytes, encode(candidate));
assert.throws(() => verifyCandidateManifest(releaseBytes, pins), /different main build/);
assert.throws(() => verifyCandidateManifest(bytes, { ...pins, pin: current.pin }), /projected release/);
assert.throws(() => verifyCandidateManifest(bytes, { ...pins, commit: current.commit }), /different source revision/);
assert.throws(() => verifyCandidateManifest(releaseBytes, { ...pins, candidatePin: pins.pin }), /CI version/);
assert.throws(() => selectRelease('auto', { ...request, commit: old.commit }), /source commit/);
assert.throws(() => selectRelease('', { ...request, run: old.run }), /main run/);

// Simulate a MOS-only mirror refresh while the general tag is building.
const proposal = { tag: 'v0.5.0', commit: next.commit, run: next.run };
const index = (...packs) => JSON.stringify({ schema: 'crispllvm-pack-index/1',
  packs: packs.map(({ version, pin }) => ({ version, tag: 'v' + version,
    url: 'packs/' + version + '/', manifestSha256: pin })) });
const previous = index(old, current);
const deployed = index(current, next, old);
assert.deepEqual(selectDeployment(previous, sha256(previous), proposal),
  { indexSha256: sha256(previous), requested: '0.5.0', published: '0.4.0' });
assert.deepEqual(selectDeployment(deployed, sha256(deployed), proposal),
  { indexSha256: sha256(deployed), requested: '0.5.0', published: '0.5.0' });
assert.throws(() => selectDeployment(previous, sha256(deployed), proposal), /differs from deployment/);
const select = text => selectDeployment(text, sha256(text), proposal);
assert.throws(() => select(index()), /empty release index/);
assert.throws(() => select(index(current, { ...next, pin: next.candidatePin })), /unreviewed mirror digest/);
assert.throws(() => select(index(next, { ...next, version: '0.10.0' })), /no reviewed release pin/);
assert.throws(() => select(deployed.replace('packs/0.5.0/', 'packs/mos/0.5.0/')), /packs\/0.5.0/);

const tmp = mkdtempSync(join(tmpdir(), 'crispllvm-release-'));
try {
  mkdirSync(join(tmp, 'reports'));
  const write = (name, data) => writeFileSync(join(tmp, 'reports', name + '.json'), JSON.stringify(data));
  for (const release of [old, current, next]) {
    const { version, commit } = release;
    const wasi = version === old.version ? {} : { libcxx: {} };
    const targets = { a: {}, b: {}, c: {}, d: {}, 'wasm32-wasi-console': wasi };
    const navigation = version === next.version ? { adapter: '0.8.0', navigation: { operations: ['hover', 'definition'] } } : {};
    const bytes = JSON.stringify({ version, ...navigation, inputs: { sourceRevision: commit }, targets, files: [{}] });
    const pin = sha256(bytes);
    const fixture = { ...release, pin };
    writeFileSync(join(tmp, 'manifest.json'), bytes);
    writeFileSync(join(tmp, 'NOTES.md'), [pin, ...Object.keys(targets).map((id) => '`' + id + '`')].join('\n'));
    const verify = (expected = fixture, body = bytes) => verifyRelease(tmp, expected, (url, options) => {
      assert.equal(url, `https://crispstrobe.github.io/CrispLLVM/packs/${version}/manifest.json`);
      assert.equal(options.cache, 'no-store');
      return new Response(body);
    });
    await assert.rejects(verify(release), /reviewed pin/);
    await assert.rejects(verify({ ...fixture, commit: 'other' }), /other/);
    write('reproducibility', { identical: true, differing: [], files: 1 });
    write('node', { pass: true, package: version });
    for (const name of ['chromium', 'firefox', 'webkit']) {
      for (const suite of ['llvm01', 'lifecycle', 'offline', 'offline-cache', 'bundle']) {
        if (name === 'webkit' && suite === 'offline-cache') continue;
        write(suite + '-' + name, { pass: true, browser: { name }, package: { manifestSha256: pin } });
      }
    }
    if (version === old.version) {
      await verify();
      await assert.rejects(verify(fixture, bytes + '\n'), /Pages differs/);
      write('bundle-webkit', { pass: false, browser: { name: 'webkit' } });
      await assert.rejects(verify(), /bundle-webkit/);
    } else {
      // A legacy-shaped success must never bypass the modern release gate.
      await assert.rejects(verify(), /reproducibility.json/);
      write('reproducibility', { identical: true, differing: [], files: 1, manifestSha256: pin });
      await assert.rejects(verify(), /node.json/);
      write('node', { pass: true, package: version, manifestSha256: pin, native: { checks: [{}] } });
      if (version === next.version) {
        await assert.rejects(verify(), /missing navigation/);
        const stale = JSON.stringify({ ...JSON.parse(bytes), adapter: '0.7.0' });
        writeFileSync(join(tmp, 'manifest.json'), stale);
        await assert.rejects(verify({ ...fixture, pin: sha256(stale) }), /navigation adapter/);
        const missing = JSON.stringify({ ...JSON.parse(bytes), navigation: undefined });
        writeFileSync(join(tmp, 'manifest.json'), missing);
        await assert.rejects(verify({ ...fixture, pin: sha256(missing) }), /missing navigation operations/);
      } else {
        await assert.rejects(verify(), /libc\+\+/);
      }
    }
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
