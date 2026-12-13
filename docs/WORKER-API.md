# Worker API (LLVM-02)

Adapter version `0.8.0` first shipped in [v0.5.0](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.5.0)
and remains the interface version in [v0.6.1](https://github.com/CrispStrobe/CrispLLVM/releases/tag/v0.6.1)
(`ADAPTER_VERSION` in `packages/core/llvm-core.mjs`). The manifest identifies
the buffered-input capability introduced in v0.6.0; the adapter version alone does not.
Applications use the main-thread handle; the Worker protocol behind it is internal.

## Consuming a pack without shipping CrispLLVM code

Every pack contains `crispllvm-adapter.js`: the whole adapter as one ES module
with no imports and the Worker source embedded. An application pins the
**manifest SHA-256** of a release and needs only a few lines of its own:

1. fetch `manifest.json` from the pack URL (or its installation) and check its
   SHA-256 against the pin;
2. fetch `crispllvm-adapter.js`, check length and SHA-256 against the manifest;
3. `import()` it from a Blob URL of those verified bytes;
4. `installPackage(packUrl, { cacheName, manifestSha256 })`, then
   `createCompiler({ cacheName, manifestSha256 })`.

`tests/bundle.mjs` is that bootstrap, run in every browser in CI. Release packs
are mirrored with CORS at `https://crispstrobe.github.io/CrispLLVM/packs/<version>/`.

## Running WASI console programs

Use `runWasiInWorker(bytes, options)` in the single-file adapter to run a
`wasm32-wasi-console` artifact. The handle exposes `stop()` and a `result`
promise. The promise resolves to `{ exitCode, stdout, stderr, truncated }`
or rejects with code `stopped`, `timeout` or `failed`. Options include
`onOutput(fd, text)`, `timeoutMs`, `args`, `env`, `stdoutEncoding`, `maxOutputBytes`
and, on an input-capable package, `stdin`.
The host provides standard streams, arguments, environment, clocks and
random bytes. It has no filesystem and rejects unsupported imports.
`runWasiConsole(bytes, options)` runs on the calling thread and returns the
result promise directly. Use the Worker to enforce a time limit.

### Run startup and cleanup

From general v0.6.1, Blob URL creation, Worker construction
and message-transfer failures reject the returned handle's `result` with
`code: 'failed'`. The same code covers Worker errors, unreadable messages
and synchronous exceptions from `onOutput`. Every settled run releases its
Worker, Blob URL and watchdog; later output or result events are ignored.
Calling `stop()` repeatedly is safe. Missing artifacts and invalid input
still throw before creating a Worker. Earlier installed packages retain their
released runners; update the package and manifest pin to receive these fixes.

### Console output limits

The v0.6.0 host retains at most `maxOutputBytes` guest bytes across
stdout and stderr together; the default is 1,048,576. The limit must be a
nonnegative safe integer. A write crossing the limit retains the prefix that
fits and sets `truncated: true`. The guest's write still succeeds and reports
the full byte count, so capture truncation does not change its control flow.

The host counts bytes before decoding. UTF-8 sequences may span vectors or
writes; the decoder keeps that state until the run finishes. If the retained
prefix ends in an incomplete sequence, normal decoding adds a replacement
character. `onOutput(fd, text)` receives the same final decoder output as the
returned strings. Set `stdoutEncoding: 'latin1'` for a one-to-one mapping from
bytes to code points, including bytes `0x80` through `0x9f`.

Only explicitly provided WASI function imports are accepted; inherited
JavaScript names and non-function imports are refused before instantiation.
`fd_write` and `random_get` reject invalid memory ranges with WASI `FAULT`.
Random requests larger than 65,536 bytes are filled in bounded chunks.
These corrections ship in v0.6.0. Earlier installed packages retain their
original bundled hosts.

### Buffered standard input

Buffered input ships in v0.6.0. Releases through v0.5.0 ignore the `stdin`
option. Check the verified manifest and runner before sending input; the
compiler adapter version alone cannot distinguish these runners.

```js
const input = manifest.targets['wasm32-wasi-console']?.stdin;
if (input?.mode !== 'buffered' || adapter.WASI_STDIN?.mode !== 'buffered') {
  throw new Error('This program needs a pack with buffered stdin');
}
// For a compiled program that reads two integers from standard input.
const run = adapter.runWasiInWorker(result.artifact, { stdin: '7 6\n' });
const { stdout, stderr, exitCode } = await run.result;
```

Both hosts accept a string encoded as UTF-8 or a `Uint8Array` of raw bytes.
They copy the input when the run starts. Each run has its own cursor.
Pass newlines explicitly. No newline or terminator is added. Omitted or
empty input gives immediate EOF. After the last byte, further reads return
EOF. The program cannot wait for live keystrokes.

The limit is `input.maxBytes` (1,048,576 bytes after encoding). The Worker
handle factory throws `RangeError` for oversized input and `TypeError` for
unsupported types before creating a Worker. The direct host rejects its
promise with the same errors. Output decoding is independent of input.

## C++ standard library on WASI

Check the capability **before** requesting libc++. Earlier adapters ignore
unknown fields. Use an installation with a pinned manifest that advertises
`targets['wasm32-wasi-console'].libcxx`.

```js
const target = 'wasm32-wasi-console';
const caps = await compiler.capabilities();
if (!caps.cxxLibraries?.[target]?.includes('libc++')) throw new Error('libc++ pack required');
const result = await compiler.compile({
  target, opt: '-O2', cxxLibrary: 'libc++', units: ['main.cpp'], exports: [],
  files: { 'main.cpp': `#include <algorithm>
#include <string>
#include <vector>
#include <stdio.h>
int main() {
  std::vector<std::string> words{"wasm", "clang"};
  std::sort(words.begin(), words.end());
  for (const auto& word : words) puts(word.c_str());
  return 42;
}` },
});
if (!result.ok) throw new Error(result.log);
const run = await adapter.runWasiInWorker(result.artifact).result;
// stdout is "clang\nwasm\n" and exitCode is 42
```

The default C++20 profile still links only `libcxxrt-lite.a`. Selecting
`'libc++'` links LLVM's static libc++ and libc++abi instead. This applies to
WASI projects containing at least one `.cpp` or `.cc` unit. C units keep the
usual C search paths. Use the same field for `check` and `complete`.
The tested subset covers vectors, strings and algorithms. The build disables
C++ exceptions, RTTI, thread-safe statics, threads, filesystem, localization
and random-device support. Use C stdio for console output. Ordinary throwing
allocation failure terminates the guest. No additional host services are
provided by this profile.

All members are installed and verified with the pack. On the first opt-in
request, the compiler Worker expands the gzip header member with
`DecompressionStream` and caches the decoded headers for its lifetime. Only
C++ front-end invocations mount the header tree. Only the linker mounts
the two archives. `memory.peakBytes` measures tool linear memory, excluding
the Worker's JavaScript heap and MEMFS. The manifest reports header count,
decoded header bytes, archive bytes and additional installed payload bytes.

## Installation

`installPackage(url, { cacheName?, manifestSha256?, storage?, signal?, onProgress? })`
stages and verifies every member before activation. The `onProgress` callback
receives `{ file, done, total, bytes, totalBytes }`. A cancellation through the
last progress callback discards the staged members and preserves the previous
installation. Activation itself runs to completion.

**Unreleased storage correction:** current source writes each replacement into
an inactive generation on both backends. A failed member or activation-record
write preserves the previous installation. The installation becomes active
through one record write, without copying its members again. If collecting
retired data fails after activation, the successful installation remains active;
the next install retries that cleanup, and `removePackage` removes the entire
installation. Rollback cleanup can also fail, in which case the caller still
receives the original error and the next writer collects the inactive data.
Readers reject a damaged installation record; reinstalling can repair it while
preserving all previous entries until the new generation activates. Storage
read failures still propagate to the caller.
These corrections are not included in general v0.6.1 or the optional 0.1.0
releases.

The general v0.6.1 installer retries a failed manifest or member download at most
twice (150 ms, then 300 ms). This covers rejected fetches, failed response-body
reads and HTTP 408, 500, 502, 503 or 504. Other HTTP statuses, manifest-pin
mismatches and member-integrity failures are not retried. Cancellation stops
pending retries and leaves the previous installation intact. Successful installs
report the total number of additional download attempts as `downloadRetries`;
this is separate from resource timing data. In v0.6.1,
`transfer.reportedFiles` counts unique URLs. `transfer.transferSize` and
`transfer.encodedBodySize` sum only the last timing entry for each URL.
Those byte totals can therefore omit earlier retry traffic. The correction
in [#45](https://github.com/CrispStrobe/CrispLLVM/pull/45), which sums distinct
observed attempts and deduplicates entries, is merged on main and awaits a
later qualified package release; it is excluded from v0.6.1. Byte
totals remain `null` when the browser reports no entries or does not support
resource observation; they cover only the timing data the browser exposes.
General releases through v0.6.0 and the separately published MOS, Z80 and
Xtensa 0.1.0 adapters retain their original single-attempt behavior.

Use `inspectPackage(name, { storage })` to verify the saved files offline.
It reports `{ installed, complete, missing, invalid }`. Use
`removePackage(name, { storage })` to delete the installation. Pass the same
`storage` to `createCompiler`.

The installer uses Web Locks to serialize installs and removals
across same-origin tabs using this adapter. The lock is specific to the storage
backend and installation name. A request can fetch and check its manifest
before waiting. It acquires the lock before staging its first member. Aborting
a queued request leaves the running install alone. On hosts without Web Locks
the queue covers only callers sharing an adapter instance. Coordinate writes
in the application on those hosts or when using older adapters.

The [two-tab test](../tests/browser/concurrent-installs.mjs) exercises both
backends in Chromium and Firefox, and IndexedDB in WebKit. Run
`node tests/browser/concurrent-installs.mjs --browser chromium` after installing
Playwright and the selected browser. The test uses two small synthetic files
and the real adapter bundle.

The [storage-failure test](../tests/browser/install-storage.mjs) injects failing
Cache Storage writes and real IndexedDB transaction errors, using the same
browser/backend matrix. It checks retained package bytes, failed activation,
post-activation cleanup, recovery and legacy-cache upgrades. Run
`node tests/browser/install-storage.mjs --browser chromium` to repeat it.

| `storage` | Layout | Notes |
| --- | --- | --- |
| `'indexeddb'` (default) | database `<name>`, store `entries`: `active` → `{ generation, record }`; `<generation>:<path>` → bytes | A new generation is written beside the active one and activated by one small write; old generations are then deleted. Qualified in Chromium, Firefox and WebKit. |
| `'cache'` (current source) | Cache Storage `<name>`: members at `https://crispllvm.pack/.crispllvm-generations/<generation>/<path>`; `{ generation, record }` at `https://crispllvm.pack/.crispllvm-installed.json` | Activation replaces only the record. A consumer whose service worker purges unknown caches must retain `<name>`. Playwright's Linux WebKit drops Cache Storage entries across navigations, so this backend is not qualified there. |

Released Cache Storage adapters through general v0.6.1 and optional 0.1.0 use
root member paths, a flat installation record and `<name>.staging`. Current
source can read those installations and upgrades their layout only after a
successful replacement. Older adapters cannot read the new generation layout.
Use the matching adapter for installation and compiler loading; when reverting
to an older adapter with a custom cache name, remove and reinstall that cache.
Public `installRecord` and `inspectPackage().record` results keep their existing
shape.

Writer locks do not reserve a generation for readers. Finish an in-progress
compiler load (await `compiler.capabilities()`) and close manual
`installationReader` handles before replacing or removing that same
installation. A reader racing those operations can report missing members;
the loader still checks every digest. Default manifest-derived names keep
different package versions in separate installations.

The Worker reads every member at start-up and closes its storage connection
before it reports ready, so terminating Workers never holds an installation open;
a removal still blocked by another connection fails after 10 s with a clear error.

## Handle

```js
import { createCompiler, CompileStopped } from '<pkg>/llvm-host.mjs';

const compiler = createCompiler(packageUrl, { limits: { timeLimitMs: 30000 } });
const caps = await compiler.capabilities();
const job = compiler.submit(request);   // { id, result, cancel() }
const result = await job.result;        // or: await compiler.compile(request)
compiler.cancel(job.id);                // same as job.cancel()
compiler.dispose();
```

`capabilities()` → `{ adapter, package: { name, version, manifestSha256 }, targets,
cxxLibraries, operations, optLevels, limits, maxMemoryBytes, loadMs }`.

A job is rejected with `CompileStopped` (`code`: `cancelled`, `timeout`, `init-timeout`,
`disposed`, `worker-crashed`, `init-error`) only when it was stopped; a build that
*ran* and failed resolves with `ok: false`.

From general v0.6.1, disposing the compiler or cancelling its loading job
also rejects pending `capabilities()` calls for that Worker generation. Worker
construction and initialization-message failures reject with `init-error`.
A request that cannot be sent to the Worker (for example, because it contains
a function that cannot be cloned) rejects immediately with `worker-crashed`.
The failed Worker is retired, and queued or later jobs can start a fresh one.
An initialization error still retains its package-error details for capability
callers. A request getter may throw any JavaScript value; even an exception
that cannot be formatted must settle the request and preserve queued work.
Earlier installed adapters, including v0.6.0, retain their released behavior.

## Request

| Field | Meaning |
| --- | --- |
| `target` | A member of `capabilities().targets` in the installed pack. |
| `opt` | One of `capabilities().optLevels`. |
| `files` | `{ relativePath: string \| Uint8Array }`. The complete file set; nothing else is visible to the compiler. No absolute paths, no `.`/`..` segments. |
| `units` | Source files to compile in order. All targets accept `.c`. The WASI console also accepts `.cpp` and `.cc`. |
| `exports` | Function names the linked module exports (`--export=`). Nothing is exported implicitly. |
| `cxxLibrary` | Optional `'libc++'` on `wasm32-wasi-console`. Changes the request digest. Omit for C and for the language-only C++ profile. |
| `operation` | Optional `'build'` (default), `'check'`, `'complete'`, `'hover'` or `'definition'`. All use the selected target, includes and runtime headers. `check` runs Clang with `-fsyntax-only`. The other analysis modes support [completion and signature help](#completion-and-signature-help) and [source navigation](#source-navigation). |
| `at` | Required for completion, hover and definition. Supply `{file, line, column}` with 1-based lines and UTF-8 byte columns. |
| `includeDirs` | Optional relative directories within `files` searched for `<...>` includes (`-I`), e.g. `["include"]` for a library laid out as `include/crisp/x.h`. At most 16; recorded in the digest only when non-empty. |
| `debug` | Optional `true`: compile with DWARF (`-g`, sources named under the fixed compilation directory `/src`). Supported for `stm32f103-console` (LabWired) and, from adapter 0.6.0, for `riscv32-console` at `-O0` only (DWARF 4 with frame pointers). Other targets and optimized RV32 debug requests fail at the request stage. Part of the request digest only when `true`. |
| `sources` | Optional `{ path: { documentId, revision } }`, echoed in the result. |
| `package` | Optional `{ name, version, manifestSha256 }`. A mismatch with the loaded package is refused (`package-mismatch`). |

## Result

`{ jobId, ok, stage, artifact, sha256, diagnostics, log, request: { digest, sources },
timings, memory: { peakBytes }, adapter }`.

- `stage` is `request` for invalid input, `check`, `complete`, `hover` or `definition` for analysis, and
  `null` on build success or `compile` or `link` on build failure.
- Only a successful build returns an `artifact` (`Uint8Array`) and `sha256`.
  Analysis and failed builds return `null` for both.
- `diagnostics[]`: `{ stage, severity, code, message, file?, line?, column?, symbol? }`;
  codes include `missing-include`, `compile-error`, `undefined-symbol`,
  `link-error`, `tool-failure`, `tool-init`, `tool-abort`, `artifact-too-large`, `bad-request`,
  `package-mismatch`.
- `request.digest` is SHA-256 over target, options, units, exports and a SHA-256
  per input file (`requestDigest()`), so a consumer can check that a result belongs
  to the request it is about to display.
- A rejected Clang or LLD instantiation returns `tool-init` at the compile
  or link stage. It has zero run time. A tool that never settles still
  falls under the Worker watchdog.
- Compiling never runs the program. `packages/runner` is a separate module.

## Completion and signature help

`operation: 'complete'` returns diagnostics and two independent lists in Clang's
order. Each holds up to 500 entries.

- `items` contains `{name, signature, returnType, params, kind}`. The kind is
  `function`, `variable`, `macro` or `pattern`. `truncated` reports omitted items.
- `signatures` contains one entry for each overload Clang suggests at the
  cursor. It is empty outside a call when Clang offers no overloads.
  `signaturesTruncated` reports omitted overloads.

For a declaration `int scale(int v);`, placing the cursor just after `scale(`
returns the following entry in `signatures`.

```js
{ signature: 'int scale(int v)', activeParameter: 'int v', activeRange: [10, 15] }
```

Use `signature.slice(...activeRange)` to highlight the parameter. The offsets
are zero-based UTF-16 code units in the displayed signature, with the end
excluded. Both active fields are `null` when Clang marks no current parameter.
Clang's printed overloads can omit optional parameters and variadic tails.
Check both `request.digest` and the echoed `at` before displaying a result.
Moving the cursor alone leaves the source digest unchanged.

## Source navigation

Adapter 0.8.0 uses the installed Clang to resolve project symbols. Check
`(await compiler.capabilities()).operations?.includes('definition')` first.
The cursor must be in a source file listed in `units`. Headers can be destinations.
The [21 shared cases](../tests/navigation-cases.mjs) run under Node and in
the installed browser Worker, including static members and mixed C and C++ linkage.

```js
const query = {
  target: 'wasm32-unknown-unknown', opt: '-O0', units: ['main.c', 'calc.c'],
  files: {
    'calc.h': 'int scale(int);',
    'main.c': '#include "calc.h"\nint answer(void) { return scale(6); }',
    'calc.c': '#include "calc.h"\nint scale(int n) { return n * 7; }',
  },
  at: { file: 'main.c', line: 2, column: 27 },
};
const hover = await compiler.compile({ ...query, operation: 'hover' });
const jump = await compiler.compile({ ...query, operation: 'definition' });
// hover.symbol.type === 'int (int)'
// hover.symbol.declaration.file === 'calc.h'
// jump.definition === { file: 'calc.c', line: 2, column: 5, length: 5 } by value
```

- Both results echo `at`. When resolved, `symbol` has `name`, Clang `kind`,
  `type`, the token `range` at the cursor and its `declaration`. Locations carry
  a file, line, column and byte length. The end is exclusive.
- Hover inspects only the selected unit. Definition follows local Clang IDs
  and redeclarations. For an external function or variable it can scan other units that
  include the same project declaration and agree on linkage name and type.
  This includes static class members and zero-argument C functions called
  from C++. File-static names and anonymous namespaces remain local.
  Multiple candidate bodies give `ambiguous: true` and `definition: null`.
  A declaration without a body remains available separately.
- Expect a null symbol for comments, expansion-only macro locations,
  system declarations and unsupported constructs such as type references.
  The supported cases include ordinary functions, C++ overloads, parameters,
  variables and fields. No index survives a request.
- Before displaying anything, match the current package, source digest,
  document revisions, requested operation and cursor to the completed job.
  A position outside the line or inside a UTF-8 sequence is a bad request.
- The JSON AST is generated only on demand. The module adapter loads its
  resolver lazily. The single-file adapter embeds it for offline use.
  Defaults allow eight units (`maxNavigationUnits`) and 4 MiB of total AST
  output (`maxAstBytes`) per query. Large template headers such as `<vector>`
  can exceed this budget. `analysis-limit`, `invalid-ast` and compiler errors
  suppress partial results. No AST is returned in a log or message.
  `memory.astBytes` measures captured output separately from peak tool
  linear memory. Neither measurement includes JavaScript object overhead.

## Limits

`DEFAULT_LIMITS`: 64 files, 1 MiB per file, 4 MiB input, 16 MiB artifact, 1 MiB
log (truncated, marked), 60 s wall clock per job, 180 s to load the compiler in a
new Worker (`initTimeLimitMs`; a stall rejects with `init-timeout` naming the last
reported stage, e.g. `compile-modules`). Request bounds are checked before
any tool runs. Wall clock is enforced by the handle, which terminates the Worker.
Linear memory per tool instance is capped at build time (`-sMAXIMUM_MEMORY`,
512 MiB, recorded in the manifest as `host.maxMemoryBytes`); exceeding it aborts
that instance and the job fails with `tool-abort`.

## Lifecycle and resource release

- **Per invocation:** every Clang or LLD run instantiates a *fresh* Emscripten
  instance from a cached, compiled `WebAssembly.Module`. Its linear memory, MEMFS
  and exit state are referenced only by that call and become garbage when it
  returns; outputs are copied out first. Nothing persists between invocations, so
  LLD's single-use/reuse contract does not arise: a fatal error simply discards
  that instance.
- **Per Worker:** the compiled modules and the verified resource-header bytes are
  held for the Worker's life. Jobs are serialized, so at most one tool instance is
  live at a time (plus the previous one until GC).
- **Stop / timeout / crash:** the handle terminates the Worker, which releases
  everything it held at once. The next job starts a new Worker *generation*;
  messages from older generations are counted in `stats.ignoredMessages` and never
  delivered.
- **Dispose:** rejects queued and running jobs and terminates the Worker.
  Later `submit()` calls reject with `disposed`.

Evidence: `tests/lifecycle.mjs` (100 alternating jobs, file-visibility probe,
queued and running cancel, Stop settling time, package mismatch, every limit,
timeout recovery, dispose), run by `tests/browser/qualify.mjs --suite lifecycle`.
