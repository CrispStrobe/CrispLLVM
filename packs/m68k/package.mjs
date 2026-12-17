// Deterministic pack recipe for the optional AMIGA-06 M68k base-68000 pilot pack.
// Ships Clang (Wasm), freestanding crt0.o + audited compiler-rt builtins, pure-JS
// EM_68K static linker, base-68000 ISA validator, and self-contained adapter.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strip } from '../../scripts/bundle-adapter.mjs';
import { modes, projectLimits, proposedProfile, target } from './compiler.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => readFileSync(join(root, path));
const json = (value) => JSON.stringify(value, null, 2) + '\n';
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

const m68kInputs = JSON.parse(read('packs/m68k/inputs.json'));
const { name, version, license } = JSON.parse(read('packs/m68k/package.json'));
const lock = JSON.parse(read('lock/inputs.json'));

const tools = ['clang.wasm', 'clang.mjs'];
const notices = {
  compiler: 'notices/LLVM-LICENSE.TXT',
  adapter: 'notices/CrispLLVM-LICENSE',
  host: ['notices/EMSCRIPTEN-LICENSE.txt', 'notices/MUSL-COPYRIGHT.txt', 'notices/DLMALLOC.txt'],
};
const host = {
  'emscripten-runtime': { license: 'MIT OR NCSA', notice: notices.host[0] },
  musl: { license: 'MIT', notice: notices.host[1] },
  'llvm-runtimes': { license: m68kInputs.compiler.license, notice: notices.compiler },
  dlmalloc: { license: 'CC0-1.0', notice: notices.host[2] },
};
const runtime = {
  'crispllvm-m68k-crt0': { license, notice: notices.adapter, source: 'packs/m68k/fixture/crt0.S' },
  'llvm-compiler-rt-m68k': { license: m68kInputs.builtins.license, notice: notices.compiler },
};
const common = [
  'packages/core/llvm-core.mjs',
  'packages/core/llvm-navigation.mjs',
  'packages/core/package-loader.mjs',
  'packages/core/llvm-install.mjs',
  'packs/m68k/linker.mjs',
  'packs/m68k/isa.mjs',
  'packs/m68k/debug.mjs',
  'packs/m68k/compiler.mjs',
];
const modules = [
  ...common,
  'packs/m68k/host.mjs',
  'packs/m68k/browser-worker.mjs',
  'packs/m68k/client.mjs',
];
const profile = {
  packName: name,
  packVersion: version,
  compilerRevision: m68kInputs.compiler.commit,
};

export function runtimeMembers() {
  return [
    'crt0.o',
    'builtins/mulsi3.o',
    'builtins/divmodsi3.o',
    ...m68kInputs.builtins.files.map((f) => 'builtins/' + f.replace(/\.c$/, '.o')),
  ];
}

function bundle() {
  const shared = common.map((path) => strip(path)).join('\n');
  const worker = [
    shared,
    'const { packName, packVersion, compilerRevision } = ' + JSON.stringify(profile) + ';',
    strip('packs/m68k/browser-worker.mjs'),
  ].join('\n');
  return [
    '// CrispLLVM M68k adapter ' + version + ' · Apache-2.0',
    shared,
    'const EMBEDDED_WORKER_SOURCE = ' + JSON.stringify(worker) + ';',
    strip('packs/m68k/host.mjs'),
    'export { createCompiler, installPackage, inspectPackage, removePackage };',
    '',
  ].join('\n');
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
    files.push({
      path,
      bytes: Buffer.byteLength(bytes),
      sha256: sums.get('pack/' + path),
      inventory,
      license: spdx,
      ...extra,
    });
  };
  const notice = read('NOTICE');

  for (const path of tools) {
    member(path, input(path, 'm68k-wasm/' + path), 'compiler', m68kInputs.compiler.license, {
      embeds: Object.keys(host),
    });
  }
  for (const file of runtimeMembers()) {
    const path = 'runtime/' + target + '/' + file;
    const component = (file === 'crt0.o' || file === 'builtins/mulsi3.o' || file === 'builtins/divmodsi3.o')
      ? 'crispllvm-m68k-crt0'
      : 'llvm-compiler-rt-m68k';
    member(path, input(path, '.cache/m68k-runtime/' + file), 'target-runtime', runtime[component].license, {
      component,
    });
  }
  for (const [path, spdx] of [
    [notices.compiler, m68kInputs.compiler.license],
    [notices.host[0], host['emscripten-runtime'].license],
    [notices.host[1], host.musl.license],
  ]) {
    member(path, input(path, 'm68k-wasm/' + path), 'notice', spdx);
  }
  member(
    host.dlmalloc.notice,
    'Compiler host allocator: dlmalloc by Doug Lea (-sMALLOC=dlmalloc).\n' +
      'CC0-1.0 https://creativecommons.org/publicdomain/zero/1.0/\n',
    'notice',
    host.dlmalloc.license,
  );
  member(notices.adapter, read('LICENSE'), 'notice', license);
  member('notices/NOTICE', notice, 'notice', license);
  member('crispllvm-adapter.js', bundle(), 'crispllvm', license);

  const manifest = {
    schema: 'crispllvm-package/1',
    name,
    version,
    adapter: version,
    host: {
      triple: 'wasm32-unknown-emscripten',
      emscripten: lock.containers.build.emscripten,
      clang: { js: 'clang.mjs', wasm: 'clang.wasm' },
      maxMemoryBytes: 536870912,
    },
    inputs: { llvm: m68kInputs.compiler, buildContainer: lock.containers.build, ninja: lock.tools.ninja },
    targets: {
      [target]: {
        proposedRoadmapProfile: proposedProfile,
        compiler: m68kInputs.compiler.commit,
        profile: 'freestanding-c',
        cpu: m68kInputs.contract.cpu,
        endian: m68kInputs.contract.endian,
        linker: 'js-em68k-static',
        modes,
        projectLimits,
      },
    },
    licenses: { compilerHostComponents: host, targetRuntimeComponents: runtime },
    files,
  };
  stage('pack/manifest.json', json(manifest));
  const pin = sums.get('pack/manifest.json');

  for (const path of modules) stage('client/' + path, read(path));
  stage(
    'client/packs/m68k/profile.mjs',
    Object.entries({ ...profile, manifestSha256: pin })
      .map(([k, v]) => 'export const ' + k + ' = ' + JSON.stringify(v) + ';\n')
      .join(''),
  );
  stage('LICENSE', read('LICENSE'));
  stage('NOTICE', notice);
  stage('inputs.json', read('packs/m68k/inputs.json'));
  stage('README.md', read('packs/m68k/README.md'));

  const recipes = [
    'scripts/bundle-adapter.mjs',
    'scripts/inputs.mjs',
    ...['build-native.sh', 'build-wasm.sh', 'build-runtime.sh', 'qualify.mjs', 'package.mjs', 'package.json',
      'linker.mjs', 'isa.mjs', 'debug.mjs', 'compiler.mjs', 'fixture/crt0.S'].map((p) => 'packs/m68k/' + p),
  ];
  const inventory = {
    schema: 'crispllvm-m68k-inventory/1',
    name,
    version,
    target,
    manifestSha256: pin,
    build: {
      container: lock.containers.build,
      ninja: lock.tools.ninja,
      recipe: Object.fromEntries(recipes.map((path) => [path, digest(read(path))])),
    },
    tools,
    notices,
    runtime: runtimeMembers(),
    client: { license, notice: 'LICENSE', files: [...sums.keys()].filter((p) => p.startsWith('client/')) },
    modes,
    projectLimits,
    installedBytes: files.reduce((n, f) => n + f.bytes, 0),
  };
  stage('inventory.json', json(inventory));
  const sumsText = [...sums.keys()].sort().map((k) => sums.get(k) + '  ' + k + '\n').join('');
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

export function stageCandidate(dir, reader = read) {
  mkdirSync(dir);
  return recipe(
    (path, bytes) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), bytes, { flag: 'wx' });
    },
    (_, source) => reader(source),
  );
}

export function verifyCandidate(dir) {
  const actual = members(dir);
  const get = (path) => readFileSync(join(dir, path));
  const result = recipe(
    (path, bytes) => {
      assert.equal(digest(get(path)), digest(bytes), 'changed package file ' + path);
    },
    (path) => get('pack/' + path),
  );
  assert.deepEqual(actual, [...result.sums.keys(), 'SHA256SUMS'].sort(), 'unexpected package members');
  return result;
}
