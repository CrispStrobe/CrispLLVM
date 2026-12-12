// Only the Espressif source tree and the shared, pinned Ninja archive enter
// this cross-build. The native reference binaries stay in qualify.mjs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadLock, verifyFile, verifyGit } from '../../scripts/inputs.mjs';

const { compiler } = loadLock(new URL('./inputs.json', import.meta.url));
const { tools: { ninja } } = loadLock();
const git = (...args) => execFileSync('git', ['-C', 'src', ...args], { stdio: 'inherit' });
mkdirSync('src');
git('init', '-q');
git('sparse-checkout', 'init', '--cone');
git('sparse-checkout', 'set', 'llvm', 'clang', 'lld', 'cmake',
  'third-party', 'libunwind/include', 'libc', 'compiler-rt/lib/builtins');
// Keep a canonical origin for LLVM's VersionFromVCS fallback.
git('remote', 'add', 'origin', compiler.repository);
git('fetch', '-q', '--depth=1', '--no-tags', 'origin', compiler.commit);
git('checkout', '-q', '--detach', 'FETCH_HEAD');
const source = verifyGit(compiler, 'src');
assert.ok(source.ok, source.why);
console.log('Espressif LLVM', source.digest);

const res = await fetch(ninja.url, { signal: AbortSignal.timeout(90_000) });
assert.ok(res.ok, 'Ninja download HTTP ' + res.status);
writeFileSync(ninja.file, new Uint8Array(await res.arrayBuffer()), { flag: 'wx' });
const tool = await verifyFile(ninja, ninja.file);
assert.ok(tool.ok, tool.why);
console.log('Ninja', tool.digest);
