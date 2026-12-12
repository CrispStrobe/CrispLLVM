// Resolve only the Z80 compiler source and Ninja. The main LLVM compiler,
// WASI and MCU runtimes are independent of this optional toolchain.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { loadLock, verifyGit, verifyFile } from '../../scripts/inputs.mjs';

const { compiler, builtins } = loadLock(new URL('./inputs.json', import.meta.url));
const { tools: { ninja } } = loadLock();
const git = (...args) => execFileSync('git', args, { stdio: 'inherit' });
git('init', '-q', 'src');
git('-C', 'src', 'sparse-checkout', 'init', '--cone');
git('-C', 'src', 'sparse-checkout', 'set', 'llvm', 'clang', 'lld', 'cmake',
  'third-party', 'libunwind/include', 'libc', 'compiler-rt/lib/builtins');
// VersionFromVCS falls back to the absolute source directory without an
// origin. That embeds mktemp's random path even with -ffile-prefix-map.
git('-C', 'src', 'remote', 'add', 'origin', compiler.repository);
git('-C', 'src', 'fetch', '-q', '--depth=1', 'origin', compiler.commit);
git('-C', 'src', 'checkout', '-q', '--detach', 'FETCH_HEAD');
const source = verifyGit(compiler, 'src');
assert.ok(source.ok, source.why);
console.log('LLVM-Z80', source.digest);

// Runtime assembly in the source tree must be identical to the files
// independently fetched by the Linux reference.
for (const [file, pin] of Object.entries(builtins.files)) {
  const check = await verifyFile(pin, 'src/compiler-rt/lib/builtins/z80/' + file);
  assert.ok(check.ok, file + ': ' + check.why);
}

const res = await fetch(ninja.url, { signal: AbortSignal.timeout(90_000) });
assert.ok(res.ok, 'Ninja download HTTP ' + res.status);
writeFileSync(ninja.file, new Uint8Array(await res.arrayBuffer()));
const tool = await verifyFile(ninja, ninja.file);
assert.ok(tool.ok, tool.why);
console.log('Ninja', tool.digest);
