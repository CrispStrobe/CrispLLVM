// Test-only classic ESP32 runner. No flash image, mask ROM or SDK startup.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateSystemYaml } from 'bw-board/labwired-adapter.js';
import { LABWIRED_CATALOG } from 'bw-board/labwired-catalog.js';
import { loadLock, verifyFile } from '../../scripts/inputs.mjs';

const vectors = [-32768, -257, -8, -1, 0, 1, 256, 32767, 6];
const chip = LABWIRED_CATALOG.esp32;
const system = generateSystemYaml('crispllvm', 'chip.yaml', []);
const guard = Buffer.alloc(64, 0x5a);

export async function loadSimulator(dir = process.env.LABWIRED_WASM || '.cache/harness/labwired-wasm') {
  assert.equal(chip.arch, 'xtensa-lx6');
  const { files } = loadLock().harness['labwired-wasm'];
  for (const [name, entry] of Object.entries(files)) {
    const check = await verifyFile(entry, join(dir, name));
    assert.ok(check.ok, name + ': ' + check.why + ' (run node scripts/inputs.mjs harness)');
  }
  const lw = await import(pathToFileURL(join(dir, 'labwired_wasm.js')).href);
  lw.initSync({ module: readFileSync(join(dir, 'labwired_wasm_bg.wasm')) });
  return lw.WasmSimulator;
}

export function bootEsp32(Simulator, elf, sym, factor, limit = 4096) {
  const sim = Simulator.new_from_config(system, chip.chipYaml, elf, {});
  const sp = () => sim.get_register(1) >>> 0;
  const read = (addr, size) => Buffer.from(sim.read_memory(addr, size));
  const word = addr => read(addr, 4).readInt32LE();
  const stackBase = sym.__stack_top - 4096;
  const bssSize = sym.__bss_end - sym.__bss_start;
  try {
    assert.equal(sim.get_pc(), sym._start);
    assert.equal(word(sym.scale), factor, 'initialized data');
    // Make a missing stack setup or .bss clear observable despite reset defaults.
    sim.set_register(1, stackBase);
    assert.equal(sp(), stackBase);
    sim.write_memory(stackBase, guard);
    const dirty = Buffer.alloc(bssSize, 0xa5);
    sim.write_memory(sym.__bss_start, dirty);
    assert.deepEqual(read(sym.__bss_start, bssSize), dirty);

    let steps = 0, mainCalls = 0, low = sym.__stack_top;
    const args = [];
    while (sim.get_pc() !== sym.bw_halt) {
      assert.ok(steps < limit, 'ESP32 instruction limit');
      const pc = sim.get_pc();
      assert.ok(pc >= 0x40080000 && pc < 0x400a0000, 'PC outside IRAM');
      if (pc === sym.main) {
        assert.equal(sp(), sym.__stack_top, 'startup stack');
        assert.deepEqual(read(sym.__bss_start, bssSize), Buffer.alloc(bssSize), 'startup .bss');
        mainCalls++;
      }
      if (pc === sym.calc) {
        // Before ENTRY rotates the window, the first argument is still in a10.
        args.push(sim.get_register(10) | 0);
      }
      assert.equal(sim.step_batch(1), 1, 'ESP32 stalled');
      steps++;
      low = Math.min(low, sp());
      assert.ok(sp() >= stackBase + guard.length && sp() <= sym.__stack_top && sp() % 16 === 0,
        'ESP32 stack outside the reserved range or misaligned');
    }
    assert.equal(mainCalls, 1);
    assert.deepEqual(args, vectors, 'windowed call arguments');
    assert.equal(sp(), sym.__stack_top, 'stack not restored');
    assert.ok(low < sp(), 'no windowed stack frame');
    assert.deepEqual(read(stackBase, guard.length), guard, 'stack guard');
    const result = sim.get_register(10) | 0;
    assert.equal(result, 6 * factor, 'windowed return value');
    assert.equal(word(sym.result), result);
    const products = vectors.slice(0, -1).map((_, i) => word(sym.products + i * 4));
    assert.deepEqual(products, vectors.slice(0, -1).map(n => n * factor));
    // The ESP32 UART model drains the FIFO over time, even in the halt loop.
    sim.step_batch(100_000);
    assert.equal(sim.get_pc(), sym.bw_halt, 'unstable halt');
    const uart = Buffer.from(sim.drain_uart_output()).toString('latin1');
    assert.equal(uart, result + '\n');
    return { result, uart, steps, stackBytes: sp() - low, calls: args.length, products };
  } finally {
    sim.free();
  }
}
