// Compiler-free WASI host regressions. These small, real Wasm guests exercise
// the import boundary and guest-memory ABI; no replacement host functions are
// used. Keep binary construction here independent of the LLVM build.
import assert from 'node:assert/strict';
import { runWasiConsole } from '../packages/runner/wasi-console.mjs';

const enc = new TextEncoder();
const u32 = (n) => {
  const out = [];
  do { const byte = n & 127; n >>>= 7; out.push(byte | (n ? 128 : 0)); } while (n);
  return out;
};
const i32 = (n) => {
  const out = [];
  n |= 0;
  for (;;) {
    const byte = n & 127;
    n >>= 7;
    const done = (n === 0 && !(byte & 64)) || (n === -1 && (byte & 64));
    out.push(byte | (done ? 0 : 128));
    if (done) return out;
  }
};
const text = (s) => { const bytes = [...enc.encode(s)]; return [...u32(bytes.length), ...bytes]; };
const vector = (items) => [...u32(items.length), ...items.flat()];
const section = (id, bytes) => [id, ...u32(bytes.length), ...bytes];
const constant = (n) => [0x41, ...i32(n)];
const call = (index, args = []) => [...args.flatMap(constant), 0x10, ...u32(index)];
// Trap if a guest-observed errno, count or byte differs from its expectation.
const expect = (value) => [...constant(value), 0x47, 0x04, 0x40, 0x00, 0x0b];
const load32 = (ptr) => [...constant(ptr), 0x28, 2, 0];
const load8 = (ptr) => [...constant(ptr), 0x2d, 0, 0];
const words = (...values) => {
  const bytes = new Uint8Array(values.length * 4), view = new DataView(bytes.buffer);
  values.forEach((value, i) => view.setUint32(i * 4, value, true));
  return bytes;
};
function guest({ imports = [], code = [], data = [], pages = 1 } = {}) {
  const types = imports.map(({ params = 0 }) => [0x60, ...u32(params), ...Array(params).fill(0x7f), 1, 0x7f]);
  types.push([0x60, 0, 0]);
  const body = [0, ...code, 0x0b];
  return new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    ...section(1, vector(types)),
    ...section(2, vector(imports.map(({ name, module = 'wasi_snapshot_preview1', kind = 'function' }, i) =>
      [...text(module), ...text(name), ...(kind === 'function' ? [0, ...u32(i)] : [3, 0x7f, 0])]))),
    ...section(3, [1, ...u32(imports.length)]),
    ...section(5, [1, 0, ...u32(pages)]),
    ...section(7, vector([
      [...text('memory'), 2, 0],
      [...text('_start'), 0, ...u32(imports.filter(i => !i.kind || i.kind === 'function').length)],
    ])),
    ...section(10, [1, ...u32(body.length), ...body]),
    ...section(11, vector(data.map(([ptr, bytes]) => [0, ...constant(ptr), 0x0b, ...u32(bytes.length), ...bytes]))),
  ]);
}
function writes(entries) {
  let ptr = 4096, table = 32;
  const code = [], data = [];
  for (const [fd, chunks] of entries) {
    const fields = [];
    let length = 0;
    for (const chunk of chunks) {
      const bytes = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
      data.push([ptr, bytes]);
      fields.push(ptr, bytes.length);
      ptr += bytes.length;
      length += bytes.length;
    }
    data.push([table, words(...fields)]);
    code.push(...call(0, [fd, table, chunks.length, 0]), ...expect(0), ...load32(0), ...expect(length));
    table += chunks.length * 8;
  }
  assert.ok(table <= 4096 && ptr <= 65536, 'small output guest bounds');
  return guest({ imports: [{ name: 'fd_write', params: 4 }], code, data });
}
let checks = 0;
async function check(name, fn) {
  try { await fn(); checks++; }
  catch (error) { error.message = `${name}: ${error.message}`; throw error; }
}
async function output(bytes, options, expected) {
  const streamed = [[], []];
  const result = await runWasiConsole(bytes, { ...options, onOutput: (fd, text) => streamed[fd - 1].push(text) });
  assert.deepEqual(result, { stdout: '', stderr: '', exitCode: 0, truncated: false, ...expected });
  assert.equal(streamed[0].join(''), result.stdout, 'stdout callback agrees with final decoding');
  assert.equal(streamed[1].join(''), result.stderr, 'stderr callback agrees with final decoding');
}

await check('UTF-8 budget counts bytes', () => output(writes([[1, ['€€']]]), { maxOutputBytes: 3 },
  { stdout: '€', truncated: true }));
await check('exact byte budget', () => output(writes([[1, ['€']]]), { maxOutputBytes: 3 }, { stdout: '€' }));
await check('prefix retained across writes', () => output(writes([[1, ['abcdef']], [1, ['!']]]),
  { maxOutputBytes: 3 }, { stdout: 'abc', truncated: true }));
await check('one budget across stdout and stderr', () => output(writes([[1, ['ab']], [2, ['cd']], [1, ['e']]]),
  { maxOutputBytes: 3 }, { stdout: 'ab', stderr: 'c', truncated: true }));
await check('UTF-8 split across vectors and writes', () => output(writes([
  [1, [Uint8Array.of(0xe2), Uint8Array.of(0x82)]], [1, [Uint8Array.of(0xac)]],
]), { maxOutputBytes: 3 }, { stdout: '€' }));
// The limit applies to guest bytes. A cut/incomplete UTF-8 sequence has the same
// replacement-character behavior as a completed stream containing that prefix.
await check('truncated UTF-8 prefix is flushed', () => output(writes([[1, ['€']]]), { maxOutputBytes: 2 },
  { stdout: '\ufffd', truncated: true }));
await check('incomplete UTF-8 is also streamed on exit', () => output(writes([[1, [Uint8Array.of(0xe2)]]]), {},
  { stdout: '\ufffd' }));
await check('zero output budget', () => output(writes([[1, ['abc']]]), { maxOutputBytes: 0 }, { truncated: true }));
await check('empty writes do not truncate', () => output(writes([[1, ['']]]), { maxOutputBytes: 0 }, {}));
await check('Latin-1 retains bytes without Windows-1252 remapping', () => output(writes([[1, [Uint8Array.of(128, 255, 0, 65)]]]),
  { stdoutEncoding: 'latin1', maxOutputBytes: 3 }, { stdout: '\x80\xff\0', truncated: true }));

for (const value of [-1, 0.5, NaN, Infinity, '3', null]) {
  await check(`invalid output budget ${String(value)}`, () => assert.rejects(runWasiConsole(guest(), { maxOutputBytes: value }),
    { name: 'RangeError', message: /maxOutputBytes/ }));
}

for (const { name, args, data = [] } of [
  { name: 'iov table outside memory', args: [1, 65530, 1, 0] },
  { name: 'unsigned iov count', args: [1, 32, -1, 0] },
  { name: 'written count outside memory', args: [1, 32, 1, 65534], data: [[32, words(100, 1)]] },
  { name: 'payload outside memory', args: [1, 32, 1, 0], data: [[32, words(65535, 2)]] },
  { name: 'payload wraps u32', args: [1, 32, 1, 0], data: [[32, words(1, 0xffffffff)]] },
  { name: 'later invalid iov emits no earlier bytes', args: [1, 32, 2, 0],
    data: [[32, words(100, 1, 65536, 1)], [100, enc.encode('x')]] },
]) {
  await check(name, () => output(guest({ imports: [{ name: 'fd_write', params: 4 }],
    code: [...call(0, args), ...expect(21), ...load32(0), ...expect(123)],
    data: [[0, words(123)], ...data],
  }), {}, {}));
}
await check('bad descriptor precedes pointer validation', () => output(guest({
  imports: [{ name: 'fd_write', params: 4 }], code: [...call(0, [0, -1, -1, -1]), ...expect(8)],
}), {}, {}));
await check('guest write count cannot wrap u32', async () => {
  const iovs = new Uint8Array(16384 * 8), fields = new DataView(iovs.buffer);
  for (let i = 0; i < 16384; i++) fields.setUint32(i * 8 + 4, 4 * 65536, true);
  await output(guest({ pages: 4, imports: [{ name: 'fd_write', params: 4 }],
    code: [...call(0, [1, 0, 16384, iovs.length]), ...expect(28), ...load32(iovs.length), ...expect(123)],
    data: [[0, iovs], [iovs.length, words(123)]],
  }), {}, {});
});

const randomGuest = (ptr, length, errno, code = []) => guest({ pages: 3,
  imports: [{ name: 'random_get', params: 2 }], code: [...call(0, [ptr, length]), ...expect(errno), ...code],
});
await check('large random request works with default WebCrypto', () => output(randomGuest(7, 131073, 0), {}, {}));
await check('random chunks cover exact guest range', async () => {
  const lengths = [];
  const bytes = randomGuest(7, 131073, 0, [
    ...load8(6), ...expect(0),
    ...load8(7), ...expect(90), ...load8(65542), ...expect(90),
    ...load8(65543), ...expect(90), ...load8(131079), ...expect(90),
    ...load8(131080), ...expect(0),
  ]);
  await output(bytes, { random: (part) => { lengths.push(part.length); part.fill(90); } }, {});
  assert.deepEqual(lengths, [65536, 65536, 1]);
});
for (const [name, ptr, length, errno] of [
  ['random range outside memory', 3 * 65536 - 1, 2, 21],
  ['unsigned random pointer', -1, 1, 21],
  ['unsigned random length', 0, -1, 21],
  ['empty random range at memory end', 3 * 65536, 0, 0],
]) {
  await check(name, () => output(randomGuest(ptr, length, errno), { random: () => assert.fail('invalid or empty range touched') }, {}));
}

for (const name of ['toString', 'constructor', 'hasOwnProperty', '__proto__']) {
  await check(`inherited import ${name}`, () => assert.rejects(runWasiConsole(guest({
    imports: [{ name }], code: [...call(0), 0x1a],
  })), new RegExp(`module requires imports this console does not provide: wasi_snapshot_preview1\\.${name}`)));
}
await check('known name with wrong import kind', () => assert.rejects(runWasiConsole(guest({
  imports: [{ name: 'fd_write', kind: 'global' }],
})), /module requires imports this console does not provide: wasi_snapshot_preview1\.fd_write/));
await check('foreign module import', () => assert.rejects(runWasiConsole(guest({
  imports: [{ name: 'fd_write', params: 4, module: 'env' }],
})), /module requires imports this console does not provide: env\.fd_write/));

console.log(`wasi-host: ${checks} checks passed`);
