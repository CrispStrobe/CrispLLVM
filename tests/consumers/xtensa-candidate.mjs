// A development package is accepted only with the complete qualification from
// this checkout. Public downloads keep their separately reviewed release pin.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { optionalRelease } from './optional-pages.mjs';
import { sha256 } from './pack.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const engines = ['chromium', 'firefox', 'webkit'];
const reports = ['native.json', 'tools.sha256', ...engines.map(engine => engine + '.json')].sort();

export function packageSource(values) {
  const { candidate, pack, evidence, family, version } = values;
  if (candidate !== undefined) {
    assert.ok(candidate && pack === undefined, '--candidate requires a directory and cannot use --pack');
    assert.ok(family === undefined || family === 'xtensa', '--candidate accepts a general main build or Xtensa qualification');
  }
  if (evidence !== undefined) {
    assert.ok(family === 'xtensa' && candidate && evidence, '--evidence requires an Xtensa --candidate');
  }
  if (candidate !== undefined || pack !== undefined) {
    assert.ok(!values['use-proxy'] && values['index-sha256'] === undefined,
      'local packages cannot use a proxy or deployment index');
  }
  if (family === 'xtensa' && candidate !== undefined) {
    assert.ok(evidence, 'Xtensa --candidate requires --evidence from the same qualification');
    assert.equal(version, undefined, 'Xtensa --candidate selects its own version');
    return 'development-candidate';
  }
  return candidate !== undefined ? 'main-build' : pack !== undefined ? 'local-pack' : 'pages';
}

export function verifyXtensaCandidate(dir, evidence) {
  assert.ok(dir && evidence, 'expected a candidate directory and complete qualification evidence');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const sourceRevision = git('rev-parse', 'HEAD');
  assert.match(sourceRevision, /^[a-f0-9]{40}$/);
  assert.equal(git('status', '--porcelain', '--untracked-files=no'), '',
    'commit tracked changes before verifying a development candidate');

  // The verifier regenerates the package recipe and checks every member, the
  // independent tool digest list, native results and all three browser reports.
  // Its input module owns argv, so invoke the existing environment-only CLI.
  const env = { ...process.env, XTENSA_CANDIDATE: resolve(dir), XTENSA_EVIDENCE: resolve(evidence) };
  for (const key of ['XTENSA_REQUEST', 'XTENSA_RUN', 'XTENSA_OUTPUT']) delete env[key];
  const verified = JSON.parse(execFileSync(process.execPath, ['scripts/xtensa-release.mjs'],
    { cwd: root, env, encoding: 'utf8', timeout: 60_000, stdio: 'pipe' }));
  const manifestBytes = readFileSync(join(dir, 'manifest.json'));
  assert.equal(sha256(manifestBytes), verified.manifestSha256, 'candidate changed after qualification verification');
  const manifest = JSON.parse(manifestBytes);
  assert.equal(manifest.version, verified.version);

  // Bind these extra controls to the exact evidence the verifier consumed.
  const bytes = new Map(reports.map(path => [path, readFileSync(join(evidence, path))]));
  const checksums = reports.map(path => sha256(bytes.get(path)) + '  ' + path + '\n').join('');
  assert.equal(sha256(checksums), verified.evidenceSha256, 'candidate evidence changed after verification');
  const reference = optionalRelease('xtensa');
  assert.equal(manifest.name, reference.name);
  assert.equal(sha256(bytes.get('native.json')), reference.reference.sha256,
    'candidate differs from the independent ESP32 native oracle');
  for (const engine of engines) {
    const report = JSON.parse(bytes.get(engine + '.json'));
    const images = report.cases.map(({ opt, factor, bytes, sha256 }) => ({ opt, factor, bytes, sha256 }));
    assert.deepEqual(images, reference.images.esp32, engine + ' differs from the reviewed ESP32 images');
  }
  return {
    release: { ...reference, version: manifest.version, commit: sourceRevision,
      pin: verified.manifestSha256, files: manifest.files.length,
      bytes: manifest.files.reduce((sum, file) => sum + file.bytes, 0) },
    qualification: { schema: 'crispllvm-xtensa-candidate/1', sourceRevision, ...verified },
  };
}
