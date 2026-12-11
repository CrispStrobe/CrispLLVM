// Run a stm32f103-console ELF on LabWired (the engine Brickwright's STM32F103
// board uses: bw-board's catalog chip YAML, ELF loaded by the engine, USART1
// collected) until the runtime's halt loop. The exit code is r0 at bw_halt; a
// halt in bw_fault reports the exception number | 0x100.
// Test-only. The engine (labwired-wasm, MIT) is a locked input: LABWIRED_WASM
// names the directory holding labwired_wasm.js and labwired_wasm_bg.wasm.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const boardRoot = process.env.BW_BOARD_DIR || dirname(require.resolve('bw-board/package.json'));
const { LABWIRED_CATALOG } = await import(pathToFileURL(join(boardRoot, 'src/labwired-catalog.js')).href);
const { generateSystemYaml } = await import(pathToFileURL(join(boardRoot, 'src/labwired-adapter.js')).href);

let engine = null;
async function loadEngine() {
  if (engine) return engine;
  const dir = process.env.LABWIRED_WASM;
  if (!dir) throw new Error('set LABWIRED_WASM to the labwired-wasm directory');
  const mod = await import(pathToFileURL(join(dir, 'labwired_wasm.js')).href);
  mod.initSync({ module: readFileSync(join(dir, 'labwired_wasm_bg.wasm')) });
  engine = mod;
  return mod;
}

function elfSymbols(elf) {
  const dv = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
  const shoff = dv.getUint32(32, true);
  const shentsize = dv.getUint16(46, true);
  const shnum = dv.getUint16(48, true);
  const sec = (i) => ({ type: dv.getUint32(shoff + i * shentsize + 4, true), offset: dv.getUint32(shoff + i * shentsize + 16, true),
    size: dv.getUint32(shoff + i * shentsize + 20, true), link: dv.getUint32(shoff + i * shentsize + 24, true) });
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

export async function runStm32Elf(elf, { maxCycles = 50_000_000, batch = 20_000 } = {}) {
  const lw = await loadEngine();
  const chip = LABWIRED_CATALOG.stm32f103;
  const sym = elfSymbols(elf);
  if (sym.bw_halt === undefined || sym.bw_fault === undefined) throw new Error('ELF lacks bw_halt/bw_fault: not a stm32f103-console program');
  const sim = lw.WasmSimulator.new_from_config(generateSystemYaml('crispllvm', 'chip.yaml', []), chip.chipYaml, elf, {});
  let output = '';
  let cycles = 0;
  let pc = 0;
  while (cycles < maxCycles) {
    cycles += sim.step_batch(batch) || batch;
    for (const b of sim.drain_uart_output()) output += String.fromCharCode(b);
    pc = sim.get_pc() & ~1;
    if (pc === sym.bw_halt || pc === sym.bw_fault) break;
  }
  for (const b of sim.drain_uart_output()) output += String.fromCharCode(b);
  const r0 = sim.get_register(0) >>> 0;
  const halted = pc === sym.bw_halt;
  const faulted = pc === sym.bw_fault;
  sim.free();
  return { output, exitCode: halted ? r0 & 0xff : null, fault: faulted ? r0 & 0xff : null, halted, cycles };
}

// LLVM-14: drive LabWired's DWARF-based debugger on a -g build. Stops on every
// statement address of `line` in `file` up to `hits` times, recording the
// frame's variables, then steps into the callee body.
export async function debugStm32Elf(elf, { file, line, bodyLine, hits = 4, maxCycles = 50_000_000 } = {}) {
  const lw = await loadEngine();
  const sim = lw.WasmSimulator.new_from_config(generateSystemYaml('crispllvm', 'chip.yaml', []), LABWIRED_CATALOG.stm32f103.chipYaml, elf, {});
  try {
    const at = sim.source_line_to_pc(file, line);
    if (!at) return { bound: null, stops: [] };
    sim.set_breakpoints(Uint32Array.from(at.pcs));
    const stops = [];
    const variables = (index) => Object.fromEntries(sim.frame_variables(index)
      .map((v) => [v.name, v.available ? v.value : null]));
    let cycles = 0;
    while (stops.length < hits && cycles < maxCycles) {
      cycles += sim.step_batch(100_000);
      const pc = sim.get_pc() & ~1;
      if (!at.pcs.includes(pc)) continue;
      const where = sim.source_location(pc);
      stops.push({ line: where?.line, function: where?.function,
        vars: variables(0) });
    }
    sim.set_breakpoints(new Uint32Array());
    // The first line can be the declaration before the stack pointer moves.
    // Reading DW_OP_fbreg there still addresses the caller's stack slot.
    let step = sim.step_source_line(false, 10_000, new Uint32Array());
    if (step.location?.line !== bodyLine) step = sim.step_source_line(false, 10_000, new Uint32Array());
    const stack = sim.call_stack(8);
    const stepped = { reason: step.reason, function: step.location?.function ?? null, line: step.location?.line ?? null,
      vars: variables(0), stack, caller: stack.length > 1 ? variables(1) : null };
    return { bound: { file: at.file, line: at.line, pcs: at.pcs.length }, stops, stepped };
  } finally {
    sim.free();
  }
}
