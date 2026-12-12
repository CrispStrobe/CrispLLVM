// The same guest and byte-level expectations exercise the Node host and the
// installed adapter's run Worker. Keep the vectors short to force repeat reads.
const source = `#include <stdio.h>
#include <wasi/api.h>
int main(void) {
  unsigned char a[2], b[3], guard = 99;
  __wasi_iovec_t v[] = {{a, sizeof a}, {&guard, 0}, {b, sizeof b}};
  __wasi_size_t n = 1;
  if (__wasi_fd_read(1, v, 3, &n) != __WASI_ERRNO_BADF) return 1;
  if (__wasi_fd_read(0, v, 0, &n) || n) return 2;
  for (;;) {
    if (__wasi_fd_read(0, v, 3, &n) || n > 5 || guard != 99) return 3;
    if (!n) break;
    printf("%u:", (unsigned)n);
    for (size_t i = 0; i < n; ++i)
      printf("%02x", (unsigned)(i < 2 ? a[i] : b[i - 2]));
    putchar('\\n');
  }
  if (__wasi_fd_read(0, v, 3, &n) || n) return 4;
  if (__wasi_fd_close(0) || __wasi_fd_read(0, v, 3, &n) != __WASI_ERRNO_BADF) return 5;
  return 0;
}
`;

export const inputRequest = () => ({ target: 'wasm32-wasi-console', opt: '-O2', units: ['read.c'],
  exports: [], files: { 'read.c': source } });

export async function qualifyStdin(compile, run) {
  const built = await compile(inputRequest());
  if (!built.ok) throw new Error(built.log);
  const checks = [];
  const bytes = Uint8Array.of(9, 0, 255, 128, 1, 2, 3, 4, 9).subarray(1, 8);
  for (const [name, stdin, expected] of [
    ['utf8', 'aé😀\n', '5:61c3a9f09f\n3:98800a\n'],
    ['binary', bytes, '5:00ff800102\n2:0304\n'],
    ['empty', '', ''],
    ['default', undefined, ''],
  ]) {
    const artifact = name === 'utf8' ? built.artifact.slice().buffer : built.artifact;
    const pending = run(artifact, { stdin });
    // The caller can immediately reuse its input, even while Wasm compiles.
    if (stdin === bytes) bytes.fill(77);
    const result = await pending;
    const pass = artifact.byteLength === built.artifact.byteLength && result.exitCode === 0 &&
      result.stdout === expected && result.stderr === '' && !result.truncated;
    checks.push({ name, pass, result });
  }
  for (const [name, stdin, type] of [
    ['type', [65], TypeError],
    ['limit', 'é'.repeat((1 << 19) + 1), RangeError],
  ]) {
    let error;
    try { await run(built.artifact, { stdin }); } catch (e) { error = e; }
    checks.push({ name, pass: error instanceof type && error.message.includes('stdin'), error: error?.message });
  }
  return { pass: checks.every(c => c.pass), sha256: built.sha256, bytes: built.artifact.byteLength, checks };
}
