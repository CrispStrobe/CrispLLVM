// A development build is staged exclusively from this list. The native
// reference supplies five rebuilt members. Never walk its input or test tree.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strip } from '../../scripts/bundle-adapter.mjs';
import { target, modes, profiles, runtimeMembers, projectLimits } from './compiler.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = path => readFileSync(join(root, path));
const json = value => JSON.stringify(value, null, 2) + '\n';
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const { compiler, oracle, builtins } = JSON.parse(read('packs/z80/inputs.json'));
const { name, version, license } = JSON.parse(read('packs/z80/package.json'));
const { containers, tools } = JSON.parse(read('lock/inputs.json'));
const profile = { packName: name, packVersion: version, compilerRevision: compiler.commit };
const host = {
  'emscripten-runtime': { license: 'MIT OR NCSA', notice: 'notices/EMSCRIPTEN-LICENSE.txt' },
  musl: { license: 'MIT', notice: 'notices/MUSL-COPYRIGHT.txt' },
  'llvm-runtimes': { license: compiler.license, notice: 'notices/LLVM-Z80-LICENSE.TXT' },
  dlmalloc: { license: 'CC0-1.0', notice: 'notices/DLMALLOC.txt' },
};
const runtime = {
  'z80-builtins': { license: builtins.selected, notice: 'notices/Z80-BUILTINS-LICENSE' },
  'crispllvm-startup': { license, notice: 'notices/CrispLLVM-LICENSE' },
};
const common = ['packages/core/llvm-core.mjs', 'packages/core/llvm-navigation.mjs',
  'packages/core/package-loader.mjs', 'packages/core/llvm-install.mjs', 'packs/z80/compiler.mjs'];
const modules = [...common, 'packs/z80/image.mjs', 'packs/z80/host.mjs', 'packs/z80/browser-worker.mjs', 'packs/z80/client.mjs'];

export function bundledWorker() {
  return [...common, 'packs/z80/image.mjs'].map(p => strip(p)).join('\n') +
    '\nconst { packName, packVersion, compilerRevision } = ' + JSON.stringify(profile) + ';\n' +
    strip('packs/z80/browser-worker.mjs');
}

// A consumer verifies the adapter against the pinned manifest before import.
// Only the modular client outside the pack can embed that digest.
function bundle() {
  return ['// CrispLLVM Z80 adapter ' + version + ' · Apache-2.0', ...common.map(p => strip(p)),
    'const EMBEDDED_WORKER_SOURCE = ' + JSON.stringify(bundledWorker()) + ';',
    strip('packs/z80/host.mjs'), 'export { createCompiler, installPackage, inspectPackage, removePackage };', ''].join('\n');
}

function buildInput(path) {
  const bytes = read(path);
  if (path === 'z80-wasm/' + runtime['z80-builtins'].notice) {
    assert.equal(digest(bytes), builtins.files.LICENSE.sha256, 'unexpected builtins license');
  }
  return bytes;
}

export function stageCandidate(dir, input = buildInput) {
  const native = JSON.parse(input('.cache/z80-reference.json'));
  assert.ok(native.pass && native.schema === 'crispllvm-z80-native/2' && native.projectMatches === 12 &&
    native.oracle === oracle.sha256 && native.version.includes(compiler.commit), 'missing native Z80 qualification');
  const tool = path => input('z80-wasm/' + path);
  assert.equal(tool('revision.txt').toString().trim(), compiler.commit, 'wrong LLVM-Z80 revision');
  mkdirSync(dir);
  const sums = new Map();
  const files = [];
  function stage(path, bytes) {
    assert.ok(!sums.has(path) && bytes.length, 'duplicate or empty member ' + path);
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), bytes, { flag: 'wx' });
    sums.set(path, digest(bytes));
  }
  function member(path, bytes, inventory, license, extra = {}) {
    stage('pack/' + path, bytes);
    files.push({ path, bytes: Buffer.byteLength(bytes), sha256: sums.get('pack/' + path), inventory, license, ...extra });
  }
  for (const path of ['clang.wasm', 'lld.wasm', 'clang.mjs', 'lld.mjs']) {
    member(path, tool(path), 'compiler', compiler.license, { embeds: Object.keys(host) });
  }
  for (const file of runtimeMembers) {
    const component = file === 'helpers.a' ? 'z80-builtins' : 'crispllvm-startup';
    const bytes = input('.cache/z80-runtime/' + file);
    assert.equal(digest(bytes), native.runtimeHashes[file], 'runtime differs from native reference: ' + file);
    member('runtime/' + target + '/' + file, bytes, 'target-runtime', runtime[component].license, { component });
  }
  for (const { notice, license } of [host['llvm-runtimes'], host['emscripten-runtime'], host.musl, runtime['z80-builtins']]) {
    member(notice, tool(notice), 'notice', license);
  }
  member('notices/LLVM-Z80-NOTICE', tool('notices/LLVM-Z80-NOTICE'), 'notice', compiler.license);
  member(host.dlmalloc.notice, 'dlmalloc by Doug Lea (-sMALLOC=dlmalloc)\nCC0-1.0 https://creativecommons.org/publicdomain/zero/1.0/\n',
    'notice', host.dlmalloc.license);
  member(runtime['crispllvm-startup'].notice, read('LICENSE'), 'notice', license);
  member('notices/NOTICE', read('NOTICE'), 'notice', license);
  member('crispllvm-adapter.js', bundle(), 'crispllvm', license);
  const manifest = {
    schema: 'crispllvm-package/1', name, version, adapter: version,
    host: { triple: 'wasm32-unknown-emscripten', emscripten: containers.build.emscripten,
      clang: { js: 'clang.mjs', wasm: 'clang.wasm' }, lld: { js: 'lld.mjs', wasm: 'lld.wasm', flavor: 'ld.lld' },
      maxMemoryBytes: 536870912 },
    inputs: { llvm: compiler, builtins, oracle, buildContainer: containers.build, ninja: tools.ninja },
    targets: { [target]: { compiler: compiler.commit, cpu: 'z80', language: 'freestanding-c11', modes, profiles, projectLimits,
      images: { bench: { format: 'rom', base: 0, maxBytes: 0x8000 }, cpm: { format: 'com', base: 0x100, maxBytes: 0xde00 } } } },
    licenses: { compilerHostComponents: host, targetRuntimeComponents: runtime }, files,
  };
  stage('pack/manifest.json', json(manifest));
  const pin = sums.get('pack/manifest.json');
  for (const path of modules) stage('client/' + path, read(path));
  stage('client/packs/z80/profile.mjs', Object.entries({ ...profile, manifestSha256: pin })
    .map(([k, v]) => 'export const ' + k + ' = ' + JSON.stringify(v) + ';\n').join(''));
  for (const p of ['NOTICE', 'LICENSE']) stage(p, read(p));
  for (const p of ['inputs.json', 'README.md']) stage(p, read('packs/z80/' + p));
  const recipes = ['scripts/inputs.mjs', 'scripts/bundle-adapter.mjs', ...['build-inputs.mjs', 'build-wasm.sh',
    'qualify.mjs', 'check-browser.mjs', 'offline.mjs', 'package.mjs', 'package.json', 'fixture/boot.s', 'fixture/cpm.s',
    'fixture/bench.ld', 'fixture/cpm.ld'].map(p => 'packs/z80/' + p)];
  const inventory = { schema: 'crispllvm-z80-inventory/1', name, version, target, manifestSha256: pin,
    recipe: Object.fromEntries(recipes.map(path => [path, digest(read(path))])),
    runtime: native.runtimeHashes, client: modules, installedBytes: files.reduce((n, f) => n + f.bytes, 0) };
  stage('inventory.json', json(inventory));
  const sumsText = [...sums.keys()].sort().map(k => sums.get(k) + '  ' + k + '\n').join('');
  stage('SHA256SUMS', sumsText);
  return { sums, pin, manifest, inventory };
}

// Compare against the original staging digests, including the checksum list.
// A modified package cannot authorize itself by rewriting SHA256SUMS.
export function verifyCandidate(dir, sums) {
  const members = readdirSync(dir, { recursive: true, withFileTypes: true });
  const paths = [];
  for (const file of members) {
    if (file.isDirectory()) continue;
    assert.ok(file.isFile(), 'non-file member ' + file.name);
    const path = relative(dir, join(file.parentPath, file.name));
    assert.equal(digest(readFileSync(join(dir, path))), sums.get(path), 'unexpected or changed member ' + path);
    paths.push(path);
  }
  assert.deepEqual(paths.sort(), [...sums.keys()].sort(), 'missing package members');
}
