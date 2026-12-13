// Release evidence for the pinned CrispBASIC INPUT fixture. Its source, emitted
// C and BBCSDL transcripts are fixed independently of the compiler package.
// Wasm digests and sizes may change with a newly qualified compiler.
import assert from 'node:assert/strict';

const target = 'wasm32-wasi-console';
const buffered = { mode: 'buffered', maxBytes: 1 << 20 };
const revision = 'ea1bcb14638a647c337194be4b7d02694b21e1df';
const fixture = 'INPUT numbers with a lowercase e, before, during and after ON';
const hashes = {
  original: {
    sourceSha256: '106019af5e3f5fdc84e84df560da048c6070fa29419517abfb78e819a12923a9',
    cSha256: 'd75bc9774c19702b8b70e33b17c5196b3907e5d21e1afe1de5496863b89bcdf5',
  },
  edited: {
    sourceSha256: 'f6bea8764e0dadb49099b183f750658ec0bf1a55eb022a3faf4255faed5b2cc8',
    cSha256: 'f07d22600266d70b4a951a01329a7230b3318c965fe1a49d76084eb43f4a09b3',
  },
};
const input = '44bc3bc4f00ceb8bdcd11d4440e1f6850636f1c939318ce29b64adac013d94d0';
const output = '? \r\n         1 2.5 4e2\r\n? \r\n      1000 0.25 4e2\r\n? \r\n       600\r\n? \r\n         7 8\r\n';
const runs = [
  { label: 'BBCSDL transcript', artifact: 'original', stdinSha256: input, stdout: output, stderr: '', exitCode: 0 },
  { label: 'changed input', artifact: 'original',
    stdinSha256: '299afe84623facabcacd6b676ebb7467a0b3fd51450cfea005402a82ebb25fdb',
    stdout: output.replace('600', '800'), stderr: '', exitCode: 0 },
  { label: 'early EOF', artifact: 'original',
    stdinSha256: 'c40948f3675316743aad7f44d25a6dc8d811f9ef653a34eeb0ea16cc2ab28e18',
    stdout: '? \r\n         1 2.5 4e2\r\n? \r\n      1000 0.25 4e2\r\n? ',
    stderr: 'BASIC line 6: end of input\n', exitCode: 1 },
  { label: 'changed source', artifact: 'edited', stdinSha256: input,
    stdout: output.replace('600', '601'), stderr: '', exitCode: 0 },
];

export function inputEvidenceRequired(manifest) {
  assert.ok(manifest && typeof manifest === 'object' && !Array.isArray(manifest),
    'crispbasic-input: expected a verified manifest');
  const profile = manifest.targets?.[target];
  if (profile === undefined) return false;
  assert.ok(profile && typeof profile === 'object' && !Array.isArray(profile),
    'crispbasic-input: invalid WASI target');
  if (!Object.hasOwn(profile, 'stdin')) return false;
  assert.deepEqual(profile.stdin, buffered, 'crispbasic-input: unsupported stdin capability');
  return true;
}

// The caller verifies the exact manifest bytes against pin before parsing it.
// This binds the consumer receipt to that manifest and its compiler revision.
export function verifyCrispBasicInput(report, manifest, pin) {
  assert.ok(inputEvidenceRequired(manifest), 'crispbasic-input: manifest does not advertise buffered stdin');
  assert.match(pin, /^[a-f0-9]{64}$/, 'crispbasic-input: invalid manifest pin');
  assert.match(manifest.version, /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/, 'crispbasic-input: invalid package version');
  assert.match(manifest.adapter, /^\d+\.\d+\.\d+$/, 'crispbasic-input: invalid adapter version');
  assert.match(manifest.inputs?.sourceRevision, /^[a-f0-9]{40}$/, 'crispbasic-input: invalid source revision');
  assert.ok(report && typeof report === 'object' && !Array.isArray(report), 'crispbasic-input: missing receipt');
  for (const [key, expected] of Object.entries({
    package: manifest.version, manifestSha256: pin, adapter: manifest.adapter,
    sourceRevision: manifest.inputs.sourceRevision, crispBasic: revision,
    target, numericProfile: 'binary64', case: fixture, pass: true,
  })) assert.equal(report[key], expected, 'crispbasic-input: different ' + key);

  for (const [name, expected] of Object.entries(hashes)) {
    const artifact = report[name];
    assert.ok(artifact && typeof artifact === 'object', 'crispbasic-input: missing ' + name + ' artifact');
    assert.equal(artifact.sourceSha256, expected.sourceSha256, 'crispbasic-input: different ' + name + ' source');
    assert.equal(artifact.cSha256, expected.cSha256, 'crispbasic-input: different ' + name + ' emitted C');
    assert.match(artifact.sha256, /^[a-f0-9]{64}$/, 'crispbasic-input: invalid ' + name + ' artifact digest');
    assert.ok(Number.isSafeInteger(artifact.bytes) && artifact.bytes > 0,
      'crispbasic-input: invalid ' + name + ' artifact size');
  }
  assert.notEqual(report.original.sha256, report.edited.sha256, 'crispbasic-input: source edit did not change artifact');
  assert.ok(Array.isArray(report.runs), 'crispbasic-input: missing runs');
  assert.equal(report.runs.length, runs.length, 'crispbasic-input: expected exactly four runs');
  for (const [i, { artifact, ...expected }] of runs.entries()) {
    assert.deepEqual(report.runs[i], { ...expected, sha256: report[artifact].sha256, truncated: false },
      'crispbasic-input: different ' + expected.label + ' result');
  }
  assert.deepEqual(report.diagnostic, {
    severity: 'error', code: 'syntax', message: 'expected ), found \n',
    filename: 'input.bas', line: 7, column: 13, basicLine: 7,
  }, 'crispbasic-input: different exporter diagnostic');
  return true;
}
