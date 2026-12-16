#!/usr/bin/env node
// Assemble the minimal browser pack from build-wasm.sh output and this repository,
// using lock/package-allowlist.json as the exact file list, and write manifest.json.
//   node scripts/assemble-package.mjs <wasmOut> <pkgDir> [--version <v>]
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleAdapter } from './bundle-adapter.mjs';
import { WASI_STDIN } from '../packages/runner/wasi-console.mjs';
import { TIER1_PROFILES } from '../packs/tier1-profiles.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const [wasmOut, pkgDir] = process.argv.slice(2, 4).map((p) => resolve(p));
const vi = process.argv.indexOf('--version');
const version = vi > 0 ? process.argv[vi + 1] : '0.0.0-dev';
const ni = process.argv.indexOf('--native');
const nativeOut = ni > 0 ? resolve(process.argv[ni + 1]) : null;
const t1i = process.argv.indexOf('--include-tier1');
const tier1Root = t1i > 0 ? resolve(process.argv[t1i + 1]) : null;

const allowRaw = JSON.parse(readFileSync(join(ROOT, 'lock/package-allowlist.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(ROOT, 'lock/inputs.json'), 'utf8'));
const problems = [];
const libcxx = {
  request: { cxxLibrary: 'libc++' },
  language: 'C++20, static libc++ and libc++abi, no exceptions, RTTI, threads, thread-safe statics, filesystem or localization',
  scope: ['vector', 'string', 'algorithm'],
  headers: 'gzip-json-v1',
  headerCount: 0, headerBytes: 0, encodedBytes: 0,
};

// One compressed file keeps thousands of small headers out of the sequential
// installer. Each row holds a relative path and the exact UTF-8 header text.
function packHeaders(root) {
  const paths = readdirSync(root, { recursive: true }).filter((p) => statSync(join(root, p)).isFile()).sort();
  const entries = paths.map((p) => {
    const data = readFileSync(join(root, p));
    const text = data.toString('utf8');
    if (!Buffer.from(text).equals(data)) throw new Error(`libc++ header is not UTF-8: ${p}`);
    libcxx.headerBytes += data.length;
    return [p, text];
  });
  for (const name of [...libcxx.scope, '__config_site']) {
    if (!paths.includes(name)) throw new Error(`missing libc++ header: ${name}`);
  }
  const encoded = Buffer.from(JSON.stringify(entries));
  libcxx.headerCount = entries.length;
  libcxx.encodedBytes = encoded.length;
  return gzipSync(encoded, { level: 9 });
}

// A tree is declared once (prefix, source, license) and expanded here into one
// entry per file, so the manifest still inventories every member individually.
const treeFiles = [];
for (const t of allowRaw.trees || []) {
  const [kind, rel] = t.from.split(/:(.*)/s);
  if (kind !== 'native' || !nativeOut) { problems.push(`tree ${t.prefix} needs --native <native-out>`); continue; }
  const root = join(nativeOut, rel);
  const files = existsSync(root) ? readdirSync(root, { recursive: true }).filter((p) => statSync(join(root, p)).isFile()).sort() : [];
  if (files.length < (t.minFiles || 1)) problems.push(`tree ${t.prefix} has ${files.length} files, expected at least ${t.minFiles || 1}`);
  for (const p of files) {
    treeFiles.push({ path: `${t.prefix}${p}`, from: `native:${rel}${p}`, inventory: t.inventory, component: t.component, license: t.license });
  }
}
const tier1Files = [];
if (tier1Root) {
  for (const id of Object.keys(TIER1_PROFILES)) {
    for (const [rel, component, license] of [
      ['crt0.o', 'crispllvm-runtime', 'Apache-2.0'],
      ['link.ld', 'crispllvm-runtime', 'Apache-2.0'],
      ['include/bw_console.h', 'crispllvm-runtime', 'Apache-2.0'],
      ['libbwconsole.a', 'crispllvm-runtime', 'Apache-2.0'],
      ['libclang_rt.builtins.a', 'compiler-rt-builtins', 'Apache-2.0 WITH LLVM-exception'],
    ]) {
      tier1Files.push({
        path: `runtime/${id}/${rel}`,
        from: `tier1:${id}/${rel}`,
        inventory: 'target-runtime',
        component,
        license,
      });
    }
  }
}
const allow = { ...allowRaw, files: [...allowRaw.files, ...treeFiles, ...tier1Files] };

rmSync(pkgDir, { recursive: true, force: true });
mkdirSync(pkgDir, { recursive: true });
for (const f of allow.files) {
  const [kind, rel] = f.from.split(/:(.*)/s);
  if (kind === 'generated' && rel === 'libcxx-headers' && nativeOut) {
    mkdirSync(dirname(join(pkgDir, f.path)), { recursive: true });
    writeFileSync(join(pkgDir, f.path), packHeaders(join(nativeOut, 'runtime/wasm32-wasi-console/libcxx/include/c++/v1')));
    continue;
  }
  if (kind === 'generated' && rel === 'crispllvm-adapter.js') {
    writeFileSync(join(pkgDir, f.path), bundleAdapter());
    continue;
  }
  if (kind === 'native' && !nativeOut) { problems.push(`${f.path} needs --native <native-out>`); continue; }
  const src = kind === 'wasm'
    ? join(wasmOut, rel)
    : kind === 'native'
      ? join(nativeOut, rel)
      : kind === 'tier1'
        ? join(tier1Root, rel)
        : join(ROOT, rel);
  if (!existsSync(src)) { problems.push(`missing ${f.path} (from ${f.from})`); continue; }
  mkdirSync(dirname(join(pkgDir, f.path)), { recursive: true });
  cpSync(src, join(pkgDir, f.path));
}

// Report what the build produced that the allowlist leaves out, so a header set
// change in a new LLVM release is a reviewed decision rather than silent drift.
const shippedHeaders = new Set(allow.files.filter((f) => f.path.startsWith('resource/include/')).map((f) => f.path));
const builtHeaders = existsSync(join(wasmOut, 'resource/include'))
  ? readdirSync(join(wasmOut, 'resource/include'), { recursive: true })
    .filter((p) => statSync(join(wasmOut, 'resource/include', p)).isFile())
  : [];
const omittedHeaders = builtHeaders.filter((p) => !shippedHeaders.has(`resource/include/${p}`)).length;

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const walk = (d) => readdirSync(d, { recursive: true }).map((p) => join(d, p)).filter((p) => statSync(p).isFile());
const actual = walk(pkgDir).map((p) => relative(pkgDir, p)).sort();
const expected = allow.files.map((f) => f.path).sort();
for (const p of actual) if (!expected.includes(p)) problems.push(`unexpected file ${p}`);
for (const p of expected) if (!actual.includes(p)) problems.push(`allowlisted file absent ${p}`);
for (const f of allow.files) if (!f.license) problems.push(`no license for ${f.path}`);
if (problems.length) {
  for (const p of problems) console.error(`PACKAGE ${p}`);
  process.exit(1);
}

const readText = (p) => (existsSync(join(wasmOut, p)) ? readFileSync(join(wasmOut, p), 'utf8').trim() : null);
const linkFlags = (readText('EMSCRIPTEN_LINK_FLAGS.txt') || '').split('\n').filter(Boolean);
const flagValue = (name) => { const f = linkFlags.find((x) => x.startsWith(`-s${name}=`)); return f ? Number(f.split('=')[1]) : null; };
const manifest = {
  schema: 'crispllvm-package/1',
  name: 'crispllvm-wasm-minimal',
  version,
  navigation: { operations: ['hover', 'definition'], scope: 'project symbols with physical locations in the Clang JSON AST' },
  adapter: readFileSync(join(ROOT, 'packages/core/llvm-core.mjs'), 'utf8').match(/ADAPTER_VERSION = '([^']+)'/)[1],
  host: {
    triple: 'wasm32-unknown-emscripten',
    requirements: ['WebAssembly MVP + bulk-memory', 'module Worker', 'no SharedArrayBuffer', 'no pthreads'],
    clang: { js: 'clang.mjs', wasm: 'clang.wasm' },
    lld: { js: 'lld.mjs', wasm: 'lld.wasm', flavor: 'wasm-ld' },
    emscripten: readText('EMCC_VERSION.txt'),
    linkFlags,
    // Per tool instance; one instance runs at a time.
    maxMemoryBytes: flagValue('MAXIMUM_MEMORY'),
    initialHeapBytes: flagValue('INITIAL_HEAP'),
  },
  inputs: {
    llvm: { release: lock.sources['llvm-project'].release, commit: lock.sources['llvm-project'].commit,
      sha256: lock.sources['llvm-project'].sha256, major: readText('LLVM_MAJOR.txt') },
    buildContainer: `${lock.containers.build.image}@${lock.containers.build.digest}`,
    ninja: lock.tools.ninja.version,
    sourceRevision: process.env.GITHUB_SHA || null,
  },
  targets: {
    'wasm32-unknown-unknown': {
      profile: 'freestanding-c',
      runtime: 'none (explicitly declared exports, no imports)',
      evidence: 'reports/ in the producing CI run; a target is unqualified until its stages pass there',
    },
    'riscv32-console': {
      profile: 'freestanding-c',
      cpu: 'rv32imac', abi: 'ilp32 (soft-float)', image: 'ELF32 executable, .text at 0x1000, stack top 0x80000',
      machine: 'Brickwright RV32 console (bw-board RiscV32Machine): Linux-style ecall write (64) / exit (93)',
      runtime: 'runtime/riscv32-console: crt0.o, link.ld, bw_console.h + libbwconsole.a, compiler-rt builtins',
      debug: 'DWARF 4 at -O0 only, frame pointers retained, sources under /src',
      evidence: 'reports/ in the producing CI run; a target is unqualified until its stages pass there',
    },
    'atmega328p-console': {
      profile: 'freestanding-c (integer)',
      cpu: 'atmega328p (avr5)', image: 'ELF + Intel HEX (result.hex); flash from 0 with vectors, SRAM 0x100-0x8FF',
      machine: 'Arduino Uno console (avr8js): USART0 9600 baud at 16 MHz; exit code = GPIOR0 at bw_halt',
      runtime: 'runtime/atmega328p-console: crt0.o, link.ld, bw_console.h + libbwconsole.a, CrispLLVM 32-bit helpers + compiler-rt builtins',
      limits: 'integer C only: floating point is not qualified on this target',
      evidence: 'reports/ in the producing CI run; a target is unqualified until its stages pass there',
    },
    'stm32f103-console': {
      profile: 'freestanding-c',
      cpu: 'cortex-m3 (thumbv7m)', abi: 'aapcs, soft float', image: 'ELF32 executable; flash 0x08000000 (64 KiB) with the vector table first, SRAM 0x20000000 (20 KiB)',
      machine: 'STM32F103C8 on LabWired (Brickwright STM32F103 board): USART1 (PA9) at 115200 baud from the 8 MHz reset clock; exit code = r0 at bw_halt; an unhandled exception halts in bw_fault',
      runtime: 'runtime/stm32f103-console: crt0.o, link.ld, bw_console.h + libbwconsole.a, compiler-rt builtins (arm EABI)',
      evidence: 'reports/ in the producing CI run; a target is unqualified until its stages pass there',
    },
    'wasm32-wasi-console': {
      profile: 'hosted-c (WASI preview1 console)',
      runtime: 'runtime/wasm32-wasi-console: wasi-libc (dlmalloc, static) + compiler-rt builtins; run with wasi-console.mjs',
      imports: 'wasi_snapshot_preview1: args/environ, fd_write (stdout/stderr), fd_read (buffered stdin), proc_exit, clocks, random; no filesystem',
      stdin: WASI_STDIN,
      libcxx,
      cxx: 'default for units .cpp/.cc: C++20 without exceptions, RTTI or a C++ standard library (-fno-exceptions -fno-rtti -fno-threadsafe-statics); global constructors/destructors run; operator new/delete over malloc (exhaustion aborts); a pure virtual call traps',
      evidence: 'reports/ in the producing CI run; a target is unqualified until its stages pass there',
    },
    ...(tier1Root
      ? Object.fromEntries(Object.entries(TIER1_PROFILES).map(([id, spec]) => [id, {
        profile: spec.backend === 'AVR' ? 'freestanding-c (integer)' : 'freestanding-c',
        board: spec.board,
        backend: spec.backend,
        image: spec.intelHex ? 'ELF + Intel HEX (result.hex)' : 'ELF32 executable',
        runtime: `runtime/${id}: crt0.o, link.ld, bw_console.h + libbwconsole.a, compiler-rt builtins`,
        evidence: 'reports/ in the producing CI run; a target is unqualified until its stages pass there',
      }]))
      : {}),
  },
  licenses: {
    inventories: allow.inventories,
    compilerHostComponents: allow.compilerHostComponents,
    targetRuntimeComponents: allow.targetRuntimeComponents,
  },
  omittedResourceHeaders: omittedHeaders,
  files: allow.files.map((f) => ({ path: f.path, bytes: statSync(join(pkgDir, f.path)).size,
    sha256: sha(join(pkgDir, f.path)), inventory: f.inventory, license: f.license, ...(f.embeds ? { embeds: f.embeds } : {}),
    ...(f.component ? { component: f.component } : {}) })),
};
const added = manifest.files.filter((f) => f.component?.startsWith('wasi-libcxx'));
libcxx.installedBytes = added.reduce((n, f) => n + f.bytes, 0);
libcxx.archiveBytes = added.filter((f) => f.path.endsWith('.a')).reduce((n, f) => n + f.bytes, 0);
console.log('LLVM-12 libc++ sizes', JSON.stringify(libcxx));
writeFileSync(join(pkgDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
const total = manifest.files.reduce((n, f) => n + f.bytes, 0);
console.log(`assembled ${manifest.files.length} files, ${total} bytes, ${omittedHeaders} built headers omitted by the allowlist`);
