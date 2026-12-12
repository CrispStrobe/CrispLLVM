// The file list for the optional W65C02 pack. Build and release verification
// share this recipe. No directory scans decide what belongs in a package.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strip } from '../../scripts/bundle-adapter.mjs';
import { target, modes, runtimeMembers, projectLimits } from './compiler.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = path => readFileSync(join(root, path));
const json = value => JSON.stringify(value, null, 2) + '\n';
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const { sdk, compiler, oracle } = JSON.parse(read('packs/mos/inputs.json'));
const { name, version, license } = JSON.parse(read('packs/mos/package.json'));
const lock = JSON.parse(read('lock/inputs.json'));
const tools = ['clang.wasm', 'lld.wasm', 'clang.mjs', 'lld.mjs'];
const notices = { compiler: 'notices/LLVM-MOS-LICENSE.TXT', sdk: 'notices/SDK-LICENSE',
  adapter: 'notices/CrispLLVM-LICENSE', host: ['notices/EMSCRIPTEN-LICENSE.txt', 'notices/MUSL-COPYRIGHT.txt', 'notices/DLMALLOC.txt'] };
const host = {
  'emscripten-runtime': { license: 'MIT OR NCSA', notice: notices.host[0] },
  musl: { license: 'MIT', notice: notices.host[1] },
  'llvm-runtimes': { license: compiler.license, notice: notices.compiler },
  dlmalloc: { license: 'CC0-1.0', notice: notices.host[2] },
};
const runtime = {
  'llvm-mos-sdk': { license: sdk.license, notice: notices.sdk },
  'crispllvm-halt': { license, notice: notices.adapter, source: 'packs/mos/fixture/halt.S' },
};
const common = ['packages/core/llvm-core.mjs', 'packages/core/llvm-navigation.mjs',
  'packages/core/package-loader.mjs', 'packages/core/llvm-install.mjs', 'packs/mos/compiler.mjs'];
const modules = [...common, 'packs/mos/host.mjs', 'packs/mos/browser-worker.mjs', 'packs/mos/client.mjs'];
const profile = { packName: name, packVersion: version, compilerRevision: compiler.commit,
  sdk: { commit: sdk.commit, startup: sdk.startup, linker: sdk.linker } };

// Embedding the manifest hash here would be circular. The consumer provides
// its trusted pin after verifying this module against the same manifest.
function bundle() {
  const shared = common.map(path => strip(path)).join('\n');
  const worker = [shared, 'const { packName, packVersion, compilerRevision, sdk } = ' + JSON.stringify(profile) + ';',
    strip('packs/mos/browser-worker.mjs')].join('\n');
  return ['// CrispLLVM Eater adapter ' + version + ' · Apache-2.0', shared,
    'const EMBEDDED_WORKER_SOURCE = ' + JSON.stringify(worker) + ';', strip('packs/mos/host.mjs'),
    'export { createCompiler, installPackage, inspectPackage, removePackage };', ''].join('\n');
}

function recipe(consume, input) {
  const sums = new Map();
  const stage = (path, data) => {
    assert.ok(!sums.has(path) && data.length > 0, 'duplicate or empty member ' + path);
    consume(path, data);
    sums.set(path, digest(data));
  };
  const files = [];
  const member = (path, bytes, inventory, spdx, extra = {}) => {
    stage('pack/' + path, bytes);
    files.push({ path, bytes: Buffer.byteLength(bytes), sha256: sums.get('pack/' + path),
      inventory, license: spdx, ...extra });
  };
  const notice = read('NOTICE') + '\nLLVM-MOS SDK Eater startup (reset.S, serial.S, systick.S)\n' +
    'Copyright (c) 2023 Rhys Weatherley\nSee notices/SDK-LICENSE in the compiler pack.\n';
  for (const path of tools) {
    member(path, input(path, 'mos-wasm/' + path), 'compiler', compiler.license, { embeds: Object.keys(host) });
  }
  for (const file of runtimeMembers(sdk)) {
    const path = 'runtime/' + target + '/' + file;
    const component = file === 'halt.S.o' ? 'crispllvm-halt' : 'llvm-mos-sdk';
    member(path, input(path, '.cache/mos-runtime/' + file), 'target-runtime', runtime[component].license, { component });
  }
  for (const [path, spdx] of [[notices.compiler, compiler.license], [notices.host[0], host['emscripten-runtime'].license],
    [notices.host[1], host.musl.license]]) {
    member(path, input(path, 'mos-wasm/' + path), 'notice', spdx);
  }
  member(host.dlmalloc.notice, 'Compiler host allocator: dlmalloc by Doug Lea (-sMALLOC=dlmalloc).\n' +
    'CC0-1.0 https://creativecommons.org/publicdomain/zero/1.0/\n', 'notice', host.dlmalloc.license);
  member(notices.sdk, input(notices.sdk, '.cache/mos-runtime/SDK-LICENSE'), 'notice', sdk.license);
  member(notices.adapter, read('LICENSE'), 'notice', license);
  member('notices/NOTICE', notice, 'notice', license);
  member('crispllvm-adapter.js', bundle(), 'crispllvm', license);
  const manifest = {
    schema: 'crispllvm-package/1', name, version, adapter: version,
    host: { triple: 'wasm32-unknown-emscripten', emscripten: lock.containers.build.emscripten,
      clang: { js: 'clang.mjs', wasm: 'clang.wasm' }, lld: { js: 'lld.mjs', wasm: 'lld.wasm', flavor: 'ld.lld' },
      maxMemoryBytes: 536870912 },
    inputs: { llvm: compiler, sdk, oracle, buildContainer: lock.containers.build, ninja: lock.tools.ninja },
    targets: { [target]: { compiler: compiler.commit, sdk: sdk.commit, profile: 'freestanding-c', cpu: 'mosw65c02',
      machine: 'EATER6502', image: { format: 'rom', base: 32768, bytes: 32768 }, modes, projectLimits } },
    licenses: { compilerHostComponents: host, targetRuntimeComponents: runtime }, files,
  };
  stage('pack/manifest.json', json(manifest));
  const pin = sums.get('pack/manifest.json');
  for (const path of modules) stage('client/' + path, read(path));
  stage('client/packs/mos/profile.mjs', Object.entries({ ...profile, manifestSha256: pin })
    .map(([k, v]) => 'export const ' + k + ' = ' + JSON.stringify(v) + ';\n').join(''));
  stage('LICENSE', read('LICENSE'));
  stage('NOTICE', notice);
  stage('inputs.json', read('packs/mos/inputs.json'));
  stage('README.md', read('packs/mos/README.md'));
  const recipes = ['scripts/bundle-adapter.mjs', 'scripts/inputs.mjs', ...['build-inputs.mjs', 'build-wasm.sh',
    'qualify.mjs', 'check-browser.mjs', 'package.mjs', 'package.json', 'fixture/halt.S'].map(p => 'packs/mos/' + p)];
  const inventory = { schema: 'crispllvm-mos-inventory/1', name, version, target, manifestSha256: pin,
    build: { container: lock.containers.build, ninja: lock.tools.ninja,
      recipe: Object.fromEntries(recipes.map(path => [path, digest(read(path))])) },
    tools, notices, sdkRuntime: runtimeMembers(sdk).filter(p => p !== 'halt.S.o'), localRuntime: ['halt.S.o'],
    client: { license, notice: 'LICENSE', files: [...sums.keys()].filter(p => p.startsWith('client/')) },
    modes, projectLimits, installedBytes: files.reduce((n, f) => n + f.bytes, 0) };
  stage('inventory.json', json(inventory));
  const sumsText = [...sums.keys()].sort().map(k => sums.get(k) + '  ' + k + '\n').join('');
  consume('SHA256SUMS', sumsText);
  return { sums, sumsText, pin, manifest, inventory };
}

function members(dir) {
  const list = [];
  for (const path of readdirSync(dir, { recursive: true })) {
    const stat = lstatSync(join(dir, path));
    if (stat.isDirectory()) continue;
    assert.ok(stat.isFile(), 'non-file member ' + path);
    list.push(path);
  }
  return list.sort();
}

// The optional reader allows local tests with deliberately tiny inputs.
export function stageCandidate(dir, reader = read) {
  assert.equal(reader('mos-wasm/revision.txt').toString().trim(), compiler.commit);
  mkdirSync(dir);
  return recipe((path, bytes) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), bytes, { flag: 'wx' });
  }, (_, source) => reader(source));
}

// Verify using the source checkout and the tested package, without requiring
// the compiler build tree. Compare the returned hashes to the browser receipts.
export function verifyCandidate(dir) {
  const actual = members(dir);
  const get = path => readFileSync(join(dir, path));
  const result = recipe((path, bytes) => {
    assert.equal(digest(get(path)), digest(bytes), 'changed package file ' + path);
  }, path => get('pack/' + path));
  assert.deepEqual(actual, [...result.sums.keys(), 'SHA256SUMS'].sort(), 'unexpected package members');
  return result;
}
