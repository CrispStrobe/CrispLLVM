// Browser and Node compiler driver for optional AArch64 (Raspberry Pi 3/4/5)
// and i386 (32-bit protected mode) freestanding C targets.
import { sha256Hex } from '../../packages/core/llvm-core.mjs';

export const MODES = Object.freeze(['-O0', '-Os']);

export const TARGETS = Object.freeze({
  'aarch64-console': Object.freeze({
    board: 'Raspberry Pi 3/4/5 (64-bit bare metal)',
    llvmTarget: 'AArch64',
    elfClass: 2,
    elfMachine: 183,
    expectedEntry: 0x80000,
    clang: [
      '--target=aarch64-none-elf', '-mcpu=cortex-a53', '-ffreestanding', '-nostdlib',
      '-fno-pic', '-fno-common', '-mgeneral-regs-only', '-isystem', '/runtime/aarch64-console/include',
    ],
    lld: ['-T', '/runtime/aarch64-console/link.ld', '/runtime/aarch64-console/crt0.o'],
    lldAfter: ['/runtime/aarch64-console/libbwconsole.a', '/runtime/aarch64-console/libclang_rt.builtins.a'],
    runtime: 'aarch64-console',
  }),
  'i386-console': Object.freeze({
    board: 'i386 32-bit protected mode (bare x86)',
    llvmTarget: 'X86',
    elfClass: 1,
    elfMachine: 3,
    expectedEntry: 0x100000,
    clang: [
      '--target=i386-unknown-elf', '-march=i386', '-ffreestanding', '-nostdlib',
      '-fno-pic', '-fno-common', '-mno-sse', '-mno-mmx', '-isystem', '/runtime/i386-console/include',
    ],
    lld: ['-T', '/runtime/i386-console/link.ld', '/runtime/i386-console/crt0.o'],
    lldAfter: ['/runtime/i386-console/libbwconsole.a', '/runtime/i386-console/libclang_rt.builtins.a'],
    runtime: 'i386-console',
  }),
});

export function resolveTarget(targetId) {
  if (typeof targetId === 'string' && /^(?:8086|80186|80286|i8086|dos86|x86-16)/i.test(targetId)) {
    throw new Error(`${targetId} is 16-bit x86 real mode: LLVM X86 emits 32-bit i386 prefixes (.code16gcc); use a 16-bit x86 toolchain instead`);
  }
  if (typeof targetId === 'string' && /^(?:stc89|stc12|8051|mcs51|turbo51)/i.test(targetId)) {
    throw new Error(`${targetId} is MCS-51/8051: no upstream LLVM backend exists for 8051`);
  }
  const spec = TARGETS[targetId];
  if (!spec) throw new Error(`unknown target "${targetId}"`);
  return spec;
}

export function parseElfHeader(elf) {
  if (!(elf instanceof Uint8Array) || elf.length < 52) {
    throw new Error('truncated ELF binary');
  }
  if (elf[0] !== 0x7f || elf[1] !== 0x45 || elf[2] !== 0x4c || elf[3] !== 0x46) {
    throw new Error('invalid ELF magic');
  }
  const elfClass = elf[4];
  const dv = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
  const machine = dv.getUint16(18, true);
  const entry = elfClass === 2 ? Number(dv.getBigUint64(24, true)) : dv.getUint32(24, true);
  return { elfClass, machine, entry };
}

export async function compileProject(tc, { target, opt = '-Os', files = {}, units = null }) {
  const spec = resolveTarget(target);
  if (!MODES.includes(opt)) {
    throw new Error(`unsupported optimization flag "${opt}" (expected ${MODES.join(' or ')})`);
  }
  const unitList = units || Object.keys(files).filter((f) => f.endsWith('.c'));
  if (!unitList.length) {
    throw new Error('at least one C translation unit is required');
  }

  const objects = {};
  const objNames = [];
  for (const unit of unitList) {
    if (!Object.hasOwn(files, unit)) {
      throw new Error(`unit "${unit}" is missing from files`);
    }
    const objName = unit.replace(/\.[^.]+$/, '') + '.o';
    const clangArgs = [
      ...spec.clang,
      '-resource-dir', '/resource',
      opt,
      '-c', unit,
      '-o', objName,
    ];
    const res = await tc.run('clang', clangArgs, files, [objName], { argv0: 'clang', runtime: spec.runtime });
    if (res.exitCode !== 0 || !res.files[objName]) {
      return { ok: false, stage: 'clang', stderr: res.stderr, exitCode: res.exitCode };
    }
    objects[objName] = res.files[objName];
    objNames.push(objName);
  }

  const lldArgs = [
    ...spec.lld,
    ...objNames,
    ...spec.lldAfter,
    '-o', 'out.elf',
  ];
  const linkRes = await tc.run('lld', lldArgs, objects, ['out.elf'], { argv0: 'ld.lld', runtime: spec.runtime });
  if (linkRes.exitCode !== 0 || !linkRes.files['out.elf']) {
    return { ok: false, stage: 'lld', stderr: linkRes.stderr, exitCode: linkRes.exitCode };
  }

  const elf = linkRes.files['out.elf'];
  const meta = parseElfHeader(elf);
  if (meta.elfClass !== spec.elfClass || meta.machine !== spec.elfMachine || meta.entry !== spec.expectedEntry) {
    throw new Error(`${target} ELF metadata mismatch: ${JSON.stringify(meta)}`);
  }
  const sha256 = await sha256Hex(elf);
  return { ok: true, target, opt, elf, meta, sha256, bytes: elf.length };
}
