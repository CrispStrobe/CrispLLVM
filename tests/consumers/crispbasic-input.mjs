// LLVM-08b companion to the historical empty-stdin cohort. Use the pack's
// own compiler and WASI runner with the BBCSDL-recorded binary64 fixture.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openConsumerPack, option, runLimited, sha256 } from './pack.mjs';
import { verifyCrispBasicInput } from './input-evidence.mjs';

const argv = process.argv.slice(2);
const cb = resolve(argv[0]);
const pin = option(argv, '--manifest-sha256');
const reportPath = option(argv, '--report');
assert.match(pin, /^[0-9a-f]{64}$/, 'provide the expected --manifest-sha256');
const revision = 'ea1bcb14638a647c337194be4b7d02694b21e1df';
const git = (...args) => execFileSync('git', ['-C', cb, ...args], { encoding: 'utf8' }).trim();
assert.equal(git('rev-parse', 'HEAD'), revision, 'different CrispBASIC revision');
assert.equal(git('status', '--porcelain', '--untracked-files=all', '--', 'src', 'tests'), '',
  'CrispBASIC inputs have local changes');

const pack = await openConsumerPack(resolve(argv[1]), pin);
const target = 'wasm32-wasi-console';
assert.deepEqual(pack.manifest.targets[target].stdin, { mode: 'buffered', maxBytes: 1 << 20 },
  'this check requires a pack with buffered stdin');
const { compileSource, CompileError } = await import(pathToFileURL(resolve(cb, 'src/compiler/index.mjs')));
const { lowercaseCases } = await import(pathToFileURL(resolve(cb, 'tests/compiler-lowercase-cases.mjs')));
const name = 'INPUT numbers with a lowercase e, before, during and after ON';
const fixture = lowercaseCases.find(c => c.name === name);
assert.ok(fixture?.profiles.includes('binary64'));
const { source, input, output } = fixture;
const options = { target: 'wasm32-wasi', filename: 'input.bas' };

async function build(basic) {
  const { c, metadata } = compileSource(basic, options);
  assert.equal(metadata.numericProfile, 'binary64');
  const built = await pack.buildProject(pack.tc, { target, opt: '-O2', units: ['p.c'], exports: [], files: { 'p.c': c } });
  assert.ok(built.ok, built.log);
  const imports = WebAssembly.Module.imports(new WebAssembly.Module(built.artifact));
  assert.ok(imports.some(i => i.module === 'wasi_snapshot_preview1' && i.name === 'fd_read'));
  return { artifact: built.artifact, evidence: { sourceSha256: sha256(basic), cSha256: sha256(c),
    sha256: built.sha256, bytes: built.artifact.length } };
}

const runs = [];
async function check(label, program, stdin, stdout, stderr = '') {
  const result = await runLimited(pack.adapterUrl, program.artifact, 20_000, stdin);
  assert.deepEqual(result, { stdout, stderr, exitCode: stderr ? 1 : 0, truncated: false }, label);
  runs.push({ label, sha256: program.evidence.sha256, stdinSha256: sha256(stdin), ...result });
}

const original = await build(source);
await check('BBCSDL transcript', original, input, output);
await check('changed input', original, new TextEncoder().encode(input.replace('6e2', '8e2')), output.replace('600', '800'));
// End the stream after the first two lines. INPUT LINE must identify the
// BASIC statement that ran out of data and preserve all preceding prompts.
await check('early EOF', original, input.split('\n', 2).join('\n') + '\n', output.split('\r\n', 5).join('\r\n'),
  'BASIC line 6: end of input\n');
const edited = await build(source.replace('VAL(l$)', 'VAL(l$) + 1'));
assert.notEqual(edited.evidence.sha256, original.evidence.sha256);
await check('changed source', edited, input, output.replace('600', '601'));

let diagnostic;
assert.throws(() => compileSource(source.replace('VAL(l$)', 'VAL(l$'), options), error => {
  assert.ok(error instanceof CompileError);
  [diagnostic] = error.diagnostics;
  return diagnostic.code === 'syntax' && diagnostic.filename === options.filename &&
    diagnostic.line === 7 && diagnostic.column === 13 && diagnostic.basicLine === 7;
});

const report = { package: pack.manifest.version, manifestSha256: pack.manifestSha256, adapter: pack.manifest.adapter,
  sourceRevision: pack.manifest.inputs.sourceRevision, crispBasic: revision, target, numericProfile: 'binary64',
  case: name, original: original.evidence, edited: edited.evidence, runs, diagnostic, pass: true };
verifyCrispBasicInput(report, pack.manifest, pack.manifestSha256);
if (reportPath) writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log('LLVM-08b: ' + runs.length + ' INPUT runs and one expected source diagnostic passed');
