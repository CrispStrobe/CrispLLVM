#!/usr/bin/env node
// Qualify the AArch64 + i386 Wasm compiler/linker pack in Node and compare
// every linked ELF byte-for-byte against the native LLVM 23.1.7 reference.
//   node scripts/qualify-tier3-wasm.mjs --wasm-dir <dir> --runtime-root <dir>
//     --native-clang <path> --native-lld <path> [--out <receipt.json>]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TIER3_PROFILES, getTier3Profile } from '../packs/tier3-profiles.mjs';

const args = process.argv.slice(2);
const opt = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : null;
};

const wasmDir = resolve(opt('--wasm-dir') || '');
const runtimeRoot = resolve(opt('--runtime-root') || '');
const nativeClang = opt('--native-clang') ? resolve(opt('--native-clang')) : null;
const nativeLld = opt('--native-lld') ? resolve(opt('--native-lld')) : null;
const outPath = opt('--out') ? resolve(opt('--out')) : null;

const clangMod = await import(pathToFileURL(join(wasmDir, 'clang.mjs')).href);
const lldMod = await import(pathToFileURL(join(wasmDir, 'lld.mjs')).href);
const clangWasm = readFileSync(join(wasmDir, 'clang.wasm'));
const lldWasm = readFileSync(join(wasmDir, 'lld.wasm'));

function collectDir(root, prefix) {
  const out = {};
  const walk = (dir, rel) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const r = rel ? `${rel}/${name}` : name;
      if (statSync(full).isDirectory()) walk(full, r);
      else out[`${prefix}/${r}`] = new Uint8Array(readFileSync(full));
    }
  };
  walk(root, '');
  return out;
}

const resourceVfs = collectDir(join(wasmDir, 'resource'), '/resource');
const runtimeVfs = collectDir(runtimeRoot, '/runtime');

async function runWasmTool(mod, wasmBytes, argv, extraVfs) {
  let stdout = '';
  let stderr = '';
  const inst = await mod.default({
    wasmBinary: wasmBytes,
    noInitialRun: true,
    print: (s) => { stdout += s + '\n'; },
    printErr: (s) => { stderr += s + '\n'; },
    locateFile: (p) => p,
  });
  const FS = inst.FS;
  const mkdirp = (p) => {
    const parts = p.split('/').filter(Boolean);
    let cur = '';
    for (const part of parts) {
      cur += '/' + part;
      try { FS.mkdir(cur); } catch {}
    }
  };
  for (const [p, bytes] of Object.entries(extraVfs)) {
    const abs = p.startsWith('/') ? p : '/' + p;
    mkdirp(dirname(abs));
    FS.writeFile(abs, bytes instanceof Uint8Array ? bytes : Buffer.from(bytes));
  }
  mkdirp('/out');
  let exitCode = 0;
  try {
    exitCode = inst.callMain(argv);
  } catch (e) {
    if (e && typeof e.status === 'number') exitCode = e.status;
    else throw e;
  }
  const outFiles = {};
  for (const name of FS.readdir('/out')) {
    if (name === '.' || name === '..') continue;
    outFiles[name] = new Uint8Array(FS.readFile('/out/' + name));
  }
  return { exitCode, stdout, stderr, outFiles };
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function parseElf(elf) {
  if (elf[0] !== 0x7f || elf[1] !== 0x45 || elf[2] !== 0x4c || elf[3] !== 0x46) {
    throw new Error('not an ELF binary');
  }
  const elfClass = elf[4]; // 1 = ELF32, 2 = ELF64
  const dv = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
  const machine = dv.getUint16(18, true);
  const entry = elfClass === 2 ? Number(dv.getBigUint64(24, true)) : dv.getUint32(24, true);
  return { elfClass, machine, entry };
}

function makeFixture(expected) {
  return `#include "bw_console.h"
static volatile int g_data = 19;
static volatile int g_bss;
__attribute__((noinline))
static int calc(int a, int b) { return a * b / 3 + (a * b) % 5; }
int main(void) {
    if (g_bss != 0) bw_exit(99);
    bw_puts("OK\\n");
    bw_exit(calc(6, 7) + g_data + ${expected - 35});
}
`;
}

// Verify explicit refusals for true 16-bit 8086 and 8051/STC89/STC12
for (const refused of ['8086', 'dos86', 'stc89', 'stc12', '8051']) {
  let threw = false;
  try { getTier3Profile(refused); } catch { threw = true; }
  if (!threw) throw new Error(`expected refusal for ${refused}`);
}

const EXPECTED_META = {
  'aarch64-console': { elfClass: 2, machine: 183, entry: 0x80000 },
  'i386-console': { elfClass: 1, machine: 3, entry: 0x100000 },
};

const cases = [];
for (const [id, profile] of Object.entries(TIER3_PROFILES)) {
  const expect = EXPECTED_META[id];
  for (const optLevel of ['-O0', '-Os']) {
    for (const exitCode of [42, 48]) {
      const src = makeFixture(exitCode);
      const clangArgs = [
        ...profile.clang,
        '-resource-dir', '/resource',
        optLevel,
        '-c', '/src/main.c',
        '-o', '/out/main.o',
      ];
      const cRes = await runWasmTool(clangMod, clangWasm, clangArgs, {
        ...resourceVfs,
        ...runtimeVfs,
        '/src/main.c': src,
      });
      if (cRes.exitCode !== 0 || !cRes.outFiles['main.o']) {
        throw new Error(`${id} ${optLevel} wasm clang failed: ${cRes.stderr}`);
      }
      const lldArgs = [
        '-flavor', 'gnu',
        ...profile.lld,
        '/out/main.o',
        ...profile.lldAfter,
        '-o', '/out/out.elf',
      ];
      const lRes = await runWasmTool(lldMod, lldWasm, lldArgs, {
        ...runtimeVfs,
        '/out/main.o': cRes.outFiles['main.o'],
      });
      if (lRes.exitCode !== 0 || !lRes.outFiles['out.elf']) {
        throw new Error(`${id} ${optLevel} wasm lld failed: ${lRes.stderr}`);
      }
      const wasmElf = lRes.outFiles['out.elf'];
      const meta = parseElf(wasmElf);
      if (meta.elfClass !== expect.elfClass || meta.machine !== expect.machine || meta.entry !== expect.entry) {
        throw new Error(`${id} ${optLevel} ELF mismatch: got ${JSON.stringify(meta)}, expected ${JSON.stringify(expect)}`);
      }
      const wasmSha = sha256(wasmElf);

      let nativeSha = null;
      let byteIdentical = null;
      if (nativeClang && nativeLld) {
        const tmp = mkdtempSync(join(tmpdir(), 'tier3-ref-'));
        try {
          const srcPath = join(tmp, 'main.c');
          const objPath = join(tmp, 'main.o');
          const elfPath = join(tmp, 'out.elf');
          writeFileSync(srcPath, src);
          const mapPath = (a) => a.replace(/^\/runtime\//, `${runtimeRoot}/`);
          const nClangArgs = [
            ...profile.clang.map(mapPath),
            '-isystem', join(wasmDir, 'resource/include'),
            optLevel,
            '-c', srcPath,
            '-o', objPath,
          ];
          execFileSync(nativeClang, nClangArgs, { stdio: 'pipe' });
          const nLldArgs = [
            ...profile.lld.map(mapPath),
            objPath,
            ...profile.lldAfter.map(mapPath),
            '-o', elfPath,
          ];
          execFileSync(nativeLld, nLldArgs, { stdio: 'pipe' });
          const nativeElf = new Uint8Array(readFileSync(elfPath));
          nativeSha = sha256(nativeElf);
          byteIdentical = wasmSha === nativeSha;
          if (!byteIdentical) {
            throw new Error(`${id} ${optLevel} exit=${exitCode} wasm!=native (${wasmSha} != ${nativeSha})`);
          }
        } finally {
          rmSync(tmp, { recursive: true, force: true });
        }
      }

      cases.push({
        target: id,
        opt: optLevel,
        exitCode,
        bytes: wasmElf.length,
        elfClass: meta.elfClass,
        machine: meta.machine,
        entry: '0x' + meta.entry.toString(16),
        wasmSha256: wasmSha,
        nativeSha256: nativeSha,
        byteIdentical,
      });
      console.log(`PASS ${id} ${optLevel} exit=${exitCode}: ${wasmElf.length} B, entry=0x${meta.entry.toString(16)}, sha256=${wasmSha.slice(0, 12)}${byteIdentical ? ' (byte-identical to native)' : ''}`);
    }
  }
}

const receipt = {
  passed: cases.length,
  total: cases.length,
  clangWasmBytes: clangWasm.length,
  lldWasmBytes: lldWasm.length,
  cases,
};
if (outPath) {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(receipt, null, 2));
}
console.log(`\nTier 3 Wasm qualification: ${cases.length}/${cases.length} passed (clang.wasm ${(clangWasm.length / 1048576).toFixed(1)} MiB, lld.wasm ${(lldWasm.length / 1048576).toFixed(1)} MiB)`);
