#!/usr/bin/env node
// AMIGA-06 / RETRO-04 release evidence verifier for crispllvm-m68k.
// Verifies candidate pack integrity, native M68k oracle report, and
// Chromium/Firefox/WebKit offline browser reports, gating stable publication
// on real Musashi + vAmiga guest execution.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { digest, verifyCandidate } from '../packs/m68k/package.mjs';

const inputs = JSON.parse(readFileSync(new URL('../packs/m68k/inputs.json', import.meta.url), 'utf8'));
const REQUIRED_ENGINES = ['chromium', 'firefox', 'webkit'];

export function verifyM68kEvidence({
  candidateDir,
  nativeReport,
  browserReports,
  requireGuestExecution = false,
}) {
  const { pin, sums, sumsText, manifest, inventory } = verifyCandidate(candidateDir);
  const expectedInventorySha = sums.get('inventory.json');
  const expectedChecksumsSha = digest(sumsText);

  assert.equal(nativeReport?.schema, 'crispllvm-m68k-native/1', 'invalid native M68k report schema');
  assert.equal(nativeReport.pass, true, 'native M68k report did not pass');
  assert.equal(nativeReport.target, inputs.target, 'native M68k target mismatch');
  assert.equal(nativeReport.cases?.length, 12, 'expected 12 native M68k qualification cases');
  if (requireGuestExecution && (nativeReport.musashiExecutionPending || nativeReport.vAmigaExecutionPending)) {
    throw new Error('stable M68k release blocked: Musashi/vAmiga guest execution is still pending');
  }

  assert.ok(Array.isArray(browserReports), 'expected browserReports array');
  const byEngine = new Map();
  for (const report of browserReports) {
    assert.equal(report?.schema, 'crispllvm-m68k-browser/1', 'invalid browser M68k report schema');
    assert.equal(report.pass, true, `browser M68k report failed for ${report.engine}`);
    assert.ok(!byEngine.has(report.engine), `duplicate browser M68k report for ${report.engine}`);
    assert.equal(report.manifestSha256, pin, `manifest pin mismatch in ${report.engine}`);
    assert.equal(report.inventorySha256, expectedInventorySha, `inventory digest mismatch in ${report.engine}`);
    assert.equal(report.checksumsSha256, expectedChecksumsSha, `checksums digest mismatch in ${report.engine}`);
    assert.equal(report.casesMatched, nativeReport.cases.length, `case count mismatch in ${report.engine}`);
    assert.equal(report.unexpectedNetworkRequests, 0, `unexpected offline network traffic in ${report.engine}`);
    if (requireGuestExecution && (report.musashiExecutionPending || report.vAmigaExecutionPending)) {
      throw new Error(`stable M68k release blocked: ${report.engine} guest execution is still pending`);
    }
    byEngine.set(report.engine, report);
  }
  for (const engine of REQUIRED_ENGINES) {
    assert.ok(byEngine.has(engine), `missing browser M68k report for ${engine}`);
  }

  return {
    pin,
    version: manifest.version,
    inventorySha256: expectedInventorySha,
    checksumsSha256: expectedChecksumsSha,
    engines: REQUIRED_ENGINES,
    cases: nativeReport.cases.length,
    guestExecutionVerified: !nativeReport.musashiExecutionPending && !nativeReport.vAmigaExecutionPending,
    installedBytes: inventory.installedBytes,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, candidateDir, nativePath, chromiumPath, firefoxPath, webkitPath, ...rest] = process.argv.slice(2);
  if (cmd !== 'verify' || !candidateDir || !nativePath || !chromiumPath || !firefoxPath || !webkitPath) {
    console.error('usage: node scripts/m68k-release.mjs verify <candidateDir> <native.json> <chromium.json> <firefox.json> <webkit.json> [--require-guest]');
    process.exit(2);
  }
  const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
  const summary = verifyM68kEvidence({
    candidateDir,
    nativeReport: readJson(nativePath),
    browserReports: [readJson(chromiumPath), readJson(firefoxPath), readJson(webkitPath)],
    requireGuestExecution: rest.includes('--require-guest'),
  });
  console.log(JSON.stringify(summary, null, 2));
}
