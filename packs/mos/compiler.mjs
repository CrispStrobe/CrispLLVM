// Eater freestanding C. Accept source text and project paths only. The
// profile owns all flags, generated object names, libraries and scripts.
export const target = 'mos-eater-w65c02';
export const modes = [
  { opt: '-O0', lto: false }, { opt: '-Os', lto: false }, { opt: '-Os', lto: true },
];
export const flags = ['--no-default-config', '--target=mos', '-mcpu=mosw65c02', '-ffreestanding',
  '-ffunction-sections', '-fdata-sections', '-I.'];
export const archiveName = lto => lto ? 'libeater-lto.a' : 'libeater.a';
export const projectLimits = Object.freeze({
  maxPath: 192, maxUnits: 16, maxFiles: 64, maxFileBytes: 65536, maxInputBytes: 524288,
});

// Validate before a postMessage clone, and again in the isolated compiler.
// Keep directory components distinct from the compiler's generated files.
export function projectUnits(sources) {
  const limits = projectLimits;
  if (!sources || typeof sources !== 'object' || Array.isArray(sources) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(sources))) throw new Error('expected a source map');
  const names = Object.keys(sources);
  if (names.length > limits.maxFiles) throw new Error('too many source files');
  let size = 0;
  const encoder = new TextEncoder();
  for (const name of names) {
    if (name.length > limits.maxPath || !/^(?:[A-Za-z0-9_][A-Za-z0-9_-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*\.[ch]$/.test(name)) {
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
  // Keep the original main.c-first link order independent of object insertion order.
  const units = names.filter(p => p.endsWith('.c')).sort();
  if (!units.length || units.length > limits.maxUnits) throw new Error('expected 1 to 16 C source files');
  if (units.includes('main.c')) units.unshift(...units.splice(units.indexOf('main.c'), 1));
  return units;
}
const basename = p => p.split('/').at(-1);
const startup = sdk => [...sdk.startup.map(basename), 'halt.S'].map(p => p + '.o');
export const runtimeMembers = sdk => [
  ...sdk.linker.map(basename), ...startup(sdk), archiveName(false), archiveName(true),
];

// Clang cannot spawn ld.lld in a Worker. Mirror the locked driver's
// MOSToolchain::ConstructJob and addMOSCodeGenArgs for the supported modes.
// The native gate links through the driver AND with these arguments.
export function linkerArgs(sdk, { opt, lto }, objects, output = 'eater.bin') {
  if (!modes.some(m => opt === m.opt && lto === m.lto)) throw new Error('unsupported MOS optimization mode');
  const codegen = [
    '-force-precise-rotation-cost', '-jump-inst-cost=6', '-force-loop-cold-block',
    '-phi-node-folding-threshold=0', '-speculate-blocks=0', '-align-large-globals=false',
    '-disable-spill-hoist', '-lsr-complexity-limit=10000000',
    // Eater reserves six bytes for serial and timer state.
    ...(lto ? ['-zp-avail=218'] : []),
  ];
  return ['--gc-sections', '--sort-section=alignment', ...startup(sdk),
    ...objects, archiveName(lto),
    '-plugin-opt=mcpu=mosw65c02', opt === '-O0' ? '-plugin-opt=O0' : '-plugin-opt=O2',
    '-plugin-opt=-function-sections=1', '-plugin-opt=-data-sections=1',
    ...codegen.flatMap(v => ['-mllvm', v]), '-L.', '-Tlink.ld', '-o', output];
}

export async function compileEater(tc, sdk, sources, mode) {
  const units = projectUnits(sources);
  // Nested paths, repeated basenames and SDK startup filenames cannot
  // collide. The isolated linker sees only generated and runtime bytes.
  const objects = units.map((_, i) => 'unit-' + i + '.o');
  const link = linkerArgs(sdk, mode, objects);
  const files = {};
  for (const name of runtimeMembers(sdk)) {
    const bytes = tc.runtimeFiles[target + '/' + name];
    if (!bytes?.length) throw new Error('missing runtime member ' + name);
    files[name] = bytes;
  }
  const stats = [];
  const run = async (tool, args, inputs, output) => {
    const r = await tc.run(tool, args, inputs, [output], { argv0: tool === 'lld' ? 'ld.lld' : 'clang' });
    if (r.exitCode !== 0 || r.aborted || !r.files[output]?.length) {
      throw new Error(tool + ' failed for ' + output + ': ' + r.stderr);
    }
    stats.push({ tool, runMs: r.runMs, memoryBytes: r.memoryBytes });
    return r.files[output];
  };
  for (const [i, src] of units.entries()) {
    const object = objects[i];
    const bytes = await run('clang', [...flags, mode.opt, mode.lto ? '-flto' : '-fno-lto',
      '-c', src, '-o', object], sources, object);
    const magic = mode.lto ? [0x42, 0x43, 0xc0, 0xde] : [0x7f, 0x45, 0x4c, 0x46];
    if (!magic.every((v, i) => v === bytes[i])) throw new Error('wrong object format for ' + src);
    files[object] = bytes;
  }
  const rom = await run('lld', link, files, 'eater.bin');
  if (rom.length !== 0x8000) throw new Error('expected a 32 KiB Eater ROM');
  for (const i of [0x7ffa, 0x7ffc, 0x7ffe]) {
    const address = rom[i] | rom[i + 1] << 8;
    if (address < 0x8000 || address >= 0xfffa) throw new Error('invalid Eater ROM vector');
  }
  return { rom, stats };
}
