import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digest, stageCandidate } from '../packs/m68k/package.mjs';
import { verifyM68kEvidence } from './m68k-release.mjs';

const inputs = JSON.parse(readFileSync(new URL('../packs/m68k/inputs.json', import.meta.url), 'utf8'));
const dummyReader = (p) => Buffer.from('mock ' + p);

function makeFixture(t, { pending = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'm68k-rel-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const candidateDir = join(root, 'candidate');
  const { pin, sums, sumsText } = stageCandidate(candidateDir, dummyReader);

  const nativeReport = {
    schema: 'crispllvm-m68k-native/1',
    target: inputs.target,
    cases: Array.from({ length: 12 }, (_, i) => ({ index: i })),
    musashiExecutionPending: pending,
    vAmigaExecutionPending: pending,
    pass: true,
  };
  const browserReports = ['chromium', 'firefox', 'webkit'].map((engine) => ({
    schema: 'crispllvm-m68k-browser/1',
    engine,
    manifestSha256: pin,
    inventorySha256: sums.get('inventory.json'),
    checksumsSha256: digest(sumsText),
    casesMatched: 12,
    unexpectedNetworkRequests: 0,
    musashiExecutionPending: pending,
    vAmigaExecutionPending: pending,
    pass: true,
  }));
  return { candidateDir, nativeReport, browserReports, pin };
}

test('AMIGA-06 M68k release verifier accepts coherent development evidence and gates stable publication on Musashi/vAmiga', (t) => {
  const fx = makeFixture(t, { pending: true });
  const dev = verifyM68kEvidence({ ...fx, requireGuestExecution: false });
  assert.equal(dev.pin, fx.pin);
  assert.equal(dev.cases, 12);
  assert.equal(dev.guestExecutionVerified, false);

  assert.throws(() => verifyM68kEvidence({ ...fx, requireGuestExecution: true }), /Musashi\/vAmiga guest execution is still pending/);

  const full = makeFixture(t, { pending: false });
  const stable = verifyM68kEvidence({ ...full, requireGuestExecution: true });
  assert.equal(stable.guestExecutionVerified, true);
});

test('AMIGA-06 M68k release verifier rejects missing browser engine, offline leak, and pin drift', (t) => {
  const fx = makeFixture(t);
  assert.throws(
    () => verifyM68kEvidence({ ...fx, browserReports: fx.browserReports.slice(0, 2) }),
    /missing browser M68k report for webkit/,
  );

  const leaked = structuredClone(fx.browserReports);
  leaked[2].unexpectedNetworkRequests = 1;
  assert.throws(() => verifyM68kEvidence({ ...fx, browserReports: leaked }), /unexpected offline network traffic/);

  const drifted = structuredClone(fx.browserReports);
  drifted[1].manifestSha256 = '0'.repeat(64);
  assert.throws(() => verifyM68kEvidence({ ...fx, browserReports: drifted }), /manifest pin mismatch/);
});

test('AMIGA-06 M68k release verifier CLI validates report files and enforces --require-guest', (t) => {
  const fx = makeFixture(t, { pending: true });
  const dir = join(fx.candidateDir, '..');
  const write = (name, obj) => { const p = join(dir, name); writeFileSync(p, JSON.stringify(obj)); return p; };
  const args = [
    'scripts/m68k-release.mjs', 'verify', fx.candidateDir,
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
