// CP/M 2.2 on bw-board with a disk and serial BIOS. No BDOS traps.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createCpmSystem, CCP, BIOS } from 'bw-board/cpm-system.js';
import { Z80Machine, CPM64K } from 'bw-board/z80-machine.js';

const { cpm } = JSON.parse(readFileSync(new URL('./inputs.json', import.meta.url)));
const image = entry => {
  const bytes = readFileSync(new URL(import.meta.resolve(cpm.source + entry.file)));
  if (bytes.length !== entry.bytes || createHash('sha256').update(bytes).digest('hex') !== entry.sha256) {
    throw new Error('CP/M input differs from lock: ' + entry.file);
  }
  return bytes;
};
const BDOS = CCP + 0x806;
const TPA = 0x100;
const GUARD = CCP - 0x500;

export function bootCpm(com, args, { bss, calc } = {}) {
  if (!(com instanceof Uint8Array) || !com.length || com.length > GUARD - TPA) {
    throw new Error('invalid COM size');
  }
  let serial = '';
  const sys = createCpmSystem({
    ccpBdos: image(cpm.ccpBdos), bios: image(cpm.bios), files: { 'PROBE.COM': com }, Z80Machine, CPM64K,
    onSerial(byte) {
      if (serial.length >= 256) throw new Error('excess CP/M output');
      serial += String.fromCharCode(byte);
    },
  });
  const { cpu, machine } = sys;
  const { mem } = machine;
  const checkVectors = () => {
    if (mem[0] !== 0xc3 || (mem[1] | mem[2] << 8) !== BIOS + 3 ||
        mem[5] !== 0xc3 || (mem[6] | mem[7] << 8) !== BDOS) {
      throw new Error('bad CP/M page-zero vectors');
    }
  };
  for (let i = 0; i < 100_000 && !serial.endsWith('A>'); ++i) sys.step();
  if (!serial.endsWith('A>')) throw new Error('CP/M cold boot failed');
  checkVectors();
  mem.fill(0xa5, TPA, CCP);
  const runs = [];
  for (const arg of args) {
    serial = '';
    sys.sendText('PROBE ' + arg + '\r');
    let entered = false;
    let exited = false;
    let warmBoot = false;
    let entryCycles, start, result, cycles, bssBefore, bssAfter;
    let stackLow = CCP;
    let calls = 0;
    let output = '';
    for (let steps = 0; steps < 150_000; ++steps) {
      const pc = cpu.pc;
      if (pc === TPA) {
        if (entered) throw new Error('COM restarted before prompt');
        entered = true;
        entryCycles = machine.cycles;
        start = serial.length;
        bssBefore = mem[bss];
        if (!com.every((value, i) => value === mem[TPA + i])) throw new Error('CCP loaded different bytes');
      }
      if (entered && !exited) {
        if (pc === 0) {
          if (cpu.sp !== CCP) throw new Error('COM stack not restored');
          if (mem.subarray(GUARD, GUARD + 256).some(b => b !== 0xa5)) throw new Error('COM guard changed');
          checkVectors();
          if (serial.slice(start) !== output) throw new Error('BDOS/serial mismatch');
          result = cpu.de;
          cycles = machine.cycles - entryCycles;
          bssAfter = mem[bss];
          exited = true;
        } else if (pc === 5) {
          if (cpu.c !== 2) throw new Error('unexpected BDOS function');
          output += String.fromCharCode(cpu.e);
        } else if (pc >= TPA && pc < CCP) {
          if (pc >= TPA + com.length) throw new Error('execution left COM');
          if (pc !== TPA) {
            if (cpu.sp < CCP - 1024 || cpu.sp > CCP) throw new Error('COM stack outside reservation');
            stackLow = Math.min(stackLow, cpu.sp);
          }
          if (pc === calc) calls++;
        }
      }
      if (exited && pc === BIOS + 3) warmBoot = true;
      if (warmBoot && serial.slice(start + output.length).endsWith('A>')) break;
      sys.step();
      if (cpu.halted) throw new Error('COM halted instead of warm booting');
    }
    if (!warmBoot || !serial.slice(start + output.length).endsWith('A>')) throw new Error('CP/M command exceeded step budget');
    checkVectors();
    runs.push({ arg, output, result, calls, cycles, stackLow, bssBefore, bssAfter, warmBoot });
  }
  return runs;
}
