// Validate the two external browser receipts without claiming device identity.
// This checks consistency, not authenticity. The caller must supply a reviewed pin.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function verifyManualReceipts(online, offline, manifest, pin) {
  const require = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const sha = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
  const keys = (value, names) => value && typeof value === 'object' &&
    Object.keys(value).length === names.length && names.every((name) => Object.hasOwn(value, name));
  const nonnegative = (n) => Number.isFinite(n) && n >= 0;
  require(sha(pin), 'Expected a lowercase SHA-256 manifest pin');
  require(manifest?.name === 'crispllvm-wasm-minimal' && typeof manifest.version === 'string' &&
    manifest.version && Array.isArray(manifest.files) && manifest.files.length > 0 &&
    manifest.files.every((f) => typeof f.path === 'string' && Number.isSafeInteger(f.bytes) && f.bytes >= 0),
    'Invalid general compiler manifest');
  const header = manifest.files.find((f) => f.path.startsWith('resource/'))?.path;
  require(header, 'Manifest has no resource header for the damage case');
  const bytes = manifest.files.reduce((sum, f) => sum + f.bytes, 0);
  const matchPack = (p) => p?.name === manifest.name && p.version === manifest.version && p.manifestSha256 === pin;
  const reports = [online, offline];
  for (const [i, report] of reports.entries()) {
    require(report?.suite === ['llvm01', 'offline'][i] && report.pass === true, 'Missing or failed receipt');
    require(matchPack(report.package), 'Receipt package does not match the reviewed manifest');
    const op = report.operator;
    require(typeof op?.label === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(op.label) &&
      Number.isInteger(op.samples) && op.samples >= 1 && op.samples <= 200 &&
      op.shortRun === (op.samples < 20) &&
      typeof op.startedAt === 'string' && typeof op.finishedAt === 'string' &&
      Number.isFinite(Date.parse(op.startedAt)) && Date.parse(op.finishedAt) >= Date.parse(op.startedAt),
      'Invalid operator metadata');
    const browser = report.browser;
    require(browser?.name === 'external' && browser.version === 'see userAgent' &&
      typeof browser.userAgent === 'string' && browser.userAgent.trim() &&
      [true, false, null].includes(browser.webdriver), 'Invalid external-browser metadata');
  }
  const op = online.operator;
  require(['label', 'samples', 'startedAt', 'shortRun'].every((k) => op[k] === offline.operator[k]) &&
    Date.parse(online.operator.finishedAt) <= Date.parse(offline.operator.finishedAt) &&
    ['name', 'version', 'userAgent', 'webdriver'].every((k) => online.browser[k] === offline.browser[k]),
    'Receipts do not belong to the same operator session and browser');
  const samples = op.samples;
  const checkCases = (report, names) => {
    require(Array.isArray(report.checks) && report.checks.length === names.length &&
      report.checks.every((c, i) => c?.name === names[i] && c.pass === true),
      `Missing, duplicate, reordered or failed checks in ${report.phase || report.suite}`);
    return report.checks;
  };
  const artifacts = ['original-O0', 'header-edited-O0', 'original-O2', 'header-edited-O2'];
  const onlineCases = checkCases(online, [
    'original -O0 returns 42', 'header-edited -O0 returns 48',
    'original -O2 returns 42', 'header-edited -O2 returns 48',
    '-O0 and -O2 agree on both fixtures', 'header edit changes the artifact',
    'missing include is reported as compile/missing-include',
    'syntax error is reported as compile/compile-error',
    'undefined symbol is reported as link/undefined-symbol',
    'a successful build after failures returns 42 with the original bytes',
  ]);
  require(keys(online.artifacts, artifacts) && artifacts.every((name, i) =>
    sha(online.artifacts[name]) && onlineCases[i].sha256 === online.artifacts[name] &&
    onlineCases[i].got === (i % 2 ? 48 : 42) && Number.isSafeInteger(onlineCases[i].bytes) &&
    onlineCases[i].bytes > 0), 'Online artifact or fixture result mismatch');
  // The optimizer may emit identical bytes at both levels, but the same
  // two-file program cannot change its length or answer for a given digest.
  const seen = new Map();
  for (const c of onlineCases.slice(0, 4)) {
    const prior = seen.get(c.sha256);
    require(!prior || (prior.got === c.got && prior.bytes === c.bytes), 'Conflicting artifact evidence');
    seen.set(c.sha256, c);
  }
  const original = online.artifacts['original-O0'];
  require(onlineCases[9].got === 42 && onlineCases[9].sha256 === original, 'Recovery artifact mismatch');
  for (const [i, code] of ['missing-include', 'compile-error', 'undefined-symbol'].entries()) {
    const c = onlineCases[6 + i];
    const stage = i === 2 ? 'link' : 'compile';
    require(c.artifact === false && c.ranPrevious === false && c.stage === stage &&
      c.diagnostic?.code === code && c.diagnostic.stage === stage, 'Invalid error journey evidence');
  }
  require(offline.storage === 'indexeddb' && keys(offline.phases, ['install', 'offline', 'recover']),
    'Missing IndexedDB phases');
  for (const [name, phase] of Object.entries(offline.phases)) {
    require(phase?.phase === name && phase.storage === 'indexeddb' && phase.pass === true,
      `Invalid phase metadata: ${name}`);
  }
  const install = offline.phases.install;
  const installCases = checkCases(install, [
    'an interrupted install is refused and leaves nothing behind',
    'a stopped install is abandoned and leaves nothing behind',
    'install verifies and records the package',
    'the installed package compiles the fixture',
  ]);
  require(installCases.slice(0, 2).every((c) => Array.isArray(c.leftovers) && c.leftovers.length === 0),
    'Interrupted or stopped install left records behind');
  const validRecord = (record) => matchPack(record) && record.storage === 'indexeddb' &&
    typeof record.cacheName === 'string' && /^crispllvm-t7-[0-9a-f-]{36}$/.test(record.cacheName) &&
    record.files === manifest.files.length && record.installedBytes === bytes;
  require(validRecord(install.install) && validRecord(installCases[2].record) &&
    install.install.cacheName === installCases[2].record.cacheName, 'Installed manifest or storage record mismatch');
  const measured = offline.phases.offline;
  const measuredCases = checkCases(measured, [
    'the package server is unreachable', 'the installation survived the reload',
    `${samples} cold starts from the cache return 42 offline`,
    `${samples} warm builds return 42 offline`, 'every successful build is byte-identical',
    'a changed member is a package error naming lld.wasm',
    `a truncated member is a package error naming ${header}`,
    'a missing member is a package error naming clang.mjs',
  ]);
  // offlinePhase records status for every HTTP response, including errors.
  require(measuredCases[0].status === undefined, 'Package server responded during the offline phase');
  require(measuredCases.slice(2, 4).every((c) => Array.isArray(c.failures) && c.failures.length === 0),
    'Cold or warm sample failures are present');
  require(keys(measuredCases[4].artifacts, [original]) && measuredCases[4].artifacts[original] === 2 * samples,
    'Offline artifacts do not match every measured online original');
  const validStats = (s) => s?.n === samples && ['min', 'p50', 'p95', 'max'].every((k) => nonnegative(s[k])) &&
    s.min <= s.p50 && s.p50 <= s.p95 && s.p95 <= s.max;
  require(['readyMs', 'firstBuildMs', 'totalMs', 'moduleCompileMs'].every((k) =>
    validStats(measured.timing?.cold?.[k])) && validStats(measured.timing?.warm?.totalMs),
    'Missing, invalid or inconsistent timing samples');
  const retries = measured.engineRetries;
  require(retries?.builds === 2 * samples && Array.isArray(retries.retries) && retries.count === retries.retries.length,
    'Inconsistent engine retry evidence');
  // The manual fixture invokes each of these tools once per input per
  // measured build. The default limit permits one retry per invocation.
  const remaining = new Map([['clang main.c', retries.builds], ['clang scale.c', retries.builds],
    ['lld out.wasm', retries.builds]]);
  for (const retry of retries.retries) {
    require(typeof retry?.trap === 'string' && retry.trap.trim() &&
      typeof retry.tool === 'string' && typeof retry.input === 'string', 'Malformed engine retry');
    const key = retry.tool + ' ' + retry.input;
    require(remaining.get(key) > 0, 'Unexpected or excessive engine retries');
    remaining.set(key, remaining.get(key) - 1);
  }
  checkCases(offline.phases.recover, [
    'the damaged installation is still refused', 'reinstalling repairs it', 'remove deletes the installation',
  ]);
  require(offline.size?.files === manifest.files.length && offline.size.installedBytes === bytes &&
    Number.isSafeInteger(offline.size.brotliBytes) && offline.size.brotliBytes > 0,
    'Package size does not match manifest inventory');
  return {
    package: { name: manifest.name, version: manifest.version, manifestSha256: pin },
    checks: 25, samples: { cold: samples, warm: samples }, originalSha256: original,
    operator: op.label, userAgent: online.browser.userAgent, webdriver: online.browser.webdriver,
    engineRetries: retries.count,
    coldP50Ms: measured.timing.cold.totalMs.p50, coldP95Ms: measured.timing.cold.totalMs.p95,
    warmP50Ms: measured.timing.warm.totalMs.p50, warmP95Ms: measured.timing.warm.totalMs.p95,
    eligibleForDeviceReview: samples >= 20 && online.browser.webdriver === false,
  };
}

export function readPinnedManifest(path, pin) {
  const bytes = readFileSync(path);
  if (createHash('sha256').update(bytes).digest('hex') !== pin) throw new Error('Manifest bytes do not match the reviewed pin');
  return JSON.parse(bytes.toString('utf8'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [manifestPath, pin, onlinePath, offlinePath, mode, ...extra] = process.argv.slice(2);
    if (!manifestPath || !pin || !onlinePath || !offlinePath || (mode !== undefined && mode !== '--allow-smoke') || extra.length) {
      throw new Error('Usage: node tests/browser/verify-manual.mjs <manifest.json> <reviewed-sha256> <llvm01.json> <offline.json> [--allow-smoke]');
    }
    const manifest = readPinnedManifest(manifestPath, pin);
    const result = verifyManualReceipts(JSON.parse(readFileSync(onlinePath, 'utf8')), JSON.parse(readFileSync(offlinePath, 'utf8')), manifest, pin);
    console.log(JSON.stringify(result, null, 2));
    if (!result.eligibleForDeviceReview && mode !== '--allow-smoke') throw new Error('Smoke or automated run: not eligible for device review');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
