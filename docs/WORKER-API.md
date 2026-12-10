# Worker API (LLVM-02)

Adapter version `0.4.0` (`ADAPTER_VERSION` in `packages/core/llvm-core.mjs`).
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

`runWasiInWorker(bytes, { onOutput(fd, text), timeoutMs, args, env, stdoutEncoding })`
(single-file adapter) runs a `wasm32-wasi-console` artifact in its own Worker:
output streams as it is written, `stop()` and the time limit terminate the
Worker, and `result` resolves `{ exitCode, stdout, stderr, truncated }` or rejects
with code `stopped` | `timeout` | `failed`. The host offers argv/environ,
stdout/stderr, an empty stdin, clocks and random — no filesystem — and refuses a
module that needs any other import. `runWasiConsole` is the same host in the
calling thread (tests, Node).

## Installation

`installPackage(url, { cacheName?, manifestSha256?, storage?, signal?, onProgress? })`
stages and verifies every member, then activates; `inspectPackage(name, { storage })`
re-verifies offline (`{ installed, complete, missing, invalid }`);
`onProgress` receives `{ file, done, total, bytes, totalBytes }`; aborting `signal`
discards the staged members and leaves any existing installation untouched;
`removePackage(name, { storage })`. Pass the same `storage` to `createCompiler`.

| `storage` | Layout | Notes |
| --- | --- | --- |
| `'indexeddb'` (default) | database `<name>`, store `entries`: `active` → `{ generation, record }`; `<generation>:<path>` → bytes | A new generation is written beside the active one and activated by one small write; old generations are then deleted. Qualified in Chromium, Firefox and WebKit. |
| `'cache'` | Cache Storage `<name>`: `https://crispllvm.pack/<path>`, record at `.crispllvm-installed.json`, staging `<name>.staging` | Playwright's Linux WebKit drops Cache Storage entries across navigations, so this backend is not qualified there. A consumer whose service worker purges unknown caches must retain `<name>`. |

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
optLevels, limits, maxMemoryBytes, loadMs }`.

A job is rejected with `CompileStopped` (`code`: `cancelled`, `timeout`, `init-timeout`,
`disposed`, `worker-crashed`, `init-error`) only when it was stopped; a build that
*ran* and failed resolves with `ok: false`.

## Request

| Field | Meaning |
| --- | --- |
| `target` | A key of `capabilities().targets`; today only `wasm32-unknown-unknown` (freestanding). |
| `opt` | One of `capabilities().optLevels`. |
| `files` | `{ relativePath: string \| Uint8Array }`. The complete file set; nothing else is visible to the compiler. No absolute paths, no `.`/`..` segments. |
| `units` | `.c` files to compile, in order. |
| `exports` | Function names the linked module exports (`--export=`). Nothing is exported implicitly. |
| `operation` | Optional `'build'` (default), `'check'` or `'complete'`. `check` runs Clang with `-fsyntax-only` over the units: diagnostics only, never an artifact (`ok` is false when any error is reported). `complete` runs Clang's own code completion at `at: {file, line, column}` (1-based; `file` a `.c`/`.cpp`/`.cc` in `files`) and returns `items: [{name, signature, returnType, params, kind}]` (`kind`: `function`, `variable`, `macro` or `pattern`; at most 500, `truncated` says when more existed), plus any diagnostics. Both use the target's own flags, include directories and runtime headers, so what is offered is what the build accepts. `request.digest` names the source state (it excludes `operation` and `at`): a consumer drops a result whose digest is not that of its current document. |
| `includeDirs` | Optional relative directories within `files` searched for `<...>` includes (`-I`), e.g. `["include"]` for a library laid out as `include/crisp/x.h`. At most 16; recorded in the digest only when non-empty. |
| `debug` | Optional `true`: compile with DWARF (`-g`, sources named under the fixed compilation directory `/src`). Accepted only for targets whose profile qualifies debug information (`stm32f103-console`: LabWired binds breakpoints, steps and reads variables from it); elsewhere the request is refused. Part of the request digest only when `true`. |
| `sources` | Optional `{ path: { documentId, revision } }`, echoed in the result. |
| `package` | Optional `{ name, version, manifestSha256 }`. A mismatch with the loaded package is refused (`package-mismatch`). |

## Result

`{ jobId, ok, stage, artifact, sha256, diagnostics, log, request: { digest, sources },
timings, memory: { peakBytes }, adapter }`.

- `stage` is `null` on success, otherwise `request`, `compile` or `link`.
- `artifact` (`Uint8Array`) and `sha256` exist **only** when `ok`. A failed build
  never carries bytes, so no earlier artifact can stand in for its result.
- `diagnostics[]`: `{ stage, severity, code, message, file?, line?, column?, symbol? }`;
  codes include `missing-include`, `compile-error`, `undefined-symbol`,
  `link-error`, `tool-failure`, `tool-abort`, `artifact-too-large`, `bad-request`,
  `package-mismatch`.
- `request.digest` is SHA-256 over target, options, units, exports and a SHA-256
  per input file (`requestDigest()`), so a consumer can check that a result belongs
  to the request it is about to display.
- Compiling never runs the program. `packages/runner` is a separate module.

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
