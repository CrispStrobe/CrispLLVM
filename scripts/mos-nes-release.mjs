#!/usr/bin/env node
// NES-01c / RETRO-04 release evidence verifier for crispllvm-mos-nes.
// Verifies that the staged NES candidate pack, native Linux oracle report, and
// Chromium/Firefox/WebKit offline browser reports all bind to the exact same
// manifest pin, inventory, checksums, and locked compiler/SDK inputs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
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

// Package a verified NES candidate and its four qualification reports into
// reproducible GNU tar.gz release assets with SHA256SUMS (matching mos-release.mjs).
export function prepareNesRelease(candidateDir, reportsDir, outputDir, request) {
  const pkg = verifyCandidate(candidateDir);
  const { manifest, pin, sums } = pkg;
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/, 'release version must be stable semver (no -dev)');
  assert.equal(request.tag, 'mos-nes-v' + manifest.version, 'release tag mismatch');
  assert.equal(request.manifestSha256, pin, 'release manifest pin mismatch');
  assert.equal(request.checksumsSha256, digest(pkg.sumsText), 'release checksums mismatch');

  const readJson = (name) => JSON.parse(readFileSync(join(reportsDir, name + '.json'), 'utf8'));
  verifyNesEvidence({
    candidateDir,
    nativeReport: readJson('mos-nes-reference'),
    browserReports: [
      readJson('mos-nes-browser'),
      readJson('mos-nes-browser-firefox'),
      readJson('mos-nes-browser-webkit'),
    ],
    requireGuestExecution: true,
  });

  const tools = readFileSync(join(reportsDir, 'mos-nes-tools.sha256'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => line.split(/\s+/));
  const toolHashes = new Map(tools.map(([hash, name]) => [name, hash]));
  for (const name of ['clang.mjs', 'clang.wasm', 'lld.mjs', 'lld.wasm']) {
    assert.equal(toolHashes.get(name), sums.get('pack/' + name), `tool digest mismatch for ${name}`);
  }

  mkdirSync(outputDir, { recursive: true });
  const archive = (base, stem, paths) => {
    const tar = execFileSync(
      'tar',
      [
        '--sort=name', '--format=gnu', '--mtime=@0', '--owner=0', '--group=0',
        '--numeric-owner', '--mode=a-x,a+X,u+rw,go+r,go-w', '-C', base, '-cf', '-', ...paths,
      ],
      { maxBuffer: 128 << 20 },
    );
    writeFileSync(join(outputDir, stem + '.tar.gz'), execFileSync('gzip', ['-n', '-9'], { input: tar, maxBuffer: 128 << 20 }));
  };

  const stem = `${manifest.name}-${manifest.version}`;
  archive(candidateDir, stem, ['.']);
  archive(reportsDir, `${stem}-evidence`, [
    'mos-nes-reference.json',
    'mos-nes-browser.json',
    'mos-nes-browser-firefox.json',
    'mos-nes-browser-webkit.json',
    'mos-nes-tools.sha256',
  ]);
  for (const f of ['pack/manifest.json', 'inventory.json']) {
    copyFileSync(join(candidateDir, f), join(outputDir, basename(f)));
  }
  const checksums = readdirSync(outputDir).sort().map((f) => digest(readFileSync(join(outputDir, f))) + '  ' + f + '\n');
  writeFileSync(join(outputDir, 'SHA256SUMS'), checksums.join(''));
  return { tag: request.tag, pin, stem };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'verify') {
    const [candidateDir, nativePath, chromiumPath, firefoxPath, webkitPath, ...rest] = args;
    if (!candidateDir || !nativePath || !chromiumPath || !firefoxPath || !webkitPath) {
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
  } else if (cmd === 'prepare') {
    const [candidateDir, reportsDir, outputDir, requestPath] = args;
    if (!candidateDir || !reportsDir || !outputDir || !requestPath) {
      console.error('usage: node scripts/mos-nes-release.mjs prepare <candidateDir> <reportsDir> <outputDir> <request.json>');
      process.exit(2);
    }
    const summary = prepareNesRelease(candidateDir, reportsDir, outputDir, JSON.parse(readFileSync(requestPath, 'utf8')));
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.error('usage: node scripts/mos-nes-release.mjs <verify|prepare> ...');
    process.exit(2);
  }
}
