// Verify the exact package and reports from one ESP32 browser qualification.
// Publication only archives those bytes; it never rebuilds or changes a version.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cacheNameFor } from '../packages/core/llvm-install.mjs';
import { checkReference } from '../packs/xtensa/compare.mjs';
import { digest, stageEsp32 } from '../packs/xtensa/package.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const load = path => JSON.parse(readFileSync(path, 'utf8'));
const { compiler } = load(join(root, 'packs/xtensa/inputs.json'));
const engines = ['chromium', 'firefox', 'webkit'];
const reports = ['native.json', 'tools.sha256', ...engines.map(e => e + '.json')];
const toolFiles = ['clang.wasm', 'lld.wasm', 'clang.mjs', 'lld.mjs', 'notices/CLANG-LICENSE.TXT',
  'notices/LLD-LICENSE.TXT', 'notices/LLVM-XTENSA-LICENSE.TXT', 'notices/DLMALLOC.txt',
  'notices/EMSCRIPTEN-LICENSE.txt', 'notices/MUSL-COPYRIGHT.txt'];
const positive = n => Number.isSafeInteger(n) && n > 0;
const checksumList = (dir, paths) => [...paths].sort()
  .map(path => digest(readFileSync(join(dir, path))) + '  ' + path + '\n').join('');

function checkImageIdentities(cases) {
  const seen = new Map();
  for (const { opt, sha256, nativeBytes, nativeSha256, ...image } of cases) {
    if (seen.has(sha256)) assert.deepEqual(image, seen.get(sha256), 'contradictory ELF digest');
    else seen.set(sha256, image);
  }
}

// Reject links before reading anything through them, including empty extra
// directories and linked roots. Neither reports nor the payload may escape.
function tree(dir, prefix = '') {
  assert.ok(lstatSync(dir).isDirectory(), 'non-directory input ' + dir);
  const files = [], directories = [];
  for (const name of readdirSync(dir).sort()) {
    const path = prefix + name, full = join(dir, name), stat = lstatSync(full);
    assert.ok(stat.isFile() || stat.isDirectory(), 'non-file member ' + path);
    if (stat.isFile()) files.push(path);
    else {
      directories.push(path);
      const nested = tree(full, path + '/');
      files.push(...nested.files);
      directories.push(...nested.directories);
    }
  }
  return { files: files.sort(), directories: directories.sort() };
}

function checkNative(ref) {
  checkReference(ref);
  assert.ok(ref.tools.clang.includes(compiler.tag));
  assert.ok(ref.tools.lld.startsWith('Espressif LLD ' + compiler.tag.slice(4).split('_')[0] + ' '));
  assert.match(ref.tools.bootSha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(ref.errors).sort(), ['DRAM', 'IRAM', 'missing', 'noSdk']);
  assert.match(ref.errors.missing, /undefined symbol: calc/);
  for (const area of ['IRAM', 'DRAM']) assert.match(ref.errors[area], new RegExp("region '" + area + "': overflowed by [1-9][0-9]* bytes"));
  assert.match(ref.errors.noSdk, /invalid\.c:1:10:.*'stdio.h' file not found/);
  const iram = 0x40080000, dram = 0x3ffb0000;
  for (const [i, c] of ref.cases.entries()) {
    for (const key of ['sha256', 'iramSha256', 'dramSha256']) assert.match(c[key], /^[0-9a-f]{64}$/, key);
    assert.ok(positive(c.bytes) && positive(c.iramBytes) && c.iramBytes <= 128 * 1024);
    assert.ok([4, 36].includes(c.dramBytes) && c.bytes > c.iramBytes + c.dramBytes);
    assert.deepEqual([c.uart, c.calls, c.products], [c.result + '\n', 9,
      [-32768, -257, -8, -1, 0, 1, 256, 32767].map(n => n * c.factor)]);
    assert.ok(positive(c.steps) && c.steps <= 4096);
    assert.ok(positive(c.stackBytes) && c.stackBytes % 16 === 0 && c.stackBytes <= 4096 - 64);
    const s = c.symbols;
    assert.deepEqual(Object.keys(s).sort(), ['_start', 'bw_halt', '__bss_start', '__bss_end', '__stack_top',
      'main', 'result', 'products', 'calc', 'scale'].sort());
    assert.ok(Object.values(s).every(n => Number.isSafeInteger(n) && n >= 0));
    assert.deepEqual([s._start, s.scale, s.__bss_start, s.result, s.products, s.__bss_end, s.__stack_top],
      [iram + 12, dram, dram + c.dramBytes, dram + c.dramBytes, dram + c.dramBytes + 4,
        dram + c.dramBytes + 36, 0x3ffe0000]);
    assert.ok(s.bw_halt > s._start && s.bw_halt + 3 < s.main && s.main < s.calc &&
      s.calc < iram + c.iramBytes && s.main % 4 === 0 && s.calc % 4 === 0);
    const r = c.relocations;
    assert.deepEqual(Object.keys(r).sort(), ['R_XTENSA_32', 'R_XTENSA_SLOT0_OP', 'call8', 'j', 'l32r'].sort());
    assert.ok(positive(r.R_XTENSA_32) && positive(r.l32r));
    assert.deepEqual([r.call8, r.j, r.R_XTENSA_SLOT0_OP], [1, 1, r.l32r + 2]);
    if (i % 2) {
      assert.equal(c.iramSha256, ref.cases[i - 1].iramSha256, 'header edit changed instructions');
      assert.notEqual(c.dramSha256, ref.cases[i - 1].dramSha256, 'header edit did not change data');
    }
  }
  checkImageIdentities(ref.cases);
}

function checkBrowser(pkg, native, nativeBytes, report, engine) {
  const { manifest, manifestSha256: pin } = pkg;
  assert.equal(report.schema, 'crispllvm-xtensa-browser/1');
  assert.deepEqual([report.pass, report.engine, report.offlineReload, report.unexpected], [true, engine, true, 0]);
  assert.ok(typeof report.browser === 'string' && report.browser.length);
  assert.deepEqual([report.compiler, report.board, report.simulator, report.nativeSha256],
    [compiler.commit, native.board, native.engine, digest(nativeBytes)]);
  const r = report.record;
  assert.deepEqual([r.cacheName, r.storage, r.manifestSha256, r.name, r.version, r.files, r.installedBytes],
    [cacheNameFor(pin), 'indexeddb', pin, manifest.name, manifest.version, manifest.files.length,
      manifest.files.reduce((sum, f) => sum + f.bytes, 0)]);
  const patterns = [/main\.c:1:10:.*'stdio.h' file not found/, /undefined symbol: calc/,
    /region 'DRAM': overflowed by 488 bytes/, /^ESP32 compiler busy$/, /^ESP32 compiler stopped$/];
  assert.equal(report.refusals.length, patterns.length);
  report.refusals.forEach((value, i) => assert.match(value, patterns[i], engine + ' refusal ' + i));
  assert.equal(report.cases.length, native.cases.length);
  return report.cases.map(({ stats, ...result }, i) => {
    assert.deepEqual(stats.map(s => s.tool), ['clang', 'clang', 'clang', 'lld']);
    assert.ok(stats.every(s => Number.isFinite(s.runMs) && s.runMs >= 0 &&
      (s.memoryBytes === null || positive(s.memoryBytes) && s.memoryBytes <= manifest.host.maxMemoryBytes)));
    const { bytes, sha256, nativeBytes: observedBytes, nativeSha256, ...image } = result;
    const { bytes: expectedBytes, sha256: expectedSha256, ...expectedImage } = native.cases[i];
    assert.ok(positive(bytes) && bytes > image.iramBytes + image.dramBytes);
    assert.match(sha256, /^[0-9a-f]{64}$/);
    assert.deepEqual([observedBytes, nativeSha256, image], [expectedBytes, expectedSha256, expectedImage],
      engine + ' native comparison ' + i);
    return result;
  });
}

function verify(dir, evidence, staged) {
  const members = tree(dir);
  const pkg = stageEsp32(staged, path => {
    if (path === 'xtensa-wasm/revision.txt') return Buffer.from(compiler.commit + '\n');
    assert.ok(path.startsWith('xtensa-wasm/'));
    return readFileSync(join(dir, path.slice('xtensa-wasm/'.length)));
  });
  assert.deepEqual(members, tree(staged), 'unexpected package members');
  // The recipe supplies the runtime, adapter, manifest and project notices.
  // Only the compiled tools and their own notices come from the candidate.
  for (const path of members.files) {
    assert.equal(digest(readFileSync(join(dir, path))), digest(readFileSync(join(staged, path))), 'changed member ' + path);
  }
  const tools = toolFiles.map(f => digest(readFileSync(join(staged, f))) + '  ' + f);
  tools.push(digest(compiler.commit + '\n') + '  revision.txt');
  assert.deepEqual(readFileSync(join(evidence, 'tools.sha256'), 'utf8').trimEnd().split('\n').sort(), tools.sort(),
    'different tool tree');
  const nativeBytes = readFileSync(join(evidence, 'native.json'));
  const native = JSON.parse(nativeBytes);
  checkNative(native);
  let first;
  for (const engine of engines) {
    const cases = checkBrowser(pkg, native, nativeBytes, load(join(evidence, engine + '.json')), engine);
    checkImageIdentities([...native.cases, ...cases]);
    if (first) assert.deepEqual(cases, first, 'different browser ELFs');
    else first = cases;
  }
  return { ...pkg, files: members.files };
}

function checkRequest(request, run, version, pins) {
  assert.match(version, /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/,
    'qualify a stable package before preparing release assets');
  assert.equal(request.tag, 'xtensa-v' + version);
  assert.match(request.commit, /^[a-f0-9]{40}$/);
  assert.ok(positive(request.run));
  for (const [key, value] of Object.entries(pins)) assert.equal(request[key], value, key);
  assert.deepEqual([run.id, run.head_sha, run.status, run.conclusion], [request.run, request.commit, 'completed', 'success']);
  for (const repository of [run.repository, run.head_repository]) assert.equal(repository.full_name, 'CrispStrobe/CrispLLVM');
  assert.equal(run.path, '.github/workflows/xtensa-browser.yml');
  execFileSync('git', ['merge-base', '--is-ancestor', request.commit, 'HEAD'], { cwd: root });
  execFileSync('git', ['diff', '--quiet', request.commit, '--', '.github/workflows/xtensa-browser.yml',
    'packs/xtensa', 'lock/inputs.json', 'package-lock.json', 'packages/core', 'scripts/inputs.mjs',
    'scripts/bundle-adapter.mjs', 'LICENSE', 'NOTICE'], { cwd: root });
}

function archive(base, destination, paths) {
  execFileSync('tar', ['--format=gnu', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner', '--mode=0644',
    '--hard-dereference', '--no-recursion', '-C', base, '-cf', destination, '--', ...[...paths].sort()]);
  execFileSync('gzip', ['-n', '-9', destination]);
}

export function prepare(dir, evidence, release) {
  const work = mkdtempSync(join(release ? dirname(resolve(release.output)) : tmpdir(), 'xtensa-prepare-'));
  try {
    assert.deepEqual(tree(evidence), { files: [...reports].sort(), directories: [] }, 'unexpected evidence members');
    const copied = join(work, 'reports');
    mkdirSync(copied);
    for (const path of reports) copyFileSync(join(evidence, path), join(copied, path));
    const staged = join(work, 'package');
    const { manifest, manifestSha256, files } = verify(dir, copied, staged);
    const pins = { manifestSha256, evidenceSha256: digest(checksumList(copied, reports)) };
    if (release) {
      const { request, run, output } = release;
      checkRequest(request, run, manifest.version, pins);
      assert.ok(!existsSync(output), 'output already exists');
      const assets = join(work, 'assets');
      mkdirSync(assets);
      const stem = join(assets, manifest.name + '-' + manifest.version);
      archive(staged, stem + '.tar', files);
      archive(copied, stem + '-evidence.tar', reports);
      copyFileSync(join(staged, 'manifest.json'), join(assets, 'manifest.json'));
      writeFileSync(join(assets, 'SHA256SUMS'), checksumList(assets, readdirSync(assets)));
      renameSync(assets, output);
    }
    return { version: manifest.version, ...pins };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  // The shared input module owns positional CLI arguments. Use environment
  // paths here, as the ESP32 browser harness does, so imports cannot consume them.
  const { XTENSA_CANDIDATE: dir, XTENSA_EVIDENCE: evidence, XTENSA_REQUEST: request,
    XTENSA_RUN: run, XTENSA_OUTPUT: output } = process.env;
  assert.ok(dir && evidence, 'set XTENSA_CANDIDATE and XTENSA_EVIDENCE');
  assert.ok([request, run, output].every(Boolean) || [request, run, output].every(v => v === undefined),
    'set XTENSA_REQUEST, XTENSA_RUN and XTENSA_OUTPUT together');
  console.log(JSON.stringify(prepare(dir, evidence, output ? { request: load(request), run: load(run), output } : null), null, 2));
}
