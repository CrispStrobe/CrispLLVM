# Worker API (LLVM-02)

Adapter version `0.2.0` (`ADAPTER_VERSION` in `packages/core/llvm-core.mjs`).
Applications use the main-thread handle; the Worker protocol behind it is internal.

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

A job is rejected with `CompileStopped` (`code`: `cancelled`, `timeout`,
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
log (truncated, marked), 60 s wall clock per job. Request bounds are checked before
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
