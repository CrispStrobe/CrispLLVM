// Run a linked RV32 ELF on bw-board's RiscV32Machine, the machine behind
// Brickwright's RV32 console, exactly as the console loads it: ELF -> image
// (execElfToImage), loadImage, run until exit. Test-only; bw-board is pinned
// by commit in package.json (MIT).
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const boardRoot = (() => {
  if (process.env.BW_BOARD_DIR) return process.env.BW_BOARD_DIR;
  return dirname(require.resolve('bw-board/package.json'));
})();
const { RiscV32Machine } = await import(pathToFileURL(join(boardRoot, 'src/riscv32-machine.js')).href);
const { execElfToImage } = await import(pathToFileURL(join(boardRoot, 'scripts/riscv-elf.mjs')).href);

export const CONSOLE_MEMORY = 8 << 20; // the console adapter's DEFAULT_RISCV_MEM

export function runRv32Elf(elfBytes, { maxSteps = 50_000_000, memSize = CONSOLE_MEMORY, poison = true } = {}) {
  const image = execElfToImage(elfBytes);
  const machine = new RiscV32Machine({ memSize });
  // Poison RAM first: .bss must be zeroed by the image/start-up, not by luck.
  if (poison) machine.mem.fill(0xa5);
  machine.loadImage(image);
  const steps = machine.run(maxSteps);
  return { output: machine.output, exitCode: machine.exitCode, halted: machine.halted, steps,
    segments: image.segments.map((s) => ({ addr: s.addr, bytes: s.bytes.length })), entry: image.entry };
}
