#!/usr/bin/env node
// Real-emulator guest execution suite for all 8 v0.7.0 MCU targets:
//   - atmega2560-console, attiny85-console  -> avr8js (0xA5-poisoned SRAM)
//   - rp2040-console, nrf51822-console,
//     nrf52833-console, samd51-console,
//     stm32f413-console                     -> LabWired (bw-board catalog chips)
//   - esp32c3-console                       -> bw-board RiscV32Machine (0xA5-poisoned RAM)
//
// Usage:
//   BW_BOARD_DIR=... LABWIRED_WASM=... node tests/tier1-exec.mjs <pkg-dir> [--report <path>]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { loadPackage } from '../packages/core/package-loader.mjs';
import { buildProject } from '../packages/core/llvm-core.mjs';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const pkgDir = args[0] ? resolve(args[0]) : null;
const reportIdx = args.indexOf('--report');
const reportPath = reportIdx >= 0 ? resolve(args[reportIdx + 1]) : null;
const optIdx = args.indexOf('--opt');
const optFlag = optIdx >= 0 ? args[optIdx + 1] : '-Os';
if (!pkgDir) {
  console.error('usage: node tests/tier1-exec.mjs <pkg-dir> [--report <path>]');
  process.exit(2);
}

const boardRoot = process.env.BW_BOARD_DIR || dirname(require.resolve('bw-board/package.json'));
let avr;
try { avr = require('avr8js'); } catch { avr = createRequire(join(boardRoot, 'package.json'))('avr8js'); }
const { parseIntelHex } = await import(pathToFileURL(join(boardRoot, 'src/intel-hex.js')).href);
const { LABWIRED_CATALOG } = await import(pathToFileURL(join(boardRoot, 'src/labwired-catalog.js')).href);
const { generateSystemYaml } = await import(pathToFileURL(join(boardRoot, 'src/labwired-adapter.js')).href);
const { RiscV32Machine } = await import(pathToFileURL(join(boardRoot, 'src/riscv32-machine.js')).href);
const { execElfToImage } = await import(pathToFileURL(join(boardRoot, 'scripts/riscv-elf.mjs')).href);

// Load Wasm compiler + linker from the unpacked CrispLLVM package via production loader
const manifest = JSON.parse(readFileSync(join(pkgDir, 'manifest.json'), 'utf8'));
const tc = await loadPackage(manifest, {
  readBytes: async (p) => new Uint8Array(readFileSync(join(pkgDir, p))),
  importFactory: async (p) => import(pathToFileURL(join(pkgDir, p)).href),
});

async function compileTarget(target, source, opt = '-Os', extraFiles = null) {
  const files = { 'main.c': source, ...(extraFiles || {}) };
  const units = Object.keys(files).filter((f) => f.endsWith('.c'));
  const res = await buildProject(tc, {
    target,
    opt,
    units,
    exports: [],
    files,
  });
  if (!res.ok) {
    throw new Error(`${target} compile failed: ${JSON.stringify(res.diagnostics || res.error)}`);
  }
  return res;
}

function elfSymbols(elf) {
  const dv = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
  const shoff = dv.getUint32(32, true);
  const shentsize = dv.getUint16(46, true);
  const shnum = dv.getUint16(48, true);
  const sec = (i) => ({
    type: dv.getUint32(shoff + i * shentsize + 4, true),
    offset: dv.getUint32(shoff + i * shentsize + 16, true),
    size: dv.getUint32(shoff + i * shentsize + 20, true),
    link: dv.getUint32(shoff + i * shentsize + 24, true),
  });
  const out = {};
  for (let i = 0; i < shnum; i++) {
    const s = sec(i);
    if (s.type !== 2) continue;
    const str = sec(s.link);
    for (let o = s.offset; o < s.offset + s.size; o += 16) {
      let n = str.offset + dv.getUint32(o, true);
      let name = '';
      while (elf[n]) name += String.fromCharCode(elf[n++]);
      if (name) out[name] = dv.getUint32(o + 4, true) & ~1;
    }
  }
  return out;
}

function makeFixture(expected) {
  return `#include "bw_console.h"
static volatile int32_t g_data = 19;
static volatile int32_t g_bss;
__attribute__((noinline))
static int32_t compute(int32_t a, int32_t b) {
    int32_t prod = a * b;
    int32_t quot = prod / 3;
    int32_t rem = prod % 5;
    return quot + rem;
}
int main(void) {
    if (g_bss != 0) bw_exit(99);
    int32_t v = compute(6, 7); /* 42/3=14, 42%5=2 => 16 */
    int32_t out = v + g_data + ${expected - 35};
    bw_puts("OK\\n");
    bw_exit(out);
}
`;
}

function runAtmega2560(hex) {
  const parsed = parseIntelHex(hex, 0x40000);
  const program = parsed instanceof Uint16Array ? parsed : parsed.words || new Uint16Array(parsed.bytes.buffer);
  const cpu = new avr.CPU(program, 0x2200);
  cpu.data.fill(0xa5, 0x200);
  const usart = new avr.AVRUSART(cpu, avr.usart0Config, 16e6);
  let output = '';
  usart.onByteTransmit = (b) => { output += String.fromCharCode(b); };
  let lastPc = -1;
  let same = 0;
  while (cpu.cycles < 5_000_000) {
    avr.avrInstruction(cpu);
    cpu.tick();
    if (cpu.pc === lastPc) { if (++same > 4) break; } else { same = 0; lastPc = cpu.pc; }
  }
  return { output, exitCode: cpu.data[0x3e], halted: same > 4, cycles: cpu.cycles };
}

function runAttiny85(hex) {
  const parsed = parseIntelHex(hex, 0x2000);
  const program = parsed instanceof Uint16Array ? parsed : parsed.words || new Uint16Array(parsed.bytes.buffer);
  const cpu = new avr.CPU(program, 0x260);
  cpu.data.fill(0xa5, 0x60);
  let output = '';
  cpu.writeHooks[0x2f] = (val) => {
    output += String.fromCharCode(val & 0xff);
    cpu.data[0x2f] = val;
    return true;
  };
  let lastPc = -1;
  let same = 0;
  while (cpu.cycles < 5_000_000) {
    avr.avrInstruction(cpu);
    cpu.tick();
    if (cpu.pc === lastPc) { if (++same > 4) break; } else { same = 0; lastPc = cpu.pc; }
  }
  return { output, exitCode: cpu.data[0x31], halted: same > 4, cycles: cpu.cycles };
}

let lwMod = null;
async function getLabWired() {
  if (lwMod) return lwMod;
  const dir = process.env.LABWIRED_WASM;
  if (!dir) throw new Error('set LABWIRED_WASM to labwired-wasm directory');
  const mod = await import(pathToFileURL(join(dir, 'labwired_wasm.js')).href);
  mod.initSync({ module: readFileSync(join(dir, 'labwired_wasm_bg.wasm')) });
  lwMod = mod;
  return mod;
}

async function runLabWired(elf, chipKey, chipYamlTransform = null) {
  const lw = await getLabWired();
  const chip = LABWIRED_CATALOG[chipKey];
  if (!chip) throw new Error(`unknown LABWIRED_CATALOG chip: ${chipKey}`);
  const chipYaml = chipYamlTransform ? chipYamlTransform(chip.chipYaml) : chip.chipYaml;
  const sym = elfSymbols(elf);
  if (sym.bw_halt === undefined) throw new Error('ELF lacks bw_halt');
  const sim = lw.WasmSimulator.new_from_config(
    generateSystemYaml('crispllvm', 'chip.yaml', []),
    chipYaml,
    elf,
    {},
  );
  let output = '';
  let cycles = 0;
  let pc = 0;
  while (cycles < 500_000) {
    cycles += sim.step_batch(10_000) || 10_000;
    for (const b of sim.drain_uart_output()) output += String.fromCharCode(b);
    pc = sim.get_pc() & ~1;
    if (pc === sym.bw_halt || (sym.bw_fault !== undefined && pc === sym.bw_fault)) break;
  }
  for (const b of sim.drain_uart_output()) output += String.fromCharCode(b);
  const r0 = sim.get_register(0) >>> 0;
  const halted = pc === sym.bw_halt;
  const faulted = sym.bw_fault !== undefined && pc === sym.bw_fault;
  sim.free();
  return { output, exitCode: halted ? r0 & 0xff : null, fault: faulted ? r0 & 0xff : null, halted, cycles, pc: '0x' + pc.toString(16) };
}

function runEsp32c3(elf) {
  const sym = elfSymbols(elf);
  if (sym.bw_halt === undefined) throw new Error('ELF lacks bw_halt');
  const image = execElfToImage(elf);
  // ESP32-C3 links IRAM at 0x40380000 and DRAM at 0x3FC80000 (shared 400 KiB SRAM).
  // Map 0x3FC80000..0x40480000 (8 MiB power-of-two window) with 0xA5-poisoned RAM
  // and ESP32-C3 UART0 MMIO at 0x60000000.
  const base = 0x3fc80000;
  const m = new RiscV32Machine({ ramBase: base, memSize: 8 << 20, clint: false, plic: false, uart: false });
  m.mem.fill(0xa5);
  for (const seg of image.segments) {
    const off = (seg.addr >>> 0) - base;
    if (off < 0 || off + seg.bytes.length > m.mem.length) {
      throw new Error(`ESP32-C3 segment 0x${seg.addr.toString(16)} out of mapped SRAM`);
    }
    m.mem.set(seg.bytes, off);
  }
  m.cpu.pc = image.entry >>> 0;
  let output = '';
  m.cpu.io.push({
    base: 0x60000000,
    size: 0x100,
    load8: () => 0,
    load16: () => 0,
    load32: () => 0,
    store8: (off, val) => { if (off === 0) output += String.fromCharCode(val & 0xff); },
    store16: (off, val) => { if (off === 0) output += String.fromCharCode(val & 0xff); },
    store32: (off, val) => { if (off === 0) output += String.fromCharCode(val & 0xff); },
  });
  let cycles = 0;
  while (cycles < 500_000) {
    m.step();
    cycles++;
    if ((m.cpu.pc >>> 0) === sym.bw_halt) break;
  }
  const halted = (m.cpu.pc >>> 0) === sym.bw_halt;
  const exitCode = halted ? (m.cpu.x[10] & 0xff) : null;
  return { output, exitCode, halted, cycles, pc: '0x' + (m.cpu.pc >>> 0).toString(16) };
}

const stm32f413Yaml = (y) => y
  .replace(/flash:\s*\n\s*base:\s*0x08000000\s*\n\s*size:\s*"[^"]+"/, 'flash:\n  base: 0x08000000\n  size: "1536KB"')
  .replace(/ram:\s*\n\s*base:\s*0x20000000\s*\n\s*size:\s*"[^"]+"/, 'ram:\n  base: 0x20000000\n  size: "320KB"');

const samd51ConsoleOverride = args.includes('--use-local-samd51-console')
  ? { 'bw_console.c': readFileSync(new URL('../runtime/samd51-console/bw_console.c', import.meta.url), 'utf8') }
  : null;

const TARGET_SPECS = [
  { target: 'atmega2560-console', runner: (res) => runAtmega2560(res.hex), expectOutput: 'OK\n' },
  { target: 'attiny85-console', runner: (res) => runAttiny85(res.hex), expectOutput: 'OK\n' },
  { target: 'rp2040-console', runner: (res) => runLabWired(res.artifact, 'rp2040'), expectOutput: 'OK\n' },
  { target: 'nrf51822-console', runner: (res) => runLabWired(res.artifact, 'nrf51822'), expectOutput: 'OK\n' },
  { target: 'nrf52833-console', runner: (res) => runLabWired(res.artifact, 'nrf52833'), expectOutput: 'OK\n' },
  { target: 'samd51-console', runner: (res) => runLabWired(res.artifact, 'atsamd51'), expectOutput: 'OK\n', extraFiles: samd51ConsoleOverride },
  { target: 'stm32f413-console', runner: (res) => runLabWired(res.artifact, 'stm32f401', stm32f413Yaml), expectOutput: 'OK\n' },
  { target: 'esp32c3-console', runner: (res) => runEsp32c3(res.artifact), expectOutput: 'OK\n' },
];

const results = [];
let failed = 0;
for (const spec of TARGET_SPECS) {
  for (const expected of [42, 48]) {
    const label = `${spec.target} (exit ${expected})`;
    try {
      const compiled = await compileTarget(spec.target, makeFixture(expected), optFlag, spec.extraFiles || null);
      const run = await spec.runner(compiled);
      const okExit = run.halted && run.exitCode === expected;
      const okOut = spec.expectOutput === null ? true : run.output === spec.expectOutput;
      const ok = okExit && okOut;
      if (!ok) failed++;
      results.push({ target: spec.target, expected, ok, ...run });
      console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: halted=${run.halted} exit=${run.exitCode} out=${JSON.stringify(run.output)} cycles=${run.cycles}${run.fault != null ? ' fault=' + run.fault : ''}${run.pc ? ' pc=' + run.pc : ''}`);
    } catch (err) {
      failed++;
      results.push({ target: spec.target, expected, ok: false, error: err.message });
      console.log(`FAIL ${label}: ${err.message}`);
    }
  }
}

if (reportPath) {
  writeFileSync(reportPath, JSON.stringify({ pass: failed === 0, pkgDir, passed: results.filter((r) => r.ok).length, total: results.length, results }, null, 2));
}
console.log(`\nSummary: ${results.filter((r) => r.ok).length}/${results.length} passed`);
process.exit(failed ? 1 : 0);
