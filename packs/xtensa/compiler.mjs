// Browser and Node share the same direct Clang and LLD invocations as the
// native ESP32 oracle. Each run has its own filesystem and produces one file.
import { assemble, compile, linkObjects } from './flags.mjs';

export const target = 'xtensa';
export const runtimeMembers = Object.freeze(['boot.s', 'esp32.ld']);
export const modes = Object.freeze(['-O0', '-Os', '-O2']);
export const projectLimits = Object.freeze({
  maxPath: 192, maxUnits: 16, maxFiles: 64, maxFileBytes: 65536, maxInputBytes: 524288,
});

function readProject(sources) {
  if (!sources || typeof sources !== 'object' || Array.isArray(sources) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(sources))) throw new Error('expected a source map');
  const names = Object.keys(sources);
  if (names.length > projectLimits.maxFiles) throw new Error('too many source files');
  const encoder = new TextEncoder();
  const inputs = {};
  let total = 0;
  for (const name of names) {
    // No flags, response files, absolute paths, or directories which could
    // collide with an input file or its corresponding generated object.
    if (name.length > projectLimits.maxPath ||
        !/^(?:[A-Za-z0-9_][A-Za-z0-9_-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*\.[ch]$/.test(name)) {
      throw new Error('invalid source path ' + name.slice(0, projectLimits.maxPath));
    }
    const source = Object.getOwnPropertyDescriptor(sources, name).value;
    if (typeof source !== 'string' || source.includes('\0')) throw new Error('expected text source ' + name);
    if (source.length > projectLimits.maxFileBytes) throw new Error('oversized source ' + name);
    const bytes = encoder.encode(source).length;
    if (bytes > projectLimits.maxFileBytes) throw new Error('oversized source ' + name);
    total += bytes;
    if (total > projectLimits.maxInputBytes) throw new Error('oversized source project');
    inputs[name] = source;
  }
  const units = names.filter(name => name.endsWith('.c')).sort();
  if (!units.length || units.length > projectLimits.maxUnits) throw new Error('expected 1 to 16 C source files');
  const main = units.indexOf('main.c');
  if (main > 0) units.unshift(...units.splice(main, 1));
  return { inputs, units };
}

export function projectUnits(sources) {
  return readProject(sources).units;
}

// Validate the target and table ranges without assuming the oracle's particular
// symbols or data sizes. elf.mjs checks the reference fixture in greater depth.
function checkXtensaElf(bytes, type, path) {
  const magic = [0x7f, 0x45, 0x4c, 0x46, 1, 1, 1];
  if (bytes.length < 52 || !magic.every((v, i) => bytes[i] === v)) throw new Error('invalid ELF32 for ' + path);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = p => view.getUint16(p, true), u32 = p => view.getUint32(p, true);
  if (u16(16) !== type || u16(18) !== 94 || u32(20) !== 1 || u16(40) !== 52) {
    throw new Error('expected Xtensa ' + (type === 1 ? 'object' : 'executable') + ' for ' + path);
  }
  const table = (off, count, size) => off >= 52 && count > 0 && off + count * size <= bytes.length;
  if (u16(46) !== 40 || !table(u32(32), u16(48), 40) || u16(50) >= u16(48)) {
    throw new Error('invalid ELF section table for ' + path);
  }
  if (type === 1) return;
  if (u32(24) !== 0x4008000c || u16(42) !== 32 || !table(u32(28), u16(44), 32)) {
    throw new Error('invalid ESP32 entry or program table for ' + path);
  }
  // The three startup words precede _start. Even a project with no writable
  // data needs an executable IRAM segment containing the first instruction.
  for (let i = 0, p = u32(28); i < u16(44); i++, p += 32) {
    if (u32(p) !== 1 || u32(p + 8) !== 0x40080000) continue;
    const size = u32(p + 16), memory = u32(p + 20);
    if (u32(p + 12) === 0x40080000 && u32(p + 24) === 5 && size >= 15 &&
        size <= memory && memory <= 128 * 1024 && u32(p + 4) + size <= bytes.length) return;
  }
  throw new Error('missing or invalid ESP32 startup segment for ' + path);
}

export async function compileEsp32(tc, sources, { opt } = {}) {
  if (!modes.includes(opt)) throw new Error('unsupported ESP32 optimization mode');
  const { inputs, units } = readProject(sources);
  const [startup, script] = runtimeMembers.map(name => {
    const bytes = tc.runtimeFiles?.[target + '/' + name];
    if (!(bytes instanceof Uint8Array) || !bytes.length) throw new Error('missing runtime member ' + name);
    return bytes;
  });
  const stats = [];
  async function run(tool, args, files, path) {
    const argv0 = tool === 'lld' ? 'ld.lld' : 'clang';
    const r = await tc.run(tool, args, files, [path], { argv0 });
    const bytes = r.files?.[path];
    if (r.exitCode !== 0 || r.aborted || r.initError || !(bytes instanceof Uint8Array) || !bytes.length) {
      const reason = r.stderr || r.initError || (r.aborted ? 'aborted' : 'no output');
      throw new Error((tool + ' failed for ' + path + ': ' + reason).slice(0, 8192));
    }
    checkXtensaElf(bytes, tool === 'clang' ? 1 : 2, path);
    stats.push({ tool, runMs: r.runMs, memoryBytes: r.memoryBytes });
    return bytes;
  }

  const boot = await run('clang', [...assemble], { 'boot.s': startup }, 'boot.o');
  const files = { 'esp32.ld': script, 'boot.o': boot };
  const objects = [];
  for (const name of units) {
    const unit = name.slice(0, -2);
    // Dot-prefixed project names are disallowed, so this cannot shadow boot.o.
    const object = unit === 'boot' ? '.boot.o' : unit + '.o';
    files[object] = await run('clang', compile(unit, opt, object), inputs, object);
    objects.push(object);
  }
  const elf = await run('lld', linkObjects(objects), files, 'program.elf');
  return { elf, stats };
}
