// AMIGA-06: Base-68000 freestanding C compiler driver.
// Targets M68000 only (big-endian, 16-bit aligned ABI, non-PIC, no FPU).
// Compiles units with Clang (--target=m68k-unknown-elf -mcpu=M68000) and links
// them with the freestanding EM_68K ELF32 static linker (LLVM 23.1.7 has no
// lld/ELF/Arch/M68k.cpp).
import { EM_68K, emitM68kElf, linkM68kObjects } from './linker.mjs';
import { validateM68kBaseImage } from './isa.mjs';

export const target = 'm68k-bare-68000';
export const proposedProfile = 'amiga-ocs-bare';
export const modes = [{ opt: '-O0' }, { opt: '-Os' }, { opt: '-O2' }];
export const flags = [
  '--target=m68k-unknown-elf',
  '-mcpu=M68000',
  '-fno-pic',
  '-fno-pie',
  '-fno-common',
  '-ffreestanding',
  '-ffunction-sections',
  '-fdata-sections',
  '-I.',
];

export const projectLimits = Object.freeze({
  maxPath: 192,
  maxUnits: 16,
  maxFiles: 64,
  maxFileBytes: 65536,
  maxInputBytes: 524288,
});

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
    if (/\.(?:cpp|cc|cxx|hpp|hh|hxx)$/i.test(name)) {
      throw new Error('AMIGA-06 M68k freestanding pilot does not support C++: ' + name.slice(0, limits.maxPath));
    }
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

export function normalizeM68kOptions({
  opt = '-Os',
  loadAddress = 0x00001000,
  maxBytes = 512 * 1024,
  entrySymbol = '_start',
  debug = false,
  format = 'elf32-be',
  osAbi = 'bare',
} = {}) {
  if (format !== 'elf32-be') {
    throw new Error(`unsupported M68k output format ${format} (HUNK requires ACK AMIGA-03 shared fixtures and explicit OS ABI)`);
  }
  if (osAbi !== 'bare') {
    throw new Error(`unsupported M68k OS ABI ${osAbi} (AMIGA-06 pilot is bare freestanding 68000 only)`);
  }
  if (!modes.some((m) => m.opt === opt)) {
    throw new Error('unsupported M68k optimization mode ' + opt);
  }
  if (!Number.isSafeInteger(loadAddress) || loadAddress < 0 || (loadAddress & 1) !== 0) {
    throw new Error('M68k loadAddress must be a non-negative even address');
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 64 || maxBytes > 16 * 1024 * 1024) {
    throw new Error('invalid M68k maxBytes budget');
  }
  if (typeof entrySymbol !== 'string' || !entrySymbol) {
    throw new Error('expected non-empty entrySymbol');
  }
  if (typeof debug !== 'boolean') {
    throw new Error('expected boolean debug option');
  }
  return { opt, loadAddress, maxBytes, entrySymbol, debug };
}

export async function compileM68k(tc, sources, rawOptions = {}) {
  const options = normalizeM68kOptions(rawOptions);
  const units = projectUnits(sources);
  const crt0 = tc.runtimeFiles?.[target + '/crt0.o'];
  if (!(crt0 instanceof Uint8Array) || !crt0.length) {
    throw new Error('missing M68k runtime member crt0.o');
  }

  const objects = [{ name: 'crt0.o', bytes: crt0 }];
  const stats = [];

  for (const [i, src] of units.entries()) {
    const outName = `unit-${i}.o`;
    const isAsm = /\.[sS]$/.test(src);
    const debugFlags = options.debug ? ['-g', '-fdebug-compilation-dir=/src'] : [];
    let r;
    if (src.endsWith('.S')) {
      const preproc = `unit-${i}.s`;
      const pp = await tc.run(
        'clang',
        [...flags, '-E', '-x', 'assembler-with-cpp', src, '-o', preproc],
        sources,
        [preproc],
        { argv0: 'clang' },
      );
      if (pp.exitCode !== 0 || pp.aborted || !pp.files[preproc]?.length) {
        throw new Error(`clang preprocess failed for ${src}: ${pp.stderr}`);
      }
      stats.push({ tool: 'clang', unit: src, phase: 'preprocess', runMs: pp.runMs, memoryBytes: pp.memoryBytes });
      r = await tc.run(
        'clang',
        [...flags, '-Wa,-I.', ...debugFlags, '-c', preproc, '-o', outName],
        { ...sources, [preproc]: pp.files[preproc] },
        [outName],
        { argv0: 'clang' },
      );
    } else {
      const compileArgs = isAsm
        ? [...flags, '-Wa,-I.', ...debugFlags, '-c', src, '-o', outName]
        : [...flags, options.opt, ...debugFlags, '-c', src, '-o', outName];
      r = await tc.run(
        'clang',
        compileArgs,
        sources,
        [outName],
        { argv0: 'clang' },
      );
    }
    if (r.exitCode !== 0 || r.aborted || !r.files[outName]?.length) {
      throw new Error(`clang failed for ${src}: ${r.stderr}`);
    }
    const bytes = r.files[outName];
    if (bytes.length < 20 || bytes[0] !== 0x7f || bytes[1] !== 0x45 || bytes[2] !== 0x4c || bytes[3] !== 0x46) {
      throw new Error(`wrong object format for ${src}`);
    }
    if (bytes[4] !== 1 || bytes[5] !== 2 || ((bytes[18] << 8) | bytes[19]) !== EM_68K) {
      throw new Error(`expected big-endian ELF32 EM_68K object for ${src}`);
    }
    stats.push({ tool: 'clang', unit: src, runMs: r.runMs, memoryBytes: r.memoryBytes });
    objects.push({ name: src, bytes });
  }

  const builtinPrefix = `${target}/builtins/`;
  const libraryObjects = Object.keys(tc.runtimeFiles || {})
    .filter((k) => k.startsWith(builtinPrefix) && k.endsWith('.o'))
    .sort()
    .map((k) => ({ name: k.slice(target.length + 1), bytes: tc.runtimeFiles[k] }));

  const linked = linkM68kObjects(objects, {
    loadAddress: options.loadAddress,
    maxBytes: options.maxBytes,
    entrySymbol: options.entrySymbol,
    libraryObjects,
  });
  const isaCheck = validateM68kBaseImage(linked);
  const elf = emitM68kElf(linked);

  return {
    ...linked,
    elf,
    isaCheck,
    stats,
  };
}
