// Environment-neutral driver for the WASM-hosted Clang and LLD.
// Runs in a browser Worker (packages/worker) and under Node for supplier tests.
//
// Every tool invocation gets a FRESH Emscripten instance created from a cached
// compiled WebAssembly.Module: the virtual filesystem, heap and exit state of
// one invocation can never leak into the next. Compiling an instance is the
// expensive part and happens once per Toolchain.

export const ADAPTER_VERSION = '0.1.0';

const SAFE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9_.\/-]+$/;

export async function sha256Hex(bytes) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const now = () => globalThis.performance.now();

export class Toolchain {
  // clangFactory/lldFactory: Emscripten MODULARIZE factories.
  // clangWasm/lldWasm: WebAssembly.Module or bytes.
  // resourceFiles: { 'include/stdint.h': Uint8Array|string, ... } placed under /resource.
  static async load({ clangFactory, lldFactory, clangWasm, lldWasm, resourceFiles }) {
    const t0 = now();
    const toModule = (w) => (w instanceof WebAssembly.Module ? w : WebAssembly.compile(w));
    const [clangModule, lldModule] = await Promise.all([toModule(clangWasm), toModule(lldWasm)]);
    const tc = new Toolchain();
    tc.tools = {
      clang: { factory: clangFactory, module: clangModule, argv0: 'clang' },
      lld: { factory: lldFactory, module: lldModule, argv0: 'wasm-ld' },
    };
    tc.resourceFiles = resourceFiles;
    tc.loadMs = now() - t0;
    return tc;
  }

  // Run one tool invocation in a new instance. Returns exit code, logs and the
  // requested output files (absent outputs are simply missing from the map).
  async run(toolName, args, inputs, outputs) {
    const tool = this.tools[toolName];
    let stdout = '';
    let stderr = '';
    const t0 = now();
    const mod = await tool.factory({
      thisProgram: tool.argv0,
      noInitialRun: true,
      print: (s) => { stdout += `${s}\n`; },
      printErr: (s) => { stderr += `${s}\n`; },
      instantiateWasm(imports, done) {
        WebAssembly.instantiate(tool.module, imports).then((inst) => done(inst, tool.module));
        return {};
      },
    });
    const t1 = now();
    const write = (path, data) => {
      const dir = path.split('/').slice(0, -1).join('/');
      if (dir) mod.FS.mkdirTree(dir);
      mod.FS.writeFile(path, data);
    };
    if (toolName === 'clang') {
      for (const [p, data] of Object.entries(this.resourceFiles)) write(`/resource/${p}`, data);
    }
    mod.FS.mkdirTree('/work');
    mod.FS.chdir('/work');
    for (const [p, data] of Object.entries(inputs)) write(`/work/${p}`, data);

    let exitCode;
    try {
      exitCode = mod.callMain(args);
    } catch (e) {
      if (e && typeof e.status === 'number') exitCode = e.status;
      else { stderr += `[crispllvm] ${toolName} aborted: ${e && e.message ? e.message : e}\n`; exitCode = 134; }
    }
    const files = {};
    for (const p of outputs) {
      try {
        files[p] = mod.FS.readFile(`/work/${p}`);
      } catch { /* not produced */ }
    }
    return { exitCode, stdout, stderr, files, instantiateMs: t1 - t0, runMs: now() - t1 };
  }
}

// --- diagnostics ----------------------------------------------------------

const CLANG_DIAG = /^(.*?):(\d+):(\d+): (fatal error|error|warning|note): (.*)$/;
const LLD_DIAG = /^(?:\S*?ld\S*|lld): (error|warning): (.*)$/;

export function parseDiagnostics(stage, text, objectToSource = {}) {
  const out = [];
  for (const line of text.split('\n')) {
    let m = CLANG_DIAG.exec(line);
    if (m) {
      const [, file, l, c, sev, message] = m;
      const severity = sev === 'fatal error' ? 'error' : sev;
      let code = severity === 'error' ? 'compile-error' : severity;
      if (/file not found/.test(message)) code = 'missing-include';
      out.push({ stage, severity, code, file, line: +l, column: +c, message });
      continue;
    }
    m = LLD_DIAG.exec(line);
    if (m) {
      const [, severity, message] = m;
      const d = { stage, severity, code: severity === 'error' ? 'link-error' : severity, message };
      const u = /^(?:(\S+?\.o): )?undefined symbol: (.+)$/.exec(message);
      if (u) {
        d.code = 'undefined-symbol';
        d.symbol = u[2].trim();
        if (u[1] && objectToSource[u[1]]) d.file = objectToSource[u[1]];
      }
      out.push(d);
    }
  }
  return out;
}

// --- build ----------------------------------------------------------------

export const TARGETS = {
  'wasm32-unknown-unknown': {
    // Freestanding: no libc, no start file, explicitly declared exports only.
    clang: ['--target=wasm32-unknown-unknown', '-ffreestanding', '-nostdlib'],
    lld: ['--no-entry'],
    output: 'out.wasm',
  },
};

const OPT = new Set(['-O0', '-O1', '-O2', '-Os', '-Oz']);

export function validateRequest(req) {
  const errs = [];
  if (!req || typeof req !== 'object') return ['request must be an object'];
  if (!TARGETS[req.target]) errs.push(`unknown target ${req.target}`);
  if (!OPT.has(req.opt)) errs.push(`unsupported optimization option ${req.opt}`);
  const names = Object.keys(req.files || {});
  for (const n of names) if (!SAFE_PATH.test(n)) errs.push(`unsafe file path ${n}`);
  if (!Array.isArray(req.units) || req.units.length === 0) errs.push('units must name at least one source');
  for (const u of req.units || []) {
    if (!names.includes(u)) errs.push(`unit ${u} is not in files`);
    if (!/\.c$/.test(u)) errs.push(`unit ${u} is not a .c file`);
  }
  for (const e of req.exports || []) if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(e)) errs.push(`bad export ${e}`);
  return errs;
}

// Compile every unit, then link. A failed build NEVER carries an artifact.
export async function buildProject(tc, req) {
  const t0 = now();
  const errs = validateRequest(req);
  if (errs.length) {
    return { ok: false, stage: 'request', artifact: null, sha256: null, log: errs.join('\n'),
      diagnostics: errs.map((message) => ({ stage: 'request', severity: 'error', code: 'bad-request', message })),
      timings: { totalMs: now() - t0 }, adapter: ADAPTER_VERSION };
  }
  const target = TARGETS[req.target];
  const enc = new TextEncoder();
  const inputs = Object.fromEntries(Object.entries(req.files)
    .map(([k, v]) => [k, typeof v === 'string' ? enc.encode(v) : v]));
  const logs = [];
  const diagnostics = [];
  const timings = { compile: [], link: null };
  const objects = {};
  const objectToSource = {};
  let compileFailed = false;

  for (const unit of req.units) {
    const obj = unit.replace(/\.c$/, '.o');
    const args = [...target.clang, '-resource-dir', '/resource', '-fno-color-diagnostics',
      req.opt, '-c', unit, '-o', obj];
    const r = await tc.run('clang', args, inputs, [obj]);
    logs.push(`$ clang ${args.join(' ')}\n${r.stderr}${r.stdout}[exit ${r.exitCode}]`);
    timings.compile.push({ unit, instantiateMs: r.instantiateMs, runMs: r.runMs });
    diagnostics.push(...parseDiagnostics('compile', r.stderr));
    if (r.exitCode !== 0 || !r.files[obj]) {
      compileFailed = true;
      if (!diagnostics.some((d) => d.stage === 'compile' && d.severity === 'error')) {
        diagnostics.push({ stage: 'compile', severity: 'error', code: 'tool-failure', file: unit,
          message: `clang exited ${r.exitCode} without a diagnostic` });
      }
      continue;
    }
    objects[obj] = r.files[obj];
    objectToSource[obj] = unit;
  }

  const fail = (stage) => ({ ok: false, stage, artifact: null, sha256: null, log: logs.join('\n'),
    diagnostics, timings: { ...timings, totalMs: now() - t0 }, adapter: ADAPTER_VERSION });
  if (compileFailed) return fail('compile');

  const lldArgs = [...target.lld, ...(req.exports || []).map((e) => `--export=${e}`),
    ...Object.keys(objects), '-o', target.output];
  const r = await tc.run('lld', lldArgs, objects, [target.output]);
  logs.push(`$ wasm-ld ${lldArgs.join(' ')}\n${r.stderr}${r.stdout}[exit ${r.exitCode}]`);
  timings.link = { instantiateMs: r.instantiateMs, runMs: r.runMs };
  diagnostics.push(...parseDiagnostics('link', r.stderr, objectToSource));
  if (r.exitCode !== 0 || !r.files[target.output]) {
    if (!diagnostics.some((d) => d.stage === 'link' && d.severity === 'error')) {
      diagnostics.push({ stage: 'link', severity: 'error', code: 'tool-failure',
        message: `wasm-ld exited ${r.exitCode} without a diagnostic` });
    }
    return fail('link');
  }
  const artifact = r.files[target.output];
  return { ok: true, stage: null, artifact, sha256: await sha256Hex(artifact), log: logs.join('\n'),
    diagnostics, timings: { ...timings, totalMs: now() - t0 }, adapter: ADAPTER_VERSION };
}
