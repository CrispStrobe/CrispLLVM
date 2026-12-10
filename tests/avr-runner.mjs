// Run an Intel HEX on avr8js as Brickwright's Uno console loads it (bw-board's
// parseIntelHex -> flash words; reset at 0; USART0 bytes collected), until the
// runtime's bw_halt loop. The exit code is the byte bw_exit stored in GPIOR0.
// Test-only; bw-board (MIT) and its avr8js dependency are pinned in package.json.
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const boardRoot = process.env.BW_BOARD_DIR || dirname(require.resolve('bw-board/package.json'));
const avr = createRequire(join(boardRoot, 'package.json'))('avr8js');
const { parseIntelHex } = await import(pathToFileURL(join(boardRoot, 'src/intel-hex.js')).href);

export function runAvrHex(hex, { maxCycles = 50_000_000, poison = true } = {}) {
  const parsed = parseIntelHex(hex, 0x8000);
  const program = parsed instanceof Uint16Array ? parsed : parsed.words || new Uint16Array(parsed.bytes.buffer);
  const cpu = new avr.CPU(program, 0x900);
  if (poison) cpu.data.fill(0xa5, 0x100); // .bss must be zeroed by crt0, not by luck
  const usart = new avr.AVRUSART(cpu, avr.usart0Config, 16e6);
  let output = '';
  usart.onByteTransmit = (b) => { output += String.fromCharCode(b); };
  let lastPc = -1;
  let same = 0;
  while (cpu.cycles < maxCycles) {
    avr.avrInstruction(cpu);
    cpu.tick();
    if (cpu.pc === lastPc) { if (++same > 4) break; } else { same = 0; lastPc = cpu.pc; }
  }
  return { output, exitCode: cpu.data[0x3e], halted: same > 4, cycles: cpu.cycles, flashBytes: parsed.maxAddr ?? null };
}
