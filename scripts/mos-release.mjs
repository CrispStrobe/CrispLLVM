// Promote an existing MOS browser qualification. Never rebuild the compiler
// during publication. The general v* release train has a separate identity.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest, verifyCandidate } from '../packs/mos/package.mjs';
import { modes } from '../packs/mos/compiler.mjs';

const load = path => JSON.parse(readFileSync(path, 'utf8'));
const engines = ['chromium', 'firefox', 'webkit'];
export function checkEvidence(pkg, native, reports) {
  const { manifest, inventory, pin, sums, sumsText } = pkg;
  const { llvm, sdk, oracle } = manifest.inputs;
  assert.equal(native.schema, 'crispllvm-mos-native/1');
  assert.equal(native.pass, true);
  assert.ok(native.compiler.includes(llvm.commit));
  assert.equal(native.sdk, sdk.commit);
  assert.equal(native.oracle, oracle.sha256);
  assert.equal(native.board, load('lock/inputs.json').harness['bw-board'].commit);
  assert.deepEqual(native.refusals, ['zp', 'ram', 'rom']);
  assert.equal(native.directLinkMatches, 6);
  assert.equal(native.cases.length, 6);
  for (const [i, ref] of native.cases.entries()) {
    const factor = 7 + i % 2;
    assert.deepEqual({ opt: ref.opt, lto: ref.lto }, modes[Math.floor(i / 2)]);
    assert.deepEqual([ref.factor, ref.result, ref.serial], [factor, 6 * factor, String(6 * factor) + '\n']);
    assert.match(ref.sha256, /^[a-f0-9]{64}$/);
  }
  assert.deepEqual(reports.map(r => r.engine), engines);
  for (const r of reports) {
    assert.equal(r.schema, 'crispllvm-mos-browser/1');
    assert.ok(r.pass === true && r.bundledAdapter === true && r.browser);
    assert.equal(r.compiler, llvm.commit);
    assert.equal(r.sdk, sdk.commit);
    assert.equal(r.inventorySha256, sums.get('inventory.json'));
    assert.equal(r.checksumsSha256, digest(sumsText));
    assert.equal(r.record.manifestSha256, pin);
    assert.equal(r.record.version, manifest.version);
    assert.equal(r.record.name, manifest.name);
    assert.equal(r.record.files, manifest.files.length);
    assert.equal(r.record.installedBytes, inventory.installedBytes);
    assert.equal(r.record.storage, 'indexeddb');
    assert.equal(r.cases.length, 6);
    r.cases.forEach((entry, i) => {
      for (const key of ['sha256', 'opt', 'factor', 'lto', 'serial', 'result', 'cycles',
        'vectors', 'hardwareStackFinal', 'softwareStackFinal']) {
        assert.deepEqual(entry[key], native.cases[i][key], r.engine + ' case ' + i + ' ' + key);
      }
    });
    assert.deepEqual([r.recovered.result, r.recovered.serial], [54, '54\n']);
    assert.deepEqual(r.projects.map(p => [p.units, p.lto, p.serial, p.result]),
      [[1, false, 'A', 17], [3, true, 'B', 23]]);
    for (const p of r.projects) assert.match(p.sha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(r.projects.map(p => p.sha256), reports[0].projects.map(p => p.sha256));
  }
}

export function prepare(dir, reports, output, request) {
  const pkg = verifyCandidate(dir);
  const { manifest, pin, sums } = pkg;
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(request.tag, 'mos-v' + manifest.version);
  assert.equal(request.manifestSha256, pin);
  assert.equal(request.checksumsSha256, digest(pkg.sumsText));
  const read = name => load(join(reports, name + '.json'));
  checkEvidence(pkg, read('mos-reference'), [read('mos-browser'), read('mos-browser-firefox'), read('mos-browser-webkit')]);
  const tools = readFileSync(join(reports, 'mos-tools.sha256'), 'utf8').trim().split('\n')
    .map(line => line.split(/\s+/));
  const files = new Map(tools.map(([hash, name]) => [name, hash]));
  for (const name of ['clang.mjs', 'clang.wasm', 'lld.mjs', 'lld.wasm']) {
    assert.equal(files.get(name), sums.get('pack/' + name));
  }
  mkdirSync(output);
  // GNU tar plus gzip -n yields the same bytes across checkout mtimes, owners
  // and artifact-download permissions. The SDK and browser client stay together.
  const archive = (base, name, paths) => {
    const tar = execFileSync('tar', ['--sort=name', '--format=gnu', '--mtime=@0', '--owner=0', '--group=0',
      '--numeric-owner', '--mode=a-x,a+X,u+rw,go+r,go-w', '-C', base, '-cf', '-', ...paths], { maxBuffer: 128 << 20 });
    writeFileSync(join(output, name + '.tar.gz'), execFileSync('gzip', ['-n', '-9'], { input: tar, maxBuffer: 128 << 20 }));
  };
  const stem = manifest.name + '-' + manifest.version;
  archive(dir, stem, ['.']);
  archive(reports, stem + '-evidence', ['mos-reference.json', 'mos-browser.json',
    'mos-browser-firefox.json', 'mos-browser-webkit.json', 'mos-tools.sha256']);
  for (const f of ['pack/manifest.json', 'inventory.json']) copyFileSync(join(dir, f), join(output, basename(f)));
  const checksums = readdirSync(output).sort().map(f => digest(readFileSync(join(output, f))) + '  ' + f + '\n');
  writeFileSync(join(output, 'SHA256SUMS'), checksums.join(''));
  console.log(request.tag, pin, '18 ROM matches and six additional project boots');
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  prepare(...process.argv.slice(2, 5), load('.github/mos-release.json'));
}
