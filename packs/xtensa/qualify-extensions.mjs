#!/usr/bin/env node
// Live Wasm qualifier for Tier 2 Xtensa extension profiles (esp32s2, esp32s3
// windowed; esp8266 call0) reusing the published xtensa-v0.1.1 Wasm Clang/LLD.
//
// Usage:
//   node packs/xtensa/qualify-extensions.mjs --pack <unpacked-xtensa-pack-dir> [--out <receipt.json>]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadPackage } from '../../packages/core/package-loader.mjs';
import { XTENSA_EXTENDED_PROFILES, xtensaExtendedFlags } from './extensions.mjs';

const HERE = new URL('./', import.meta.url);

function parseArgs(argv) {
  const opts = { pack: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--pack') opts.pack = resolve(argv[++i]);
    else if (argv[i] === '--out') opts.out = resolve(argv[++i]);
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (!opts.pack) throw new Error('usage: qualify-extensions.mjs --pack <dir> [--out <file>]');
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const manifest = JSON.parse(readFileSync(`${opts.pack}/manifest.json`, 'utf8'));
const tools = await loadPackage(manifest, {
  readBytes: async (p) => new Uint8Array(readFileSync(`${opts.pack}/${p}`)),
  importFactory: async (p) => import(pathToFileURL(`${opts.pack}/${p}`).href),
});

const mainSrc = `
static int init_val = 40;
static int bss_val;
int main(void) {
  bss_val += 2;
  return init_val + bss_val;
}
`;

const results = [];
for (const [id, spec] of Object.entries(XTENSA_EXTENDED_PROFILES)) {
  const flags = xtensaExtendedFlags(id);
  const bootSrc = readFileSync(new URL(spec.boot, HERE), 'utf8');
  const ldSrc = readFileSync(new URL(spec.linkerScript, HERE), 'utf8');

  const rAsm = await tools.run('clang', flags.assemble, { 'boot.s': bootSrc }, ['boot.o'], { argv0: 'clang' });
  assert.equal(rAsm.exitCode, 0, `${id} boot.s failed: ${rAsm.stderr}`);

  const rCc = await tools.run('clang', flags.compile('main', '-Os'), { 'main.c': mainSrc }, ['main.o'], { argv0: 'clang' });
  assert.equal(rCc.exitCode, 0, `${id} main.c failed: ${rCc.stderr}`);

  const rLd = await tools.run('lld', flags.linkObjects(['main.o']), {
    'boot.o': rAsm.files['boot.o'],
    'main.o': rCc.files['main.o'],
    'board.ld': ldSrc,
  }, ['program.elf'], { argv0: 'ld.lld' });
  assert.equal(rLd.exitCode, 0, `${id} lld failed: ${rLd.stderr}`);

  const elf = rLd.files['program.elf'];
  const v = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
  assert.equal(v.getUint32(0, false), 0x7f454c46);
  assert.equal(v.getUint16(16, true), 2);
  assert.equal(v.getUint16(18, true), 94); // EM_XTENSA
  const entry = v.getUint32(24, true);
  const segments = v.getUint16(44, true);
  assert.ok(entry >= spec.iramOrigin && entry < spec.iramOrigin + 0x100);
  results.push({ profileId: id, abi: spec.abi, elfBytes: elf.length, entry, segments });
  console.log(`PASS [xtensa-ext ${id} (${spec.abi})]: elf=${elf.length} bytes, entry=0x${entry.toString(16)}, segments=${segments}`);
}

const receipt = { schema: 'crispllvm-xtensa-ext-qualify/1', packName: manifest.name, packVersion: manifest.version, profiles: results };
if (opts.out) writeFileSync(opts.out, JSON.stringify(receipt, null, 2) + '\n');
