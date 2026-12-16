// Tier 3 upstream LLVM 23.1.7 optional pack profiles (AArch64 Raspberry Pi
// 64-bit bare-metal, i386 32-bit protected mode). Explicitly refuses true
// 16-bit 8086/80286 (directing to ACK dos86) and STC89/STC12/8051 (directing
// to ACK mcs51/turbo51).

export const TIER3_PROFILES = Object.freeze({
  'aarch64-console': Object.freeze({
    board: 'Raspberry Pi 3/4/5 (64-bit bare metal)',
    llvmTarget: 'AArch64',
    outputArch: 'aarch64',
    status: 'tier3-optional-scaffold',
    clang: ['--target=aarch64-none-elf', '-mcpu=cortex-a53', '-ffreestanding', '-nostdlib',
      '-fno-pic', '-fno-common', '-mgeneral-regs-only', '-isystem', '/runtime/aarch64-console/include'],
    linker: 'ld.lld',
    lld: ['-T', '/runtime/aarch64-console/link.ld', '/runtime/aarch64-console/crt0.o'],
    lldAfter: ['/runtime/aarch64-console/libbwconsole.a', '/runtime/aarch64-console/libclang_rt.builtins.a'],
    output: 'out.elf',
    runtime: 'aarch64-console',
  }),
  'i386-console': Object.freeze({
    board: 'i386 32-bit protected mode (DOS386 / bare x86)',
    llvmTarget: 'X86',
    outputArch: 'i386',
    status: 'tier3-optional-scaffold',
    clang: ['--target=i386-unknown-elf', '-march=i386', '-ffreestanding', '-nostdlib',
      '-fno-pic', '-fno-common', '-mno-sse', '-mno-mmx', '-isystem', '/runtime/i386-console/include'],
    linker: 'ld.lld',
    lld: ['-T', '/runtime/i386-console/link.ld', '/runtime/i386-console/crt0.o'],
    lldAfter: ['/runtime/i386-console/libbwconsole.a', '/runtime/i386-console/libclang_rt.builtins.a'],
    output: 'out.elf',
    runtime: 'i386-console',
  }),
});

export function getTier3Profile(profileId) {
  if (typeof profileId === 'string' && /^(?:8086|80186|80286|i8086|dos86|x86-16)/i.test(profileId)) {
    throw new Error(`${profileId} is true 16-bit x86 real mode: LLVM X86 emits 32-bit i386 prefixes (.code16gcc); use ACK dos86 instead`);
  }
  if (typeof profileId === 'string' && /^(?:stc89|stc12|8051|mcs51|turbo51)/i.test(profileId)) {
    throw new Error(`${profileId} is MCS-51/8051: no upstream LLVM backend exists; use ACK mcs51/turbo51 instead`);
  }
  const spec = TIER3_PROFILES[profileId];
  if (!spec) {
    throw new Error(`unknown Tier 3 profile "${profileId}"`);
  }
  return spec;
}
