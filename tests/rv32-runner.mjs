// Run a linked RV32 ELF on bw-board's RiscV32Machine, the machine behind
// Brickwright's RV32 console, exactly as the console loads it: ELF -> image
// (execElfToImage), loadImage, run until exit. Test-only; bw-board is pinned
// by commit in package.json (MIT).
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { rv32DebugInfo } from './rv32-dwarf.mjs';

const require = createRequire(import.meta.url);
const boardRoot = (() => {
  if (process.env.BW_BOARD_DIR) return process.env.BW_BOARD_DIR;
  return dirname(require.resolve('bw-board/package.json'));
})();
const { RiscV32Machine } = await import(pathToFileURL(join(boardRoot, 'src/riscv32-machine.js')).href);
const { execElfToImage } = await import(pathToFileURL(join(boardRoot, 'scripts/riscv-elf.mjs')).href);

export const CONSOLE_MEMORY = 8 << 20; // the console adapter's DEFAULT_RISCV_MEM

function load(elfBytes, memSize, poison) {
  const image = execElfToImage(elfBytes);
  const machine = new RiscV32Machine({ memSize });
  // Poison RAM first: .bss must be zeroed by the image/start-up, not by luck.
  if (poison) machine.mem.fill(0xa5);
  machine.loadImage(image);
  return { image, machine };
}

export function runRv32Elf(elfBytes, { maxSteps = 50_000_000, memSize = CONSOLE_MEMORY, poison = true } = {}) {
  const { image, machine } = load(elfBytes, memSize, poison);
  const steps = machine.run(maxSteps);
  return { output: machine.output, exitCode: machine.exitCode, halted: machine.halted, steps,
    segments: image.segments.map((s) => ({ addr: s.addr, bytes: s.bytes.length })), entry: image.entry };
}

// Bind source statements from the linked line table. Step actual instructions
// to the next statement on a different line after the selected hit, then run
// to exit so an unexpected additional hit is also detected.
export function debugRv32Elf(elf, { file, line, stepAfter = 4, maxSteps = 100_000 }) {
  const rows = rv32DebugInfo(elf);
  const pcs = [...rows.values()].filter((r) => r.file === file && r.line === line).map((r) => r.pc);
  if (!pcs.length) return { bound: null, stops: [] };
  const { machine } = load(elf, CONSOLE_MEMORY, true);
  const ram = new DataView(machine.mem.buffer, machine.mem.byteOffset, machine.mem.byteLength);
  const frame = (row) => ({
    function: row.function, pc: row.pc, line: row.line, file: row.file,
    vars: Object.fromEntries(row.slots.map(({ name, reg, offset }) =>
      [name, ram.getInt32((machine.cpu.x[reg] + offset) >>> 0, true)])),
  });
  const stops = [];
  let stepped = null, steps = 0;
  while (!machine.halted && steps < maxSteps) {
    const row = rows.get(machine.cpu.pc);
    if (row && row.file === file && row.line === line) {
      stops.push(frame(row));
      if (stops.length > stepAfter) break;
    } else if (row && !stepped && stops.length === stepAfter) {
      stepped = frame(row);
    }
    machine.step();
    steps++;
  }
  return { bound: { file, line, pcs }, stops, stepped, steps, halted: machine.halted, output: machine.output, exitCode: machine.exitCode };
}
