import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { inspectElf } from './elf.mjs';
import { bootEsp32, loadSimulator } from './esp32.mjs';

const elf = readFileSync(process.env.XTENSA_ELF || '.cache/xtensa-reference/program.elf');
const { symbols, iram, dram } = inspectElf(elf);
const factor = dram.readInt32LE();
const Simulator = await loadSimulator();

test('instruction budget stops a run before it can report success', () => {
  assert.throws(() => bootEsp32(Simulator, elf, symbols, factor, 8), /instruction limit/);
});

test('missing stack initialization fails even with the simulator reset defaults', () => {
  const image = Buffer.from(elf);
  // Load the stack top into a5 instead of a1. Bypass static checks to test the runner itself.
  image[iram.byteOffset - elf.byteOffset + symbols._start - 0x40080000] = 0x51;
  assert.throws(() => bootEsp32(Simulator, image, symbols, factor), /stack outside/);
});

test('omitting the startup clear leaves detectable dirty BSS', () => {
  const image = Buffer.from(elf);
  image.writeUInt32LE(symbols.__bss_end, iram.byteOffset - elf.byteOffset);
  assert.throws(() => bootEsp32(Simulator, image, symbols, factor), /startup .bss/);
});

test('losing the UART sink fails despite the correct return value', () => {
  const image = Buffer.from(elf);
  const fifo = iram.indexOf(Buffer.from([0, 0, 0xf4, 0x3f]));
  assert.ok(fifo > 0);
  image.writeUInt32LE(symbols.__stack_top - 512, iram.byteOffset - elf.byteOffset + fifo);
  assert.throws(() => bootEsp32(Simulator, image, symbols, factor),
    err => err.actual === '' && err.expected === factor * 6 + '\n');
});

test('a fresh simulator still runs after the failed controls', () => {
  assert.equal(bootEsp32(Simulator, elf, symbols, factor).result, factor * 6);
});
