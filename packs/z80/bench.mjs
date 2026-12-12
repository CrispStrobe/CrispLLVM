// Same memory and port decode as Brickwright's z80-pd-bench circuit.
import { Z80Machine } from 'bw-board/z80-machine.js';

const bench = {
  clockHz: 7_372_800,
  regions: [
    { kind: 'rom', start: 0, end: 0x7fff },
    { kind: 'ram', start: 0x8000, end: 0xffff },
  ],
  ports: [
    { kind: 'latch', name: 'latch1', at: 0 },
    { kind: 'buffer', name: 'in1', at: 0 },
  ],
};

// The oracle runs its own startup from PC=0. No host setup of C globals,
// return address, stack or entry point. Keep the same checks for future ROMs.
export function bootBench(rom, { cycleLimit = 250_000, switches = 6, watch = {} } = {}) {
  if (!(rom instanceof Uint8Array) || rom.length < 3 || rom.length > 0x8000) {
    throw new Error('invalid Z80 bench ROM size');
  }
  if (!Number.isSafeInteger(cycleLimit) || cycleLimit < 1) throw new Error('invalid cycle limit');
  if (!Number.isInteger(switches) || switches < 0 || switches > 255) throw new Error('invalid switches');
  const reset = rom[1] | rom[2] << 8;
  if (rom[0] !== 0xc3 || reset < 3 || reset >= rom.length) throw new Error('invalid reset jump');
  let reads = 0;
  const machine = new Z80Machine(bench, { onBufferRead() { reads++; return switches; } });
  machine.mem.fill(0xa5);
  machine.load(rom);
  const { cpu } = machine;
  const entries = Object.fromEntries(Object.keys(watch).map(name => [name, 0]));
  const byAddress = new Map(Object.entries(watch).map(([name, address]) => [address, name]));
  let stackLow = 0xfffe;
  let started = false;
  let pc;
  while (!cpu.halted) {
    pc = cpu.pc;
    if (pc >= rom.length) throw new Error('execution left loaded ROM');
    if (byAddress.has(pc)) entries[byAddress.get(pc)]++;
    machine.step();
    if (machine.cycles > cycleLimit) throw new Error('cycle limit exceeded');
    if (cpu.sp) started = true;
    if (started) {
      if (cpu.sp < 0xfc00 || cpu.sp > 0xfffe) throw new Error('stack outside reserved RAM');
      stackLow = Math.min(stackLow, cpu.sp);
    }
  }
  if (cpu.sp !== 0xfffe) throw new Error('stack not restored');
  if (machine.mem.subarray(0xfb00, 0xfc00).some(b => b !== 0xa5)) throw new Error('stack guard changed');
  return {
    reset, halt: pc, cycles: machine.cycles, entries, reads, latch: machine.chips.latch1.value,
    result: cpu.de, stackLow, stackFinal: cpu.sp, ram: machine.mem.subarray(0x8000),
  };
}
