// LLVM-09 reference runner. Always boot a fresh instance through the ROM
// vector. Starting with non-zero RAM makes broken .bss initialization visible.
import { M6502Machine, EATER6502 } from 'bw-board/m6502-machine.js';

export function bootEater(rom, cycleLimit = 1_000_000) {
  if (!(rom instanceof Uint8Array) || rom.length !== 0x8000) throw new Error('expected a 32 KiB Eater ROM');
  if (!Number.isSafeInteger(cycleLimit) || cycleLimit < 1) throw new Error('invalid cycle limit');
  const word = (p) => rom[p] | rom[p + 1] << 8;
  const vectors = { nmi: word(0x7ffa), reset: word(0x7ffc), irq: word(0x7ffe) };
  for (const [name, addr] of Object.entries(vectors)) {
    if (addr < 0x8000 || addr >= 0xfffa) throw new Error(`invalid ${name} vector`);
  }

  let serial = '';
  const m = new M6502Machine(EATER6502, { onSerial: (byte) => {
    if (serial.length >= 256) throw new Error('unexpected serial volume');
    serial += String.fromCharCode(byte);
  } });
  m.mem.fill(0xa5, 0, 0x4000);
  m.loadRom(rom);
  m.reset();
  if (m.cpu.pc !== vectors.reset) throw new Error('reset did not read ROM vector');
  let low = 255;
  let irqEntries = 0;
  while (!m.cpu.stopped) {
    if (m.cycles >= cycleLimit) throw new Error('cycle limit reached');
    if (m.cpu.pc >= 0xfffa || m.cpu.pc < 0x8000) throw new Error('execution left code ROM');
    if (m.cpu.pc === vectors.irq) irqEntries++;
    m.step();
    low = Math.min(low, m.cpu.s);
    if (low < 16) throw new Error('hardware stack guard reached');
  }
  if (m.mem.subarray(0x3b00, 0x3c00).some(b => b !== 0xa5)) throw new Error('software stack guard changed');
  return {
    vectors, serial, result: (m.cpu.x << 8) | m.cpu.a, cycles: m.cycles, irqEntries,
    acia: { ctrl: m.chips.acia1.ctrl, cmd: m.chips.acia1.cmd },
    hardwareStackLow: low, hardwareStackFinal: m.cpu.s,
    softwareStackFinal: m.mem[0xe0] | m.mem[0xe1] << 8,
  };
}
