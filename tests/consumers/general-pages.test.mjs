import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { sha256 } from './pack.mjs';
import { generalManifest, generalInitScript, checkGeneral, probeGeneral } from './general-pages.mjs';
import { inputRequest } from '../wasi-input-cases.mjs';

const targetNames = ['wasm32-unknown-unknown', 'wasm32-wasi-console', 'riscv32-console',
  'stm32f103-console', 'atmega328p-console'];
const buffered = { mode: 'buffered', maxBytes: 1 << 20 };

// Small synthetic inventories exercise receipt binding only. The separate
// live Pages check must execute the real release compiler after an offline reload.
function fixture(version = '0.6.0') {
  const navigation = version !== '0.4.0';
  const stdin = version === '0.6.0';
  const adapter = navigation ? '0.8.0' : '0.7.0';
  const commit = 'a'.repeat(40);
  const manifest = { schema: 'crispllvm-package/1', name: 'crispllvm-wasm-minimal', version, adapter,
    inputs: { sourceRevision: commit }, targets: Object.fromEntries(targetNames.map(t => [t, {}])),
    ...(navigation ? { navigation: { operations: ['hover', 'definition'] } } : {}),
    files: [{ path: 'crispllvm-adapter.js', bytes: 42, sha256: '1'.repeat(64) },
      { path: 'clang.wasm', bytes: stdin ? 12345 : 6789, sha256: '2'.repeat(64) }] };
  manifest.targets['wasm32-wasi-console'] = { libcxx: {}, ...(stdin ? { stdin: buffered } : {}) };
  const text = JSON.stringify(manifest);
  const release = { version, commit, pin: sha256(text), adapter,
    ...(stdin ? { navigation: ['hover', 'definition'], stdin: buffered } : {}) };
  const expected = generalManifest(text, release);
  const installation = { ...expected, cacheName: 'general-test', storage: 'indexeddb' };
  return { manifest, text, release, expected, installation };
}

function receipt(expected) {
  const signature = 'int scale(int n, int factor)';
  const activeRange = [signature.indexOf('int factor'), signature.length - 1];
  return { adapter: expected.adapter, workerAdapter: expected.adapter,
    package: { name: expected.name, version: expected.version, manifestSha256: expected.manifestSha256 },
    targets: targetNames, debugLine: true,
    signatures: [{ signature, activeRange, activeParameter: 'int factor' }],
    examples: [{ stdout: 'clang\nwasm\n', stderr: '', exitCode: 42, sha256: '3'.repeat(64) },
      { stdout: 'browser\nclang\n', stderr: '', exitCode: 54, sha256: '4'.repeat(64) }],
    ...(expected.navigation ? { symbols: { pass: true, checks: Array.from({ length: 21 }, () => ({ pass: true })) } } : {}),
    ...(expected.stdin ? { stdin: { pass: true, offline: true, bytes: 42, sha256: '5'.repeat(64),
      checks: ['utf8', 'binary', 'empty', 'default', 'type', 'limit'].map(name => ({ name, pass: true })) } } : {}) };
}

test('general acceptance follows each verified inventory and capability set', async () => {
  for (const version of ['0.4.0', '0.5.0', '0.6.0']) {
    const { expected, installation, manifest } = fixture(version);
    assert.equal(expected.installedBytes, manifest.files.reduce((sum, f) => sum + f.bytes, 0));
    assert.equal(expected.navigation, version !== '0.4.0');
    assert.equal(expected.stdin, version === '0.6.0');
    const report = receipt(expected);
    assert.equal(await checkGeneral({ evaluate: async () => report }, installation, expected), report);
  }
});

test('general manifest rejects changed bytes, identities and missing reviewed capabilities', () => {
  const { manifest, release, text } = fixture();
  assert.throws(() => generalManifest(text + '\n', release), /reviewed pin/);
  for (const change of [m => m.version = '0.5.0', m => m.name = 'crispllvm-z80',
    m => m.inputs.sourceRevision = 'b'.repeat(40), m => m.adapter = '0.7.0',
    m => delete m.targets['riscv32-console'], m => delete m.targets['wasm32-wasi-console'].libcxx,
    m => delete m.navigation, m => delete m.targets['wasm32-wasi-console'].stdin]) {
    const copy = structuredClone(manifest);
    change(copy);
    const changed = JSON.stringify(copy);
    assert.throws(() => generalManifest(changed, { ...release, pin: sha256(changed) }), assert.AssertionError);
  }
});

test('candidate inventories remain bound to the CI version, source and candidate pin', () => {
  const { manifest, release } = fixture();
  manifest.version = '0.0.0-ci.' + release.commit.slice(0, 12);
  const text = JSON.stringify(manifest);
  const candidate = { ...release, candidatePin: sha256(text) };
  assert.equal(generalManifest(text, candidate, { candidate: true }).version, manifest.version);
  assert.throws(() => generalManifest(text, candidate), /reviewed pin/);
  assert.throws(() => generalManifest(text, { ...candidate, commit: 'b'.repeat(40) }, { candidate: true }),
    /different general package version/);
});

test('general manifests reject malformed inventories and unsupported capability shapes', () => {
  const { manifest, release } = fixture();
  for (const change of [m => m.files = [], m => m.files.push(m.files[0]),
    m => m.files[0].bytes = -1, m => m.files[0].bytes = Number.MAX_SAFE_INTEGER,
    m => m.files[0].sha256 = 'wrong', m => m.files[0].path = 'other.js',
    m => m.navigation.operations = ['hover'], m => m.targets['wasm32-wasi-console'].stdin = { mode: 'live' }]) {
    const copy = structuredClone(manifest);
    change(copy);
    const text = JSON.stringify(copy);
    // Schema validation also applies without optional per-release expectations.
    assert.throws(() => generalManifest(text, { version: release.version, commit: release.commit, pin: sha256(text) }),
      assert.AssertionError);
  }
});

test('general acceptance rejects a mismatched installation before compiling', async () => {
  const { expected, installation } = fixture();
  const page = { evaluate: async () => { throw new Error('must not compile'); } };
  for (const change of [{ name: 'crispllvm-z80' }, { version: '0.5.0' }, { manifestSha256: '9'.repeat(64) },
    { files: 1 }, { installedBytes: installation.installedBytes + 1 }, { storage: 'cache' }]) {
    await assert.rejects(checkGeneral(page, { ...installation, ...change }, expected), assert.AssertionError);
  }
});

test('general acceptance requires offline stdin, navigation and matching worker identity', async () => {
  const { expected, installation } = fixture();
  for (const change of [r => delete r.stdin, r => r.stdin.pass = false, r => r.stdin.offline = false,
    r => r.stdin.checks.pop(), r => r.stdin.checks[0].pass = false, r => r.stdin.bytes = 0,
    r => r.stdin.sha256 = 'wrong', r => delete r.symbols, r => r.symbols.checks[0].pass = false,
    r => r.workerAdapter = '0.7.0', r => r.package.manifestSha256 = '9'.repeat(64),
    r => r.targets = targetNames.slice(1)]) {
    const report = receipt(expected);
    change(report);
    await assert.rejects(checkGeneral({ evaluate: async () => report }, installation, expected), assert.AssertionError);
  }
});

test('offline script contains the shared input fixture without fetching helper modules', async () => {
  const context = createContext({ window: {} });
  assert.equal(generalInitScript({ navigation: false, stdin: false }), '');
  runInContext(generalInitScript({ navigation: true, stdin: true }), context);
  assert.equal(typeof context.window.qualifyNavigation, 'function');
  assert.equal(typeof context.window.qualifyStdin, 'function');
  let observed;
  await assert.rejects(context.window.qualifyStdin(async request => {
    observed = JSON.parse(JSON.stringify(request));
    return { ok: false, log: 'fixture reached compiler' };
  }, () => { throw new Error('must not run'); }), /fixture reached compiler/);
  assert.deepEqual(observed, inputRequest());
});

test('browser probe selects stdin only when declared and disposes a failed compiler', async () => {
  for (const stdin of [false, true]) {
    let disposed = false, inputCalls = 0, compilerCalls = 0;
    const context = createContext({ navigator: { onLine: false }, window: {
      qualifyStdin: async () => { inputCalls++; return { pass: true }; },
      adapter: { createCompiler: () => ({
        capabilities: async () => ({ targets: targetNames }),
        compile: async () => { compilerCalls++; throw new Error('compiler stopped'); },
        dispose: () => { disposed = true; },
      }) },
    } });
    const probe = runInContext('(' + probeGeneral.toString() + ')', context);
    await assert.rejects(probe({ installation: {}, expected: { stdin, navigation: false } }), /compiler stopped/);
    assert.equal(disposed, true);
    assert.equal(inputCalls, stdin ? 1 : 0);
    assert.equal(compilerCalls, 1);
  }
});
