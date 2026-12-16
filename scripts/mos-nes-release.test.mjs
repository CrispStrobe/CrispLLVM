import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digest, stageCandidate } from '../packs/mos/nes/package.mjs';
import { verifyNesEvidence } from './mos-nes-release.mjs';

const inputs = JSON.parse(readFileSync(new URL('../packs/mos/nes/inputs.json', import.meta.url), 'utf8'));
const dummyReader = (p) => Buffer.from(p === 'mos-wasm/revision.txt' ? inputs.compiler.commit : 'mock ' + p);

function makeFixture(t, { bwBoardNesExecutionPending = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'mos-nes-rel-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const candidateDir = join(root, 'candidate');
  const { pin, sums, sumsText } = stageCandidate(candidateDir, dummyReader);

  const nativeReport = {
    schema: 'crispllvm-mos-nes-native/1',
    target: inputs.target,
    oracle: inputs.oracle.sha256,
    sdk: inputs.sdk.commit,
    cases: Array.from({ length: 12 }, (_, i) => ({ index: i })),
    refusals: ['zp', 'ram', 'prg_rom', 'chr_rom'],
    directLinkMatches: 12,
    bwBoardNesExecutionPending,
    pass: true,
  };
  const browserReports = ['chromium', 'firefox', 'webkit'].map((engine) => ({
    schema: 'crispllvm-mos-nes-browser/1',
    engine,
    compiler: inputs.compiler.commit,
    sdk: inputs.sdk.commit,
    manifestSha256: pin,
    inventorySha256: sums.get('inventory.json'),
    checksumsSha256: digest(sumsText),
    casesMatched: 12,
    unexpectedNetworkRequests: 0,
    bwBoardNesExecutionPending,
    pass: true,
  }));
  return { candidateDir, nativeReport, browserReports, pin };
}

test('NES release verifier accepts coherent development evidence and blocks stable publication until guest execution lands', (t) => {
  const fx = makeFixture(t, { bwBoardNesExecutionPending: true });
  const dev = verifyNesEvidence({ ...fx, requireGuestExecution: false });
  assert.equal(dev.pin, fx.pin);
  assert.equal(dev.cases, 12);
  assert.equal(dev.guestExecutionVerified, false);

  // Stable publication MUST refuse while bw-board NES-02 execution is pending!
  assert.throws(() => verifyNesEvidence({ ...fx, requireGuestExecution: true }), /guest execution is still pending/);

  const full = makeFixture(t, { bwBoardNesExecutionPending: false });
  const stable = verifyNesEvidence({ ...full, requireGuestExecution: true });
  assert.equal(stable.guestExecutionVerified, true);
});

test('NES release verifier rejects missing browser engine, offline network leak, pin drift, and missing overflow refusal', (t) => {
  const fx = makeFixture(t);
  assert.throws(
    () => verifyNesEvidence({ ...fx, browserReports: fx.browserReports.slice(0, 2) }),
    /missing browser NES report for webkit/,
  );

  const leaked = structuredClone(fx.browserReports);
  leaked[1].unexpectedNetworkRequests = 1;
  assert.throws(() => verifyNesEvidence({ ...fx, browserReports: leaked }), /unexpected offline network traffic/);

  const drifted = structuredClone(fx.browserReports);
  drifted[0].manifestSha256 = '0'.repeat(64);
  assert.throws(() => verifyNesEvidence({ ...fx, browserReports: drifted }), /manifest pin mismatch/);

  const noRefusal = { ...fx.nativeReport, refusals: ['zp', 'ram', 'prg_rom'] };
  assert.throws(() => verifyNesEvidence({ ...fx, nativeReport: noRefusal }), /missing native NES overflow refusal for chr_rom/);
});

test('NES release verifier CLI validates report files and enforces --require-guest', (t) => {
  const fx = makeFixture(t, { bwBoardNesExecutionPending: true });
  const dir = join(fx.candidateDir, '..');
  const write = (name, obj) => { const p = join(dir, name); writeFileSync(p, JSON.stringify(obj)); return p; };
  const args = [
    'scripts/mos-nes-release.mjs', 'verify', fx.candidateDir,
    write('native.json', fx.nativeReport),
    write('chromium.json', fx.browserReports[0]),
    write('firefox.json', fx.browserReports[1]),
    write('webkit.json', fx.browserReports[2]),
  ];
  const out = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' }));
  assert.equal(out.pin, fx.pin);
  assert.equal(out.guestExecutionVerified, false);
  assert.throws(() => execFileSync(process.execPath, [...args, '--require-guest'], { stdio: 'pipe' }));
});
