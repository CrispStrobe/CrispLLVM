// Verify the two artifacts of one Z80 browser run. With a reviewed request
// and the successful run's GitHub metadata, also prepare local release assets.
// No rebuild, version substitution, tag creation or network access.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cacheNameFor } from '../packages/core/llvm-install.mjs';
import { modes, profiles, runtimeMembers } from '../packs/z80/compiler.mjs';
import { digest, stageCandidate, verifyCandidate } from '../packs/z80/package.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const load = path => JSON.parse(readFileSync(path, 'utf8'));
const board = load(join(root, 'lock/inputs.json')).harness['bw-board'].commit;
const { compiler, builtins, oracle } = load(join(root, 'packs/z80/inputs.json'));
const engines = ['chromium', 'firefox', 'webkit'];
const tools = ['clang.wasm', 'lld.wasm', 'clang.mjs', 'lld.mjs', 'notices/EMSCRIPTEN-LICENSE.txt',
  'notices/MUSL-COPYRIGHT.txt', 'notices/LLVM-Z80-LICENSE.TXT', 'notices/LLVM-Z80-NOTICE', 'notices/Z80-BUILTINS-LICENSE'];
const reportFiles = ['z80-reference.json', 'z80-tools.sha256', ...engines.map(e => 'z80-browser-' + e + '.json')];
const checksumList = (dir, files) => [...files].sort().map(f => digest(readFileSync(join(dir, f))) + '  ' + f + '\n').join('');
const positive = n => Number.isSafeInteger(n) && n > 0;

function checkNative(ref) {
  assert.equal(ref.schema, 'crispllvm-z80-native/2');
  assert.equal(ref.pass, true);
  assert.equal(ref.projectMatches, 12);
  assert.ok(ref.version.includes(compiler.commit));
  assert.equal(ref.oracle, oracle.sha256);
  assert.equal(ref.board, board);
  assert.deepEqual(ref.cpus, compiler.reportedCPUs);
  assert.deepEqual(ref.objects, Object.keys(builtins.files).filter(f => f.endsWith('.asm')).map(f => f.replace(/asm$/, 'o')));
  assert.deepEqual(ref.refusals, ['RAM', 'ROM', 'TPA']);
  assert.deepEqual(Object.keys(ref.runtimeHashes).sort(), [...runtimeMembers].sort());
  for (const script of ['bench.ld', 'cpm.ld']) {
    assert.equal(ref.runtimeHashes[script], digest(readFileSync(join(root, 'packs/z80/fixture', script))));
  }
  const cases = [];
  assert.deepEqual([ref.cases.length, ref.cpm.length], [6, 6]);
  for (let i = 0; i < 6; ++i) {
    const factor = 7 + i % 2;
    const bench = ref.cases[i], cpm = ref.cpm[i];
    assert.deepEqual([bench.result, bench.latch, bench.vectors, bench.reads, bench.stackFinal],
      [6 * factor, 6 * factor, 10, 1, 0xfffe]);
    assert.deepEqual(bench.entries, { calc: 11, div: 11, udiv: 11, mul: 11 });
    assert.ok(positive(bench.cycles) && bench.stackLow >= 0xfc00 && bench.stackLow < bench.stackFinal);
    assert.deepEqual(cpm.runs.map(r => [r.arg, r.result, r.output, r.calls, r.bssBefore, r.bssAfter]), [
      ['6', 6 * factor, 6 * factor + '\r\n', 1, 0xa5, 6 * factor],
      ['7', 5 * factor, 5 * factor + '\r\n', 1, 6 * factor, 5 * factor],
      ['0', 0xffff, '?', 0, 5 * factor, 0], ['1', 0xfffe, '!', 1, 0, (37 * factor) & 255],
    ]);
    assert.ok(cpm.runs.every(r => r.warmBoot === true && positive(r.cycles) && r.stackLow >= 0xe000 && r.stackLow <= 0xe400));
    for (const [index, { symbols, ...result }] of [bench, cpm].entries()) {
      assert.deepEqual([result.opt, result.factor, symbols._start], [modes[Math.floor(i / 2)], factor, index ? 0x100 : 0]);
      assert.match(result.sha256, /^[0-9a-f]{64}$/);
      assert.ok(positive(result.bytes) && result.bytes <= (index ? 0xde00 : 0x8000));
      cases.push({ profile: profiles[index], ...result });
    }
  }
  return cases;
}

function checkBrowser({ manifest, inventory, pin, sums }, cases, report, engine) {
  assert.equal(report.schema, 'crispllvm-z80-browser/1');
  assert.deepEqual([report.engine, report.pass, report.unexpected, report.recovered], [engine, true, 0, 54]);
  assert.ok(typeof report.browser === 'string' && report.browser.length);
  assert.equal(report.compiler, compiler.commit);
  assert.equal(report.board, board);
  assert.equal(report.checksumsSha256, sums.get('SHA256SUMS'));
  assert.equal(report.inventorySha256, sums.get('inventory.json'));
  const record = report.record;
  assert.deepEqual([record.cacheName, record.storage, record.manifestSha256, record.name, record.version,
    record.files, record.installedBytes], [cacheNameFor(pin), 'indexeddb', pin, manifest.name, manifest.version,
    manifest.files.length, inventory.installedBytes]);
  function observed({ stats, ...result }) {
    assert.deepEqual(stats.map(s => s.tool), ['clang', 'clang', 'lld']);
    assert.ok(stats.every(s => Number.isFinite(s.runMs) && s.runMs >= 0 &&
      (s.memoryBytes === null || positive(s.memoryBytes) && s.memoryBytes <= manifest.host.maxMemoryBytes)));
    return result;
  }
  assert.deepEqual(report.cases.map(observed), cases, engine + ' native comparison');
  assert.deepEqual(report.bundled.map(observed), cases.filter(r => r.opt === '-Os' && r.factor === 7),
    engine + ' single-file adapter');
}

// Replay the allowlist from this checkout. Only build outputs can come from
// the downloaded candidate. The client, Worker, manifest and inventory must
// match the local recipe byte for byte, including the embedded client pin.
function verify(dir, evidence, staged) {
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    assert.ok(entry.isFile() || entry.isDirectory(), 'non-file package member ' + entry.name);
  }
  const native = readFileSync(join(evidence, 'z80-reference.json'));
  const cases = checkNative(JSON.parse(native));
  const pkg = stageCandidate(staged, path => {
    if (path === '.cache/z80-reference.json') return native;
    if (path === 'z80-wasm/revision.txt') return Buffer.from(compiler.commit + '\n');
    const file = path.replace(/^z80-wasm\//, '').replace(/^\.cache\/z80-runtime\//, 'runtime/z80/');
    const data = readFileSync(join(dir, 'pack', file));
    if (file.endsWith('.wasm')) {
      assert.ok(WebAssembly.validate(data) && data.includes(compiler.commit) && data.includes(compiler.repository),
        'invalid or unversioned ' + file);
    }
    if (file === 'notices/Z80-BUILTINS-LICENSE') assert.equal(digest(data), builtins.files.LICENSE.sha256);
    return data;
  });
  verifyCandidate(dir, pkg.sums);
  const toolHashes = tools.map(f => pkg.sums.get('pack/' + f) + '  ' + f);
  toolHashes.push(digest(compiler.commit + '\n') + '  revision.txt');
  assert.deepEqual(readFileSync(join(evidence, 'z80-tools.sha256'), 'utf8').trimEnd().split('\n').sort(),
    toolHashes.sort(), 'different tool tree');
  for (const engine of engines) {
    checkBrowser(pkg, cases, load(join(evidence, 'z80-browser-' + engine + '.json')), engine);
  }
  return pkg;
}

function archive(base, dest, paths) {
  // Write tar directly to disk so a large Wasm compiler cannot exhaust a
  // child-process output buffer. Include only explicitly verified files.
  execFileSync('tar', ['--format=gnu', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner', '--mode=0644',
    '--hard-dereference', '--no-recursion', '-C', base, '-cf', dest, '--', ...[...paths].sort()]);
  execFileSync('gzip', ['-n', '-9', dest]);
}

function checkRequest(request, run, version, pins) {
  assert.match(version, /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/, 'qualify a stable package before preparing release assets');
  assert.equal(request.tag, 'z80-v' + version);
  assert.match(request.commit, /^[a-f0-9]{40}$/);
  assert.ok(positive(request.run));
  for (const [key, value] of Object.entries(pins)) assert.equal(request[key], value, key);
  assert.equal(run.id, request.run);
  assert.equal(run.head_sha, request.commit);
  for (const repo of [run.repository, run.head_repository]) assert.equal(repo.full_name, 'CrispStrobe/CrispLLVM');
  assert.equal(run.path, '.github/workflows/z80-browser.yml');
  assert.equal(run.conclusion, 'success');
  execFileSync('git', ['merge-base', '--is-ancestor', request.commit, 'HEAD'], { cwd: root });
  execFileSync('git', ['diff', '--quiet', request.commit, '--', '.github/workflows/z80-browser.yml', 'packs/z80',
    'lock/inputs.json', 'package-lock.json', 'packages/core', 'scripts/inputs.mjs', 'scripts/bundle-adapter.mjs'], { cwd: root });
}

export function prepare(dir, evidence, release) {
  const work = mkdtempSync(join(release ? dirname(resolve(release.output)) : tmpdir(), 'z80-prepare-'));
  try {
    const staged = join(work, 'package'), reports = join(work, 'reports');
    assert.deepEqual(readdirSync(evidence).sort(), [...reportFiles].sort(), 'unexpected evidence files');
    mkdirSync(reports);
    for (const file of reportFiles) {
      assert.ok(lstatSync(join(evidence, file)).isFile(), 'non-file report');
      copyFileSync(join(evidence, file), join(reports, file));
    }
    const { pin, sums, manifest } = verify(dir, reports, staged);
    const pins = { manifestSha256: pin, checksumsSha256: sums.get('SHA256SUMS'),
      evidenceSha256: digest(checksumList(reports, reportFiles)) };
    if (release) {
      const { output, request, run } = release;
      checkRequest(request, run, manifest.version, pins);
      assert.ok(!existsSync(output), 'output already exists');
      const assets = join(work, 'assets');
      mkdirSync(assets);
      const stem = join(assets, manifest.name + '-' + manifest.version);
      archive(staged, stem + '.tar', sums.keys());
      archive(reports, stem + '-evidence.tar', reportFiles);
      for (const file of ['pack/manifest.json', 'inventory.json']) copyFileSync(join(staged, file), join(assets, basename(file)));
      writeFileSync(join(assets, 'SHA256SUMS'), checksumList(assets, readdirSync(assets)));
      renameSync(assets, output);
    }
    return { version: manifest.version, ...pins };
  } finally {
    rmSync(work, { force: true, recursive: true });
  }
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  assert.ok(args.length === 2 || args.length === 5, 'expected candidate evidence [request.json run.json output]');
  const [dir, evidence, request, run, output] = args;
  console.log(JSON.stringify(prepare(dir, evidence, output ? { request: load(request), run: load(run), output } : null), null, 2));
}
