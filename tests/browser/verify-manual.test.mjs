// Pure synthetic controls; no real browser or device qualification is claimed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPinnedManifest, verifyManualReceipts } from './verify-manual.mjs';

function fixture(samples = 20, webdriver = false) {
  const pin = 'a'.repeat(64), original = 'b'.repeat(64), edit = 'c'.repeat(64);
  const manifest = { name: 'crispllvm-wasm-minimal', version: '0.4.0',
    files: [{ path: 'resource/test.h', bytes: 10 }, { path: 'lld.wasm', bytes: 20 }, { path: 'clang.mjs', bytes: 30 }] };
  const pack = { name: manifest.name, version: manifest.version, manifestSha256: pin };
  const operator = { label: 'mac-safari', samples, shortRun: samples < 20,
    startedAt: '2026-12-12T10:00:00.000Z', finishedAt: '2026-12-12T10:01:00.000Z' };
  const browser = { name: 'external', version: 'see userAgent', userAgent: 'Synthetic test agent', webdriver };
  const checks = (names) => names.map((name) => ({ name, pass: true }));
  const common = { package: pack, operator, browser, pass: true };
  const online = { ...common, suite: 'llvm01', artifacts: {
    'original-O0': original, 'header-edited-O0': edit, 'original-O2': 'd'.repeat(64), 'header-edited-O2': 'e'.repeat(64),
  }, checks: checks([
    'original -O0 returns 42', 'header-edited -O0 returns 48', 'original -O2 returns 42', 'header-edited -O2 returns 48',
    '-O0 and -O2 agree on both fixtures', 'header edit changes the artifact',
    'missing include is reported as compile/missing-include', 'syntax error is reported as compile/compile-error',
    'undefined symbol is reported as link/undefined-symbol',
    'a successful build after failures returns 42 with the original bytes',
  ]) };
  Object.values(online.artifacts).forEach((sha256, i) => Object.assign(online.checks[i], { got: i % 2 ? 48 : 42, sha256, bytes: 10 }));
  ['missing-include', 'compile-error', 'undefined-symbol'].forEach((code, i) => {
    const stage = i === 2 ? 'link' : 'compile';
    Object.assign(online.checks[6 + i], { artifact: false, ranPrevious: false, stage, diagnostic: { code, stage } });
  });
  Object.assign(online.checks[9], { got: 42, sha256: original });
  const record = { ...pack, storage: 'indexeddb', cacheName: 'crispllvm-t7-12345678-1234-1234-1234-123456789abc',
    files: 3, installedBytes: 60 };
  const phase = (name, names) => ({ phase: name, storage: 'indexeddb', pass: true, checks: checks(names) });
  const install = phase('install', [
    'an interrupted install is refused and leaves nothing behind', 'a stopped install is abandoned and leaves nothing behind',
    'install verifies and records the package', 'the installed package compiles the fixture',
  ]);
  install.install = { ...record };
  install.checks[0].leftovers = [];
  install.checks[1].leftovers = [];
  install.checks[2].record = { ...record };
  const measured = phase('offline', [
    'the package server is unreachable', 'the installation survived the reload',
    `${samples} cold starts from the cache return 42 offline`, `${samples} warm builds return 42 offline`,
    'every successful build is byte-identical', 'a changed member is a package error naming lld.wasm',
    'a truncated member is a package error naming resource/test.h', 'a missing member is a package error naming clang.mjs',
  ]);
  measured.checks[2].failures = [];
  measured.checks[3].failures = [];
  measured.checks[4].artifacts = { [original]: samples * 2 };
  const stat = () => ({ n: samples, min: 1, p50: 2, p95: 3, max: 4 });
  measured.timing = { cold: { readyMs: stat(), firstBuildMs: stat(), totalMs: stat(), moduleCompileMs: stat() }, warm: { totalMs: stat() } };
  measured.engineRetries = { count: 0, builds: samples * 2, retries: [] };
  const recover = phase('recover', ['the damaged installation is still refused', 'reinstalling repairs it', 'remove deletes the installation']);
  const offline = { ...common, package: { ...pack }, operator: { ...operator, finishedAt: '2026-12-12T10:02:00.000Z' },
    browser: { ...browser }, suite: 'offline', storage: 'indexeddb', phases: { install, offline: measured, recover },
    size: { files: 3, installedBytes: 60, brotliBytes: 30 } };
  return { online, offline, manifest, pin };
}

function runTests(verify, assert) {
  const invoke = (f) => verify(f.online, f.offline, f.manifest, f.pin);
  const retry = (tool, input) => ({ tool, input, trap: 'unreachable' });
  const setRetries = (f, retries) => Object.assign(f.offline.phases.offline.engineRetries,
    { count: retries.length, retries });
  const reuseArtifact = (f, name, index, digest) => {
    f.online.artifacts[name] = f.online.checks[index].sha256 = digest;
  };
  const cases = [
    ['full run', () => { const r = invoke(fixture()); assert(r.checks === 25 && r.eligibleForDeviceReview && r.samples.cold === 20); }],
    ['short run', () => assert(!invoke(fixture(1)).eligibleForDeviceReview)],
    ['automated full run', () => assert(!invoke(fixture(20, true)).eligibleForDeviceReview)],
    ['unknown webdriver', () => assert(!invoke(fixture(20, null)).eligibleForDeviceReview)],
    ['consistent artifact reuse across levels', () => {
      const f = fixture();
      reuseArtifact(f, 'original-O2', 2, f.online.artifacts['original-O0']);
      assert(invoke(f).eligibleForDeviceReview);
    }],
    ['retries for both units and linker', () => {
      const f = fixture(1);
      setRetries(f, [retry('clang', 'main.c'), retry('clang', 'scale.c'), retry('lld', 'out.wasm')]);
      assert(invoke(f).engineRetries === 3);
    }],
  ];
  const bad = [
    ['wrong pin', (f) => { f.pin = 'f'.repeat(64); }],
    ['wrong version', (f) => { f.offline.package.version = '0.5.0'; }],
    ['failed receipt', (f) => { f.online.pass = false; }],
    ['different session', (f) => { f.offline.operator.startedAt = '2026-12-12T09:00:00.000Z'; }],
    ['different user agent', (f) => { f.offline.browser.userAgent += ' other'; }],
    ['different webdriver', (f) => { f.offline.browser.webdriver = true; }],
    ['mislabelled short run', (f) => { f.offline.operator.shortRun = true; }],
    ['missing check', (f) => { f.online.checks.pop(); }],
    ['duplicate check', (f) => { f.online.checks[1] = f.online.checks[0]; }],
    ['failed check', (f) => { f.online.checks[5].pass = false; }],
    ['wrong exit value', (f) => { f.online.checks[0].got = 48; }],
    ['unchanged O2 artifact after edit', (f) => reuseArtifact(f, 'header-edited-O2', 3, f.online.artifacts['original-O2'])],
    ['same artifact with different exit values across levels', (f) => reuseArtifact(f, 'original-O2', 2, f.online.artifacts['header-edited-O0'])],
    ['same artifact with different sizes', (f) => {
      reuseArtifact(f, 'original-O2', 2, f.online.artifacts['original-O0']);
      f.online.checks[2].bytes++;
    }],
    ['stale error artifact', (f) => { f.online.checks[6].artifact = true; }],
    ['missing recovery phase', (f) => { delete f.offline.phases.recover; }],
    ['wrong storage backend', (f) => { f.offline.phases.install.storage = 'cache'; }],
    ['staging leftovers', (f) => { f.offline.phases.install.checks[0].leftovers = ['staged']; }],
    ['wrong install pin', (f) => { f.offline.phases.install.install.manifestSha256 = 'f'.repeat(64); }],
    ['wrong installed byte count', (f) => { f.offline.phases.install.install.installedBytes++; }],
    ['incorrect damage target', (f) => { f.offline.phases.offline.checks[6].name += 'x'; }],
    ['manifest still reachable', (f) => { f.offline.phases.offline.checks[0].status = 200; }],
    ['offline server returned an error', (f) => { f.offline.phases.offline.checks[0].status = 503; }],
    ['offline artifact mismatch', (f) => { f.offline.phases.offline.checks[4].artifacts = { ['d'.repeat(64)]: 40 }; }],
    ['extra artifact', (f) => { f.offline.phases.offline.checks[4].artifacts['d'.repeat(64)] = 1; }],
    ['missing measured build', (f) => { f.offline.phases.offline.checks[4].artifacts[f.online.artifacts['original-O0']]--; }],
    ['hidden sample failure', (f) => { f.offline.phases.offline.checks[2].failures.push({ i: 0 }); }],
    ['wrong sample count', (f) => { f.offline.phases.offline.timing.warm.totalMs.n--; }],
    ['invalid timing quantiles', (f) => { f.offline.phases.offline.timing.cold.totalMs.p95 = 10; }],
    ['missing timing field', (f) => { delete f.offline.phases.offline.timing.cold.moduleCompileMs; }],
    ['wrong retry count', (f) => { f.offline.phases.offline.engineRetries.count = 1; }],
    ['empty retry', (f) => setRetries(f, [null])],
    ['missing trap', (f) => setRetries(f, [{ tool: 'clang', input: 'scale.c' }])],
    ['incorrect retry input', (f) => setRetries(f, [retry('lld', 'main.c')])],
    ['too many retries of one unit', (f) => setRetries(f, Array(41).fill(retry('clang', 'main.c')))],
    ['wrong package inventory', (f) => { f.offline.size.files++; }],
  ];
  for (const [name, mutate] of bad) cases.push([name, () => {
    const f = fixture(); mutate(f);
    let rejected = false;
    try { invoke(f); } catch { rejected = true; }
    assert(rejected);
  }]);
  for (const [name, test] of cases) {
    try { test(); } catch (error) { throw new Error(name + ': ' + error.message); }
  }
  return cases.length;
}

const count = runTests(verifyManualReceipts, assert.ok);
const dir = mkdtempSync(join(tmpdir(), 'crispllvm-receipt-'));
try {
  const path = join(dir, 'manifest.json');
  const { manifest } = fixture();
  const raw = JSON.stringify(manifest) + '\n';
  const pin = createHash('sha256').update(raw).digest('hex');
  writeFileSync(path, raw);
  assert.deepEqual(readPinnedManifest(path, pin), manifest);
  writeFileSync(path, raw + ' ');
  assert.throws(() => readPinnedManifest(path, pin), /reviewed pin/);
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log('Manual receipt verifier:', count + 2, 'checks passed');
