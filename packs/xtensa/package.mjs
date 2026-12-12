// Only the enumerated development payload is installed. The vendor binaries,
// native oracle's objects, ELFs and reports never enter the package.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strip } from '../../scripts/bundle-adapter.mjs';
import { loadLock } from '../../scripts/inputs.mjs';
import { modes, projectLimits, runtimeMembers } from './compiler.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = path => readFileSync(join(root, path));
const { compiler } = loadLock(new URL('./inputs.json', import.meta.url));
const { containers, tools } = loadLock();
const name = 'crispllvm-xtensa-esp32', version = '0.1.0-dev';
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');

const notices = {
  'LLVM-XTENSA-LICENSE.TXT': compiler.license, 'CLANG-LICENSE.TXT': compiler.license,
  'LLD-LICENSE.TXT': compiler.license, 'EMSCRIPTEN-LICENSE.txt': 'MIT OR NCSA',
  'MUSL-COPYRIGHT.txt': 'MIT', 'DLMALLOC.txt': 'CC0-1.0',
};

export function bundleEsp32() {
  const common = ['packages/core/llvm-core.mjs', 'packages/core/llvm-navigation.mjs',
    'packages/core/package-loader.mjs', 'packages/core/llvm-install.mjs',
    'packs/xtensa/flags.mjs', 'packs/xtensa/compiler.mjs'].map(path => strip(path));
  const profile = { name, version, revision: compiler.commit };
  const worker = [...common, 'const ESP32_PROFILE = ' + JSON.stringify(profile) + ';',
    strip('packs/xtensa/browser-worker.mjs')].join('\n');
  return ['// CrispLLVM ESP32 · Apache-2.0', ...common,
    'const EMBEDDED_WORKER_SOURCE = ' + JSON.stringify(worker) + ';',
    strip('packs/xtensa/host.mjs'),
    'export { installPackage, inspectPackage, removePackage, createCompiler };', ''].join('\n');
}

export function stageEsp32(output, input = read) {
  const tool = path => input('xtensa-wasm/' + path);
  assert.equal(tool('revision.txt').toString().trim(), compiler.commit, 'different Espressif revision');
  mkdirSync(output);
  const files = [];
  function write(path, bytes) {
    assert.ok(bytes.length, 'empty member ' + path);
    mkdirSync(dirname(join(output, path)), { recursive: true });
    writeFileSync(join(output, path), bytes, { flag: 'wx' });
  }
  function add(path, bytes, inventory, license) {
    write(path, bytes);
    files.push({ path, bytes: Buffer.byteLength(bytes), sha256: digest(bytes), inventory, license });
  }
  for (const toolName of ['clang', 'lld']) {
    const wasm = tool(toolName + '.wasm');
    assert.ok(WebAssembly.validate(wasm) && wasm.includes(compiler.commit) && wasm.includes(compiler.repository),
      'invalid or unversioned ' + toolName);
    add(toolName + '.wasm', wasm, 'compiler', compiler.license);
    add(toolName + '.mjs', tool(toolName + '.mjs'), 'compiler', compiler.license);
  }
  for (const [file, license] of Object.entries(notices)) {
    add('notices/' + file, tool('notices/' + file), 'notice', license);
  }
  for (const file of ['LICENSE', 'NOTICE']) add('notices/' + file, read(file), 'notice', 'Apache-2.0');
  for (const file of runtimeMembers) {
    add('runtime/xtensa/' + file, read('packs/xtensa/fixture/' + file), 'target-runtime', 'Apache-2.0');
  }
  add('crispllvm-adapter.js', bundleEsp32(), 'crispllvm', 'Apache-2.0');
  const manifest = {
    schema: 'crispllvm-package/1', name, version, adapter: version,
    host: { triple: 'wasm32-unknown-emscripten', emscripten: containers.build.emscripten,
      clang: { js: 'clang.mjs', wasm: 'clang.wasm' }, lld: { js: 'lld.mjs', wasm: 'lld.wasm', flavor: 'ld.lld' },
      maxMemoryBytes: 536870912 },
    inputs: { llvm: compiler, buildContainer: containers.build, ninja: tools.ninja },
    targets: { xtensa: { compiler: compiler.commit, cpu: 'esp32', triple: 'xtensa-esp-elf',
      abi: 'windowed', language: 'freestanding-c11', format: 'elf32', modes, projectLimits } }, files,
  };
  const json = JSON.stringify(manifest, null, 2) + '\n';
  write('manifest.json', json);
  return { manifest, manifestSha256: digest(json) };
}
