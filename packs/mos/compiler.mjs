// Experimental two-unit Eater profile. All file names and flags are profile
// inputs, never user-supplied command strings. Use this with Toolchain.run.
export const target = 'mos-eater-w65c02';
export const modes = [
  { opt: '-O0', lto: false }, { opt: '-Os', lto: false }, { opt: '-Os', lto: true },
];
export const flags = ['--no-default-config', '--target=mos', '-mcpu=mosw65c02', '-ffreestanding',
  '-ffunction-sections', '-fdata-sections', '-I.'];
export const archiveName = lto => lto ? 'libeater-lto.a' : 'libeater.a';
const units = ['main.c', 'calc.c'];
const basename = p => p.split('/').at(-1);
const startup = sdk => [...sdk.startup.map(basename), 'halt.S'].map(p => p + '.o');
export const runtimeMembers = sdk => [
  ...sdk.linker.map(basename), ...startup(sdk), archiveName(false), archiveName(true),
];

// Clang cannot spawn ld.lld in a Worker. Mirror the locked driver's
// MOSToolchain::ConstructJob and addMOSCodeGenArgs for the supported modes.
// The native gate links through the driver AND with these arguments.
export function linkerArgs(sdk, { opt, lto }, output = 'eater.bin') {
  if (!modes.some(m => opt === m.opt && lto === m.lto)) throw new Error('unsupported MOS optimization mode');
  const codegen = [
    '-force-precise-rotation-cost', '-jump-inst-cost=6', '-force-loop-cold-block',
    '-phi-node-folding-threshold=0', '-speculate-blocks=0', '-align-large-globals=false',
    '-disable-spill-hoist', '-lsr-complexity-limit=10000000',
    // Eater reserves six bytes for serial and timer state.
    ...(lto ? ['-zp-avail=218'] : []),
  ];
  return ['--gc-sections', '--sort-section=alignment', ...startup(sdk),
    ...units.map(p => p + '.o'), archiveName(lto),
    '-plugin-opt=mcpu=mosw65c02', opt === '-O0' ? '-plugin-opt=O0' : '-plugin-opt=O2',
    '-plugin-opt=-function-sections=1', '-plugin-opt=-data-sections=1',
    ...codegen.flatMap(v => ['-mllvm', v]), '-L.', '-Tlink.ld', '-o', output];
}

export async function compileEater(tc, sdk, sources, mode) {
  const link = linkerArgs(sdk, mode);
  const files = {};
  for (const name of runtimeMembers(sdk)) {
    const bytes = tc.runtimeFiles[target + '/' + name];
    if (!bytes?.length) throw new Error('missing runtime member ' + name);
    files[name] = bytes;
  }
  const inputs = {};
  for (const name of [...units, 'calc.h']) {
    if (typeof sources[name] !== 'string' || new TextEncoder().encode(sources[name]).length > 65536) {
      throw new Error('missing or oversized source ' + name);
    }
    inputs[name] = sources[name];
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
  for (const src of units) {
    const object = src + '.o';
    const bytes = await run('clang', [...flags, mode.opt, mode.lto ? '-flto' : '-fno-lto',
      '-c', src, '-o', object], inputs, object);
    const magic = mode.lto ? [0x42, 0x43, 0xc0, 0xde] : [0x7f, 0x45, 0x4c, 0x46];
    if (!magic.every((v, i) => v === bytes[i])) throw new Error('wrong object format for ' + src);
    files[object] = bytes;
  }
  const rom = await run('lld', link, files, 'eater.bin');
  if (rom.length !== 0x8000) throw new Error('expected a 32 KiB Eater ROM');
  return { rom, stats };
}
