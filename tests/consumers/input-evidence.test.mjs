// Compiler-free acceptance and tamper controls. Fixture values are from the
// real INPUT receipt in PR #27's qualification (run 48982226125), checked
// independently against crispbasic@ea1bcb1's recorded BBCSDL case.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { inputEvidenceRequired, verifyCrispBasicInput } from './input-evidence.mjs';

const pin = 'bc4d7749b3b4c5e09ab2856c192eddfa8769f0a49c79a62a0193cdfb7528f0c0';
const manifest = {
  version: '0.0.0-ci.59491caa2751', adapter: '0.8.0',
  inputs: { sourceRevision: '59491caa2751037f8862f13b698c98f443922cea' },
  targets: { 'wasm32-wasi-console': { stdin: { mode: 'buffered', maxBytes: 1048576 } } },
};
const receipt = JSON.parse(readFileSync(new URL('./fixtures/crispbasic-input.json', import.meta.url)));

const reject = (edit, pattern = /crispbasic-input/) => {
  const report = structuredClone(receipt), pack = structuredClone(manifest);
  edit(report, pack);
  assert.throws(() => verifyCrispBasicInput(report, pack, pin), pattern);
};

test('only an absent stdin capability exempts the companion receipt', () => {
  assert.equal(inputEvidenceRequired(manifest), true);
  assert.equal(inputEvidenceRequired({ targets: {} }), false);
  assert.equal(inputEvidenceRequired({ targets: { 'wasm32-wasi-console': {} } }), false);
  for (const stdin of [null, undefined, false, 'buffered', {}, [],
    { mode: 'live', maxBytes: 1048576 }, { mode: 'buffered' },
    { mode: 'buffered', maxBytes: 1048577 }, { mode: 'buffered', maxBytes: '1048576' },
    { mode: 'buffered', maxBytes: 1048576, interactive: true }]) {
    assert.throws(() => inputEvidenceRequired({ targets: { 'wasm32-wasi-console': { stdin } } }),
      /unsupported stdin capability/);
  }
  assert.throws(() => inputEvidenceRequired(null), /verified manifest/);
  assert.throws(() => inputEvidenceRequired({ targets: { 'wasm32-wasi-console': null } }), /invalid WASI target/);
  reject((_r, pack) => delete pack.targets['wasm32-wasi-console'].stdin, /does not advertise/);
});

test('accepts the real input fixture and allows newly qualified compiler artifacts', () => {
  assert.equal(verifyCrispBasicInput(receipt, manifest, pin), true);
  const next = structuredClone(receipt), pack = structuredClone(manifest), nextPin = 'd'.repeat(64);
  next.package = pack.version = '0.6.0';
  next.adapter = pack.adapter = '0.9.0';
  next.sourceRevision = pack.inputs.sourceRevision = 'e'.repeat(40);
  next.manifestSha256 = nextPin;
  next.original.sha256 = 'a'.repeat(64);
  next.edited.sha256 = 'b'.repeat(64);
  next.original.bytes = 47000;
  next.edited.bytes = 47020;
  for (const run of next.runs) run.sha256 = run.label === 'changed source' ? next.edited.sha256 : next.original.sha256;
  assert.equal(verifyCrispBasicInput(next, pack, nextPin), true);
});

test('rejects missing receipts and wrong package, compiler or consumer provenance', () => {
  assert.throws(() => verifyCrispBasicInput(undefined, manifest, pin), /missing receipt/);
  assert.throws(() => verifyCrispBasicInput(receipt, manifest, 'not-a-pin'), /invalid manifest pin/);
  for (const [key, value] of Object.entries({
    package: '0.5.0', manifestSha256: 'f'.repeat(64), adapter: '0.7.0',
    sourceRevision: 'a'.repeat(40), crispBasic: 'b'.repeat(40), target: 'wasm32-console',
    numericProfile: 'binary32', case: 'different fixture', pass: 'true',
  })) reject(r => r[key] = value, new RegExp('different ' + key));
  reject((_r, pack) => delete pack.inputs.sourceRevision, /invalid source revision/);
  reject((_r, pack) => pack.adapter = 'development', /invalid adapter version/);
});

test('rejects omitted, duplicated, reordered and extra run cases', () => {
  reject(r => delete r.runs, /missing runs/);
  reject(r => r.runs.pop(), /exactly four/);
  reject(r => r.runs.push(structuredClone(r.runs[0])), /exactly four/);
  reject(r => r.runs[1] = structuredClone(r.runs[0]), /changed input result/);
  reject(r => [r.runs[0], r.runs[1]] = [r.runs[1], r.runs[0]], /BBCSDL transcript result/);
});

test('binds exact transcripts, input hashes, statuses and truncation for all four runs', () => {
  for (let i = 0; i < receipt.runs.length; i++) {
    reject(r => r.runs[i].stdout += '\n', /result/);
    reject(r => r.runs[i].stdinSha256 = 'c'.repeat(64), /result/);
    reject(r => r.runs[i].stderr += 'unexpected', /result/);
    reject(r => r.runs[i].exitCode = 42, /result/);
    reject(r => r.runs[i].truncated = true, /result/);
    reject(r => delete r.runs[i].truncated, /result/);
    reject(r => r.runs[i].error = 'runner failed', /result/);
  }
  reject(r => r.runs[2].exitCode = 0, /early EOF result/);
  reject(r => r.runs[2].stderr = 'BASIC line 7: end of input\n', /early EOF result/);
  reject(r => r.runs[2].stdout = '', /early EOF result/);
  reject(r => r.runs[1].stdout = r.runs[0].stdout, /changed input result/);
  reject(r => r.runs[3].stdout = r.runs[0].stdout, /changed source result/);
});

test('binds source and emitted C to the pinned original and edited fixture', () => {
  for (const name of ['original', 'edited']) {
    reject(r => delete r[name], /missing .* artifact/);
    reject(r => r[name].sourceSha256 = '0'.repeat(64), /source/);
    reject(r => r[name].cSha256 = '0'.repeat(64), /emitted C/);
  }
  reject(r => [r.original.sourceSha256, r.edited.sourceSha256] = [r.edited.sourceSha256, r.original.sourceSha256], /source/);
});

test('rejects malformed, empty and contradictory artifact evidence', () => {
  for (const name of ['original', 'edited']) {
    for (const digest of ['', 'a'.repeat(63), 'g'.repeat(64), null]) {
      reject(r => r[name].sha256 = digest, /artifact digest/);
    }
    for (const bytes of [0, -1, 0.5, '46544', null, Number.MAX_SAFE_INTEGER + 1]) {
      reject(r => r[name].bytes = bytes, /artifact size/);
    }
  }
  reject(r => r.edited.sha256 = r.original.sha256, /did not change artifact/);
  for (let i = 0; i < receipt.runs.length; i++) {
    reject(r => r.runs[i].sha256 = 'c'.repeat(64), /result/);
  }
  reject(r => r.runs[3].sha256 = r.original.sha256, /changed source result/);
});

test('requires the located failing-source diagnostic from the pinned exporter', () => {
  reject(r => delete r.diagnostic, /exporter diagnostic/);
  for (const [key, value] of Object.entries({ severity: 'warning', code: 'unsupported',
    message: 'other syntax error', filename: 'other.bas', line: 6, column: 12, basicLine: 6 })) {
    reject(r => r.diagnostic[key] = value, /exporter diagnostic/);
  }
});
