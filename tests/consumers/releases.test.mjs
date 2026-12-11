// Test the release selection and Pages gate without downloading a compiler.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256 } from './pack.mjs';
import { selectRelease, verifyRelease } from './releases.mjs';

const old = selectRelease('0.3.0');
const current = selectRelease('0.4.0');
const request = { tag: 'v0.4.0', commit: current.commit, run: current.run };
assert.deepEqual(selectRelease('', request), current);
assert.deepEqual(selectRelease('auto', request), current);
assert.deepEqual(selectRelease('0.3.0', request), old);
assert.notEqual(current.pin, old.pin);
assert.throws(() => selectRelease('0.5.0'), /no reviewed release pin/);
assert.throws(() => selectRelease('auto', { ...request, commit: old.commit }), /source commit/);
assert.throws(() => selectRelease('', { ...request, run: old.run }), /main run/);

const tmp = mkdtempSync(join(tmpdir(), 'crispllvm-release-'));
try {
  mkdirSync(join(tmp, 'reports'));
  const write = (name, data) => writeFileSync(join(tmp, 'reports', name + '.json'), JSON.stringify(data));
  for (const release of [old, current]) {
    const { version, commit } = release;
    const wasi = version === old.version ? {} : { libcxx: {} };
    const targets = { a: {}, b: {}, c: {}, d: {}, 'wasm32-wasi-console': wasi };
    const bytes = JSON.stringify({ version, inputs: { sourceRevision: commit }, targets, files: [{}] });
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
      await assert.rejects(verify(), /libc\+\+/);
    }
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
