// General release acceptance is selected from the exact reviewed manifest,
// including its inventory and optional navigation/input capabilities.
import assert from 'node:assert/strict';
import { sha256 } from './pack.mjs';
import { inputEvidenceRequired } from './input-evidence.mjs';
import { qualifyNavigation } from '../navigation-cases.mjs';
import { inputRequest, qualifyStdin } from '../wasi-input-cases.mjs';

const baseTargetNames = ['wasm32-unknown-unknown', 'wasm32-wasi-console', 'riscv32-console',
  'stm32f103-console', 'atmega328p-console'].sort();
const extendedTargetNames = [...baseTargetNames,
  'atmega2560-console', 'attiny85-console', 'rp2040-console', 'nrf51822-console',
  'nrf52833-console', 'samd51-console', 'stm32f413-console', 'esp32c3-console'].sort();
const expectedTargets = (release) => (release?.targetCount === extendedTargetNames.length ? extendedTargetNames : baseTargetNames);

export function generalManifest(text, release, { candidate = false } = {}) {
  const pin = candidate ? release.candidatePin : release.pin;
  assert.match(pin, /^[a-f0-9]{64}$/, 'expected a reviewed general manifest pin');
  assert.equal(sha256(text), pin, 'general manifest differs from the reviewed pin');
  const manifest = JSON.parse(text);
  const version = candidate ? '0.0.0-ci.' + release.commit.slice(0, 12) : release.version;
  assert.equal(manifest.schema, 'crispllvm-package/1');
  assert.equal(manifest.name, 'crispllvm-wasm-minimal');
  assert.equal(manifest.version, version, 'different general package version');
  assert.equal(manifest.inputs?.sourceRevision, release.commit, 'different general source revision');
  assert.match(manifest.adapter, /^\d+\.\d+\.\d+$/, 'invalid general adapter version');
  if (release.adapter !== undefined) assert.equal(manifest.adapter, release.adapter, 'different reviewed adapter');
  const targets = expectedTargets(release);
  assert.deepEqual(Object.keys(manifest.targets ?? {}).sort(), targets, 'different general targets');
  assert.ok(manifest.targets['wasm32-wasi-console'].libcxx, 'expected a WASI libc++ release');
  if (release.navigation !== undefined) assert.deepEqual(manifest.navigation?.operations, release.navigation,
    'different reviewed navigation capability');
  if (release.stdin !== undefined) assert.deepEqual(manifest.targets['wasm32-wasi-console'].stdin, release.stdin,
    'different reviewed stdin capability');
  const navigation = Object.hasOwn(manifest, 'navigation');
  if (navigation) assert.deepEqual(manifest.navigation?.operations, ['hover', 'definition'],
    'unsupported navigation capability');
  const stdin = inputEvidenceRequired(manifest);
  assert.ok(Array.isArray(manifest.files) && manifest.files.length, 'empty general inventory');
  const paths = new Set();
  let installedBytes = 0;
  for (const file of manifest.files) {
    assert.ok(typeof file.path === 'string' && file.path && !paths.has(file.path),
      'invalid or duplicate general member');
    paths.add(file.path);
    assert.ok(Number.isSafeInteger(file.bytes) && file.bytes >= 0, 'invalid general member size');
    assert.match(file.sha256, /^[a-f0-9]{64}$/, 'invalid general member digest');
    installedBytes += file.bytes;
  }
  assert.ok(paths.has('crispllvm-adapter.js'), 'missing general adapter');
  assert.ok(Number.isSafeInteger(installedBytes) && installedBytes > 0, 'invalid general inventory size');
  return { name: manifest.name, version, manifestSha256: pin, adapter: manifest.adapter,
    files: manifest.files.length, installedBytes, targets, navigation, stdin };
}

// Inject only test functions before the offline reload. The input fixture is
// serialized here because inputRequest itself closes over the C source text.
export function generalInitScript({ navigation, stdin }) {
  const scripts = [];
  if (navigation) scripts.push('window.qualifyNavigation = ' + qualifyNavigation.toString() + ';');
  if (stdin) scripts.push('(() => { const inputRequest = () => (' + JSON.stringify(inputRequest()) +
    '); window.qualifyStdin = ' + qualifyStdin.toString() + '; })();');
  return scripts.join('\n');
}

// This function is serialized into the offline browser. Compiler and runtime
// code come only from the verified package installed before the reload.
export async function probeGeneral({ installation, expected }) {
  if (navigator.onLine) throw new Error('expected offline general compilation');
  const { cacheName, manifestSha256 } = installation;
  const { adapter } = window;
  const compiler = adapter.createCompiler({ cacheName, manifestSha256 });
  async function compile(request) {
    const result = await compiler.compile({ exports: [], ...request });
    if (!result.ok) throw new Error(result.log);
    return result;
  }
  try {
    const capabilities = await compiler.capabilities();
    const { targets, operations } = capabilities;
    let symbols, stdin;
    if (expected.navigation) {
      if (!['hover', 'definition'].every(op => operations?.includes(op))) throw new Error('missing navigation operations');
      symbols = await window.qualifyNavigation(request => compiler.compile(request), adapter.runExport);
    }
    if (expected.stdin) {
      stdin = { ...await window.qualifyStdin(compile,
        (bytes, options) => adapter.runWasiInWorker(bytes, options).result), offline: !navigator.onLine };
    }
    const examples = [];
    for (const word of ['wasm', 'browser']) {
      const program = await compile({
        target: 'wasm32-wasi-console', opt: '-O2', units: ['main.cpp'], cxxLibrary: 'libc++',
        files: { 'main.cpp': `#include <algorithm>
#include <string>
#include <vector>
#include <stdio.h>
int main() {
  std::vector<std::string> words{"${word}", "clang"};
  std::sort(words.begin(), words.end());
  for (const auto& s : words) puts(s.c_str());
  return 6 * words.front().size() + 12;
}` },
      });
      const { stdout, stderr, exitCode, truncated } = await adapter.runWasiInWorker(program.artifact).result;
      if (truncated) throw new Error('truncated general C++ output');
      examples.push({ stdout, stderr, exitCode, sha256: program.sha256 });
    }
    const prefix = 'int answer(void){return scale(6, ';
    const completion = await compile({
      operation: 'complete', target: 'wasm32-unknown-unknown', units: ['main.c'], opt: '-O0',
      files: { 'main.c': 'int scale(int n, int factor);\n' + prefix + '7);}' },
      at: { file: 'main.c', line: 2, column: prefix.length + 1 },
    });
    const rv = await compile({
      target: 'riscv32-console', opt: '-O0', debug: true, units: ['main.c'],
      files: { 'main.c': 'int main(void){return 42;}' },
    });
    return { adapter: adapter.ADAPTER_VERSION, workerAdapter: capabilities.adapter, package: capabilities.package,
      targets, examples, symbols, stdin, signatures: completion.signatures,
      debugLine: new TextDecoder().decode(rv.artifact).includes('.debug_line') };
  } finally { compiler.dispose(); }
}

export async function checkGeneral(page, installation, expected) {
  for (const name of ['name', 'version', 'manifestSha256', 'files', 'installedBytes']) {
    assert.equal(installation[name], expected[name], 'different general installation ' + name);
  }
  assert.equal(installation.storage, 'indexeddb');
  const results = await page.evaluate(probeGeneral, { installation, expected });
  assert.equal(results.adapter, expected.adapter);
  assert.equal(results.workerAdapter, expected.adapter);
  assert.deepEqual(results.package, { name: expected.name, version: expected.version,
    manifestSha256: expected.manifestSha256 });
  if (expected.navigation) {
    assert.equal(results.symbols?.checks?.length, 21, 'missing navigation checks');
    assert.deepEqual(results.symbols.checks.filter(c => !c.pass), []);
    assert.equal(results.symbols.pass, true);
  }
  if (expected.stdin) {
    assert.equal(results.stdin?.pass, true, 'missing or failing buffered stdin');
    assert.equal(results.stdin.offline, true, 'stdin was not run offline');
    assert.match(results.stdin.sha256, /^[a-f0-9]{64}$/, 'invalid stdin artifact digest');
    assert.ok(Number.isSafeInteger(results.stdin.bytes) && results.stdin.bytes > 0, 'invalid stdin artifact size');
    assert.deepEqual(results.stdin.checks.map(c => [c.name, c.pass]),
      ['utf8', 'binary', 'empty', 'default', 'type', 'limit'].map(name => [name, true]),
      'incomplete buffered stdin checks');
  }
  assert.deepEqual([...results.targets].sort(), expected.targets);
  assert.ok(results.debugLine);
  assert.ok(results.signatures.some(s => s.activeParameter === 'int factor' &&
    s.signature.slice(...s.activeRange) === 'int factor'));
  assert.deepEqual(results.examples.map(p => [p.stdout, p.stderr, p.exitCode]),
    [['clang\nwasm\n', '', 42], ['browser\nclang\n', '', 54]]);
  assert.notEqual(results.examples[0].sha256, results.examples[1].sha256);
  return results;
}
