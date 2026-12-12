// Keep the two memory maps separate. The compiler sees only project files.
// LLD sees only generated objects, the selected startup and the rebuilt helpers.
export const target = 'z80';
export const profiles = Object.freeze(['bench', 'cpm']);
export const modes = Object.freeze(['-O0', '-Os', '-O2']);
export const runtimeMembers = Object.freeze(['bench.ld', 'boot.o', 'cpm.ld', 'cpm-start.o', 'helpers.a']);
export const projectLimits = Object.freeze({
  maxPath: 192, maxUnits: 16, maxFiles: 64, maxFileBytes: 65536, maxInputBytes: 524288,
});

// Directory names cannot contain dots, so they cannot collide with a source
// file or a generated object. Validate in the host and again in the Worker.
export function projectUnits(sources, profile) {
  if (!profiles.includes(profile)) throw new Error('unsupported Z80 profile');
  if (!sources || typeof sources !== 'object' || Array.isArray(sources) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(sources))) throw new Error('expected a source map');
  const names = Object.keys(sources);
  if (names.length > projectLimits.maxFiles) throw new Error('too many source files');
  const encoder = new TextEncoder();
  let size = 0;
  for (const name of names) {
    if (name.length > projectLimits.maxPath ||
        !/^(?:[A-Za-z0-9_][A-Za-z0-9_-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*\.[ch]$/.test(name)) {
      throw new Error('invalid source path ' + name.slice(0, projectLimits.maxPath));
    }
    const source = Object.getOwnPropertyDescriptor(sources, name).value;
    if (typeof source !== 'string' || source.includes('\0')) throw new Error('expected text source ' + name);
    if (source.length > projectLimits.maxFileBytes) throw new Error('oversized source ' + name);
    const bytes = encoder.encode(source).length;
    if (bytes > projectLimits.maxFileBytes) throw new Error('oversized source ' + name);
    size += bytes;
    if (size > projectLimits.maxInputBytes) throw new Error('oversized source project');
  }
  const units = names.filter(p => p.endsWith('.c')).sort();
  if (!units.length || units.length > projectLimits.maxUnits) throw new Error('expected 1 to 16 C source files');
  // Preserve the native fixture order regardless of source map insertion order.
  const first = units.indexOf(profile === 'cpm' ? 'cpm.c' : 'main.c');
  if (first > 0) units.unshift(...units.splice(first, 1));
  return units;
}

function checkZ80Elf(bytes, type, name) {
  const magic = [0x7f, 0x45, 0x4c, 0x46, 1, 1, 1]; // ELF32 little-endian
  if (bytes.length < 52 || !magic.every((v, i) => bytes[i] === v)) throw new Error('invalid ELF for ' + name);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(16, true) !== type || view.getUint16(18, true) !== 220) {
    throw new Error('expected Z80 ' + (type === 1 ? 'object' : 'executable') + ' for ' + name);
  }
}

export async function compileZ80(tc, sources, { profile, opt } = {}) {
  const units = projectUnits(sources, profile);
  if (!modes.includes(opt)) throw new Error('unsupported Z80 optimization mode');
  const bench = profile === 'bench';
  const script = bench ? 'bench.ld' : 'cpm.ld';
  const startup = bench ? 'boot.o' : 'cpm-start.o';
  const output = bench ? 'bench.bin.elf' : 'probe.com.elf';
  const files = {};
  for (const name of [script, startup, 'helpers.a']) {
    const bytes = tc.runtimeFiles?.[target + '/' + name];
    if (!(bytes instanceof Uint8Array) || !bytes.length) throw new Error('missing runtime member ' + name);
    files[name] = bytes;
  }
  const stats = [];
  const run = async (tool, args, inputs, path) => {
    const argv0 = tool === 'lld' ? 'ld.lld' : 'clang';
    const r = await tc.run(tool, args, inputs, [path], { argv0 });
    const bytes = r.files?.[path];
    if (r.exitCode !== 0 || r.aborted || !(bytes instanceof Uint8Array) || !bytes.length) {
      const reason = r.stderr || r.initError || (r.aborted ? 'aborted' : 'no output');
      throw new Error(tool + ' failed for ' + path + ': ' + reason.slice(0, 8192));
    }
    checkZ80Elf(bytes, tool === 'clang' ? 1 : 2, path);
    stats.push({ tool, runMs: r.runMs, memoryBytes: r.memoryBytes });
    return bytes;
  };
  // Snapshot all source strings before the first async tool invocation.
  const inputs = { ...sources };
  const objects = units.map((_, i) => 'unit-' + i + '.o');
  for (const [i, src] of units.entries()) {
    files[objects[i]] = await run('clang', ['--no-default-config', '--target=z80', opt, '-std=c11',
      '-ffreestanding', '-nostdinc', '-Wall', '-Wextra', '-Werror', '-c', src, '-o', objects[i]], inputs, objects[i]);
  }
  // Driving LLD directly avoids the Clang driver's flat 64 KiB linker script.
  const elf = await run('lld', ['-T', script, startup, ...objects, 'helpers.a', '-o', output], files, output);
  return { elf, stats };
}
