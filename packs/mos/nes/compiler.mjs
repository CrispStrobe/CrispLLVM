// NES-01b: Ricoh 2A03 / NROM freestanding C compiler driver.
// Reuses the pinned LLVM-MOS Clang/LLD executables and project validation,
// selecting explicit NES-NROM startup, archives and linker scripts. Never
// reuses Eater W65C02 objects, Eater UART or STP.
import { sha256Hex } from '../../../packages/core/llvm-core.mjs';
import { parseInes, validateRicoh2A03Code } from './image.mjs';
import { extractNesDebugMap, parseMosElf } from './debug.mjs';

export const target = 'mos-nes-nrom-2a03';
export const proposedProfile = 'nes-nrom';
export const modes = [
  { opt: '-O0', lto: false }, { opt: '-Os', lto: false }, { opt: '-Os', lto: true },
];
export const projectLimits = Object.freeze({
  maxPath: 192, maxUnits: 16, maxFiles: 64, maxFileBytes: 65536, maxInputBytes: 524288,
});

// Validate before postMessage clone and again inside the isolated compiler.
export function projectUnits(sources) {
  const limits = projectLimits;
  if (!sources || typeof sources !== 'object' || Array.isArray(sources) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(sources))) {
    throw new Error('expected a source map');
  }
  const names = Object.keys(sources);
  if (names.length > limits.maxFiles) throw new Error('too many source files');
  let size = 0;
  const encoder = new TextEncoder();
  for (const name of names) {
    if (name.length > limits.maxPath || !/^(?:[A-Za-z0-9_][A-Za-z0-9_-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*(?:\.[chsS]|\.inc)$/.test(name)) {
      throw new Error('invalid source path ' + name.slice(0, limits.maxPath));
    }
    const source = sources[name];
    if (typeof source !== 'string' || source.includes('\0')) throw new Error('expected text source ' + name);
    if (source.length > limits.maxFileBytes) throw new Error('oversized source ' + name);
    const bytes = encoder.encode(source).length;
    if (bytes > limits.maxFileBytes) throw new Error('oversized source ' + name);
    size += bytes;
    if (size > limits.maxInputBytes) throw new Error('oversized source project');
  }
  const units = names.filter((p) => /\.[csS]$/.test(p)).sort();
  if (!units.length || units.length > limits.maxUnits) throw new Error('expected 1 to 16 C or assembly source files');
  for (const entry of ['main.c', 'main.S', 'main.s']) {
    if (units.includes(entry)) {
      units.unshift(...units.splice(units.indexOf(entry), 1));
      break;
    }
  }
  return units;
}

export const flags = [
  '--no-default-config',
  '--target=mos',
  '-mcpu=mos6502',
  '-D__NES__',
  '-D__NES_NROM__',
  '-ffreestanding',
  '-ffunction-sections',
  '-fdata-sections',
  '-I.',
];

export const archiveName = (lto) => (lto ? 'libnes-nrom-lto.a' : 'libnes-nrom.a');

const basename = (p) => p.split('/').at(-1);
export const startupObjects = (sdk) => sdk.startup.map((entry) => entry.stage + '.o');

export const runtimeMembers = (sdk) => [
  ...sdk.linker.map(basename),
  ...startupObjects(sdk),
  archiveName(false),
  archiveName(true),
];

export function normalizeNesOptions({
  opt = '-Os',
  lto = false,
  prgRomKiB = 32,
  chrRomKiB = 8,
  mirroring = 'vertical',
  debug = false,
} = {}) {
  if (!modes.some((m) => opt === m.opt && lto === m.lto)) {
    throw new Error('unsupported MOS optimization mode');
  }
  if (prgRomKiB !== 16 && prgRomKiB !== 32) {
    throw new Error(`unsupported NROM PRG-ROM size ${prgRomKiB} KiB: expected 16 or 32`);
  }
  if (chrRomKiB !== 8) {
    throw new Error(`unsupported NROM CHR-ROM size ${chrRomKiB} KiB: expected 8`);
  }
  if (mirroring !== 'vertical' && mirroring !== 'horizontal') {
    throw new Error(`unsupported NROM mirroring ${mirroring}: expected vertical or horizontal`);
  }
  if (typeof debug !== 'boolean') {
    throw new Error('expected boolean debug option');
  }
  return { opt, lto, prgRomKiB, chrRomKiB, mirroring, debug };
}

// Mirror LLVM-MOS MOSToolChain::ConstructJob / addMOSCodeGenArgs for Ricoh 2A03
// (mos6502) and NROM mapper 0 so the browser Worker can invoke ld.lld directly.
export function linkerArgs(sdk, options, objects, output = 'game.nes') {
  const { opt, lto, prgRomKiB, chrRomKiB, mirroring } = normalizeNesOptions(options);
  const codegen = [
    '-force-precise-rotation-cost',
    '-jump-inst-cost=6',
    '-force-loop-cold-block',
    '-phi-node-folding-threshold=0',
    '-speculate-blocks=0',
    '-align-large-globals=false',
    '-disable-spill-hoist',
    '-lsr-complexity-limit=10000000',
    // NES reserves $00-$1F for imaginary registers; $20-$FF (224 bytes) are allocatable.
    ...(lto ? ['-zp-avail=224'] : []),
  ];
  return [
    '--gc-sections',
    '--sort-section=alignment',
    `--defsym=__prg_rom_size=${prgRomKiB}`,
    `--defsym=__chr_rom_size=${chrRomKiB}`,
    `--defsym=__mirroring=${mirroring === 'vertical' ? 1 : 0}`,
    ...startupObjects(sdk),
    ...objects,
    archiveName(lto),
    '-plugin-opt=mcpu=mos6502',
    opt === '-O0' ? '-plugin-opt=O0' : '-plugin-opt=O2',
    '-plugin-opt=-function-sections=1',
    '-plugin-opt=-data-sections=1',
    ...codegen.flatMap((v) => ['-mllvm', v]),
    '-L.',
    '-Tlink.ld',
    '-o',
    output,
  ];
}

// Validate memory map, stack guard, vector binding, and Ricoh 2A03 NMOS opcode
// legality across every executable section of the linked ELF.
export function validateNesElfAndRom(rom, elf, options) {
  const { prgRomKiB, chrRomKiB, mirroring } = normalizeNesOptions(options);
  const ines = parseInes(rom, {
    expectedPrgRomKiB: prgRomKiB,
    expectedChrRomKiB: chrRomKiB,
    expectedMirroring: mirroring,
  });
  const parsedElf = parseMosElf(elf);
  const symMap = new Map(parsedElf.symbols.map((s) => [s.name, s.value]));
  const requireSym = (name) => {
    if (!symMap.has(name)) throw new Error('missing required NES ELF symbol ' + name);
    return symMap.get(name);
  };

  if (requireSym('__rc0') !== 0x00 || requireSym('__rc31') !== 0x1f) {
    throw new Error('invalid NES zero-page imaginary register map');
  }
  if (requireSym('__stack') !== 0x0800) {
    throw new Error('invalid NES software stack top');
  }
  const heapStart = symMap.get('__heap_start');
  if (heapStart !== undefined && heapStart > 0x0700) {
    throw new Error(`NES static RAM exceeds 256-byte soft stack guard (__heap_start=$${heapStart.toString(16)})`);
  }
  const startAddr = requireSym('_start') & 0xffff;
  if (ines.vectors.reset !== startAddr) {
    throw new Error(`NES RESET vector $${ines.vectors.reset.toString(16)} does not match _start $${startAddr.toString(16)}`);
  }

  // LLVM-MOS text-sections.ld places 16-bit function pointer tables
  // (__init_array and __fini_array) inside .text between user code and .nmi.
  // Exclude only those exact symbol-bounded tables from instruction decoding
  // while verifying every pointer in them targets PRG-ROM.
  const skipRanges = [];
  for (const [startName, endName] of [
    ['__init_array_start', '__init_array_end'],
    ['__fini_array_start', '__fini_array_end'],
  ]) {
    const s = symMap.get(startName);
    const e = symMap.get(endName);
    if (s !== undefined && e !== undefined && e > s) {
      const startAddr16 = s & 0xffff;
      const endAddr16 = e & 0xffff;
      if (((endAddr16 - startAddr16) & 1) !== 0) {
        throw new Error(`misaligned ${startName}..${endName} pointer table`);
      }
      skipRanges.push([startAddr16, endAddr16]);
    }
  }

  let validatedInstructions = 0;
  for (const sec of parsedElf.sections) {
    if (!sec.exec || !sec.alloc || !sec.data || sec.size === 0) continue;
    const secBase = sec.addr & 0xffff;
    for (const [s, e] of skipRanges) {
      if (s >= secBase && e <= secBase + sec.size) {
        for (let a = s; a < e; a += 2) {
          const off = a - secBase;
          const ptr = sec.data[off] | (sec.data[off + 1] << 8);
          if (ptr < ines.prgBase || ptr >= 0xfffa) {
            throw new Error(`invalid init/fini function pointer $${ptr.toString(16)} at $${a.toString(16)}`);
          }
        }
      }
    }
    const res = validateRicoh2A03Code(sec.data, secBase, sec.name, skipRanges);
    validatedInstructions += res.instructions;
  }
  if (validatedInstructions === 0) {
    throw new Error('NES ELF contains no executable Ricoh 2A03 instructions');
  }

  return { ines, validatedInstructions };
}

export async function compileNesNrom(tc, sdk, sources, rawOptions = {}) {
  const options = normalizeNesOptions(rawOptions);
  const units = projectUnits(sources);
  const objects = units.map((_, i) => 'unit-' + i + '.o');
  const link = linkerArgs(sdk, options, objects, 'game.nes');

  const files = {};
  for (const name of runtimeMembers(sdk)) {
    const bytes = tc.runtimeFiles[target + '/' + name];
    if (!bytes?.length) throw new Error('missing NES runtime member ' + name);
    files[name] = bytes;
  }

  const stats = [];
  const run = async (tool, args, inputs, outputs) => {
    const r = await tc.run(tool, args, inputs, outputs, { argv0: tool === 'lld' ? 'ld.lld' : 'clang' });
    if (r.exitCode !== 0 || r.aborted) {
      throw new Error(tool + ' failed: ' + r.stderr);
    }
    for (const out of outputs) {
      if (!r.files[out]?.length) {
        throw new Error(tool + ' did not emit ' + out + ': ' + r.stderr);
      }
    }
    stats.push({ tool, runMs: r.runMs, memoryBytes: r.memoryBytes });
    return r.files;
  };

  for (const [i, src] of units.entries()) {
    const object = objects[i];
    const isAsm = /\.[sS]$/.test(src);
    const debugFlags = options.debug ? ['-g', '-fdebug-compilation-dir=/src'] : [];
    let out;
    if (src.endsWith('.S')) {
      // Clang in Emscripten cannot posix_spawn a second child job for .S
      // (preprocess + assemble). Run -E in-process to a .s file, then assemble.
      const preproc = `unit-${i}.s`;
      const pp = await run('clang', [...flags, '-E', '-x', 'assembler-with-cpp', src, '-o', preproc], sources, [preproc]);
      out = await run('clang', [...flags, '-Wa,-I.', ...debugFlags, '-c', preproc, '-o', object], { ...sources, [preproc]: pp[preproc] }, [object]);
    } else {
      const compileArgs = isAsm
        ? [...flags, '-Wa,-I.', ...debugFlags, '-c', src, '-o', object]
        : [...flags, options.opt, options.lto ? '-flto' : '-fno-lto', ...debugFlags, '-c', src, '-o', object];
      out = await run('clang', compileArgs, sources, [object]);
    }
    const bytes = out[object];
    const magic = !isAsm && options.lto ? [0x42, 0x43, 0xc0, 0xde] : [0x7f, 0x45, 0x4c, 0x46];
    if (!magic.every((v, idx) => v === bytes[idx])) {
      throw new Error('wrong object format for ' + src);
    }
    files[object] = bytes;
  }

  const linked = await run('lld', link, files, ['game.nes', 'game.nes.elf']);
  const rom = linked['game.nes'];
  const elf = linked['game.nes.elf'];

  const { ines, validatedInstructions } = validateNesElfAndRom(rom, elf, options);
  const [romSha256, elfSha256] = await Promise.all([sha256Hex(rom), sha256Hex(elf)]);
  const debugMap = extractNesDebugMap(elf, ines, { romSha256, elfSha256 });

  return {
    rom,
    elf,
    ines,
    debugMap,
    validatedInstructions,
    stats,
  };
}
