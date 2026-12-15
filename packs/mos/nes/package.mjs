// Deterministic pack recipe for the optional NES NROM (Ricoh 2A03) pack.
// Reuses the exact locked LLVM-MOS Wasm Clang/LLD binaries while staging only
// audited NES NROM runtime objects, archives, linker scripts and notices.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strip } from '../../../scripts/bundle-adapter.mjs';
import { modes, projectLimits, proposedProfile, runtimeMembers, target } from './compiler.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (path) => readFileSync(join(root, path));
const json = (value) => JSON.stringify(value, null, 2) + '\n';
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

const { sdk, compiler, oracle, contract } = JSON.parse(read('packs/mos/nes/inputs.json'));
const { name, version, license } = JSON.parse(read('packs/mos/nes/package.json'));
const lock = JSON.parse(read('lock/inputs.json'));

const tools = ['clang.wasm', 'lld.wasm', 'clang.mjs', 'lld.mjs'];
const notices = {
  compiler: 'notices/LLVM-MOS-LICENSE.TXT',
  sdk: 'notices/SDK-LICENSE',
  adapter: 'notices/CrispLLVM-LICENSE',
  host: ['notices/EMSCRIPTEN-LICENSE.txt', 'notices/MUSL-COPYRIGHT.txt', 'notices/DLMALLOC.txt'],
};
const host = {
  'emscripten-runtime': { license: 'MIT OR NCSA', notice: notices.host[0] },
  musl: { license: 'MIT', notice: notices.host[1] },
  'llvm-runtimes': { license: compiler.license, notice: notices.compiler },
  dlmalloc: { license: 'CC0-1.0', notice: notices.host[2] },
};
const runtime = {
  'llvm-mos-sdk-nes': { license: sdk.license, notice: notices.sdk },
};
const common = [
  'packages/core/llvm-core.mjs',
  'packages/core/llvm-navigation.mjs',
  'packages/core/package-loader.mjs',
  'packages/core/llvm-install.mjs',
  'packs/mos/nes/image.mjs',
  'packs/mos/nes/debug.mjs',
  'packs/mos/nes/compiler.mjs',
];
const modules = [
  ...common,
  'packs/mos/nes/host.mjs',
  'packs/mos/nes/browser-worker.mjs',
  'packs/mos/nes/client.mjs',
];
const profile = {
  packName: name,
  packVersion: version,
  compilerRevision: compiler.commit,
  sdk: { commit: sdk.commit, startup: sdk.startup, linker: sdk.linker },
};

function bundle() {
  const shared = common.map((path) => strip(path)).join('\n');
  const worker = [
    shared,
    'const { packName, packVersion, compilerRevision, sdk } = ' + JSON.stringify(profile) + ';',
    strip('packs/mos/nes/browser-worker.mjs'),
  ].join('\n');
  return [
    '// CrispLLVM NES NROM adapter ' + version + ' · Apache-2.0',
    shared,
    'const EMBEDDED_WORKER_SOURCE = ' + JSON.stringify(worker) + ';',
    strip('packs/mos/nes/host.mjs'),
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
  const notice =
    read('NOTICE') +
    '\nLLVM-MOS SDK NES platform definitions (nes.h, nes.inc)\n' +
    'Originally from cc65 (C) 2002-2003 Groepaz/Hitmen (Zlib license), modified by LLVM-MOS Project.\n' +
    'See notices/SDK-LICENSE in the compiler pack.\n';

  for (const path of tools) {
    member(path, input(path, 'mos-wasm/' + path), 'compiler', compiler.license, { embeds: Object.keys(host) });
  }
  for (const file of runtimeMembers(sdk)) {
    const path = 'runtime/' + target + '/' + file;
    member(path, input(path, '.cache/mos-nes-runtime/' + file), 'target-runtime', runtime['llvm-mos-sdk-nes'].license, {
      component: 'llvm-mos-sdk-nes',
    });
  }
  for (const [path, spdx] of [
    [notices.compiler, compiler.license],
    [notices.host[0], host['emscripten-runtime'].license],
    [notices.host[1], host.musl.license],
  ]) {
    member(path, input(path, 'mos-wasm/' + path), 'notice', spdx);
  }
  member(
    host.dlmalloc.notice,
    'Compiler host allocator: dlmalloc by Doug Lea (-sMALLOC=dlmalloc).\n' +
      'CC0-1.0 https://creativecommons.org/publicdomain/zero/1.0/\n',
    'notice',
    host.dlmalloc.license,
  );
  member(notices.sdk, input(notices.sdk, '.cache/mos-nes-runtime/SDK-LICENSE'), 'notice', sdk.license);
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
      lld: { js: 'lld.mjs', wasm: 'lld.wasm', flavor: 'ld.lld' },
      maxMemoryBytes: 536870912,
    },
    inputs: { llvm: compiler, sdk, oracle, buildContainer: lock.containers.build, ninja: lock.tools.ninja },
    targets: {
      [target]: {
        proposedRoadmapProfile: proposedProfile,
        compiler: compiler.commit,
        sdk: sdk.commit,
        profile: 'freestanding-c',
        cpu: contract.cpu,
        machine: 'NES-NROM-2A03',
        image: { format: 'ines2', mapper: 0, prgRomKiB: contract.prgRomKiB, chrRomKiB: contract.chrRomKiB },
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
    'client/packs/mos/nes/profile.mjs',
    Object.entries({ ...profile, manifestSha256: pin })
      .map(([k, v]) => 'export const ' + k + ' = ' + JSON.stringify(v) + ';\n')
      .join(''),
  );
  stage('LICENSE', read('LICENSE'));
  stage('NOTICE', notice);
  stage('inputs.json', read('packs/mos/nes/inputs.json'));
  stage('README.md', read('packs/mos/nes/README.md'));

  const recipes = [
    'scripts/bundle-adapter.mjs',
    'scripts/inputs.mjs',
    'packs/mos/build-inputs.mjs',
    'packs/mos/build-wasm.sh',
    ...['qualify.mjs', 'package.mjs', 'package.json', 'image.mjs', 'debug.mjs', 'compiler.mjs'].map(
      (p) => 'packs/mos/nes/' + p,
    ),
  ];
  const inventory = {
    schema: 'crispllvm-mos-nes-inventory/1',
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
    sdkRuntime: runtimeMembers(sdk),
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
  assert.equal(reader('mos-wasm/revision.txt').toString().trim(), compiler.commit);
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
