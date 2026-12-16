#!/usr/bin/env node
// NES-01c / RETRO-04 release evidence verifier for crispllvm-mos-nes.
// Verifies that the staged NES candidate pack, native Linux oracle report, and
// Chromium/Firefox/WebKit offline browser reports all bind to the exact same
// manifest pin, inventory, checksums, and locked compiler/SDK inputs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { digest, verifyCandidate } from '../packs/mos/nes/package.mjs';

const inputs = JSON.parse(readFileSync(new URL('../packs/mos/nes/inputs.json', import.meta.url), 'utf8'));
const REQUIRED_ENGINES = ['chromium', 'firefox', 'webkit'];
const REQUIRED_REFUSALS = ['zp', 'ram', 'prg_rom', 'chr_rom'];

export function verifyNesEvidence({
  candidateDir,
  nativeReport,
  browserReports,
  requireGuestExecution = false,
}) {
  const { pin, sums, sumsText, manifest, inventory } = verifyCandidate(candidateDir);
  const expectedInventorySha = sums.get('inventory.json');
  const expectedChecksumsSha = digest(sumsText);

  assert.equal(nativeReport?.schema, 'crispllvm-mos-nes-native/1', 'invalid native NES report schema');
  assert.equal(nativeReport.pass, true, 'native NES report did not pass');
  assert.equal(nativeReport.oracle, inputs.oracle.sha256, 'native NES oracle digest mismatch');
  assert.equal(nativeReport.sdk, inputs.sdk.commit, 'native NES SDK commit mismatch');
  assert.equal(nativeReport.cases?.length, 12, 'expected 12 native NES qualification cases');
  assert.equal(nativeReport.directLinkMatches, 12, 'direct ld.lld parity incomplete');
  for (const region of REQUIRED_REFUSALS) {
    assert.ok(nativeReport.refusals?.includes(region), `missing native NES overflow refusal for ${region}`);
  }
  if (requireGuestExecution && nativeReport.bwBoardNesExecutionPending) {
    throw new Error('stable NES release blocked: bw-board NES-02 guest execution is still pending');
  }

  assert.ok(Array.isArray(browserReports), 'expected browserReports array');
  const byEngine = new Map();
  for (const report of browserReports) {
    assert.equal(report?.schema, 'crispllvm-mos-nes-browser/1', 'invalid browser NES report schema');
    assert.equal(report.pass, true, `browser NES report failed for ${report.engine}`);
    assert.ok(!byEngine.has(report.engine), `duplicate browser NES report for ${report.engine}`);
    assert.equal(report.compiler, inputs.compiler.commit, `compiler mismatch in ${report.engine}`);
    assert.equal(report.sdk, inputs.sdk.commit, `SDK mismatch in ${report.engine}`);
    assert.equal(report.manifestSha256, pin, `manifest pin mismatch in ${report.engine}`);
    assert.equal(report.inventorySha256, expectedInventorySha, `inventory digest mismatch in ${report.engine}`);
    assert.equal(report.checksumsSha256, expectedChecksumsSha, `checksums digest mismatch in ${report.engine}`);
    assert.equal(report.casesMatched, nativeReport.cases.length, `case count mismatch in ${report.engine}`);
    assert.equal(report.unexpectedNetworkRequests, 0, `unexpected offline network traffic in ${report.engine}`);
    if (requireGuestExecution && report.bwBoardNesExecutionPending) {
      throw new Error(`stable NES release blocked: ${report.engine} guest execution is still pending`);
    }
    byEngine.set(report.engine, report);
  }
  for (const engine of REQUIRED_ENGINES) {
    assert.ok(byEngine.has(engine), `missing browser NES report for ${engine}`);
  }

  return {
    pin,
    version: manifest.version,
    inventorySha256: expectedInventorySha,
    checksumsSha256: expectedChecksumsSha,
    engines: REQUIRED_ENGINES,
    cases: nativeReport.cases.length,
    guestExecutionVerified: !nativeReport.bwBoardNesExecutionPending,
    installedBytes: inventory.installedBytes,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, candidateDir, nativePath, chromiumPath, firefoxPath, webkitPath, ...rest] = process.argv.slice(2);
  if (cmd !== 'verify' || !candidateDir || !nativePath || !chromiumPath || !firefoxPath || !webkitPath) {
    console.error('usage: node scripts/mos-nes-release.mjs verify <candidateDir> <native.json> <chromium.json> <firefox.json> <webkit.json> [--require-guest]');
    process.exit(2);
  }
  const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
  const summary = verifyNesEvidence({
    candidateDir,
    nativeReport: readJson(nativePath),
    browserReports: [readJson(chromiumPath), readJson(firefoxPath), readJson(webkitPath)],
    requireGuestExecution: rest.includes('--require-guest'),
  });
  console.log(JSON.stringify(summary, null, 2));
}
