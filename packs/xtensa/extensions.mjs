// Tier 2 Xtensa extension profiles reusing the pinned Espressif LLVM-Xtensa
// Wasm Clang/LLD binary (esp32s2, esp32s3 windowed; esp8266 call0).
// Kept separate from the published classic ESP32 profile (xtensa-v0.1.1) until
// each profile completes native/browser qualification and simulator execution.

export const XTENSA_EXTENDED_PROFILES = Object.freeze({
  esp32s2: Object.freeze({
    profileId: 'esp32s2',
    board: 'ESP32-S2 (Xtensa LX7)',
    status: 'tier2-scaffold',
    triple: 'xtensa-esp-elf',
    cpu: 'esp32s2',
    abi: 'windowed',
    boot: 'fixture/boot.s',
    linkerScript: 'extensions/esp32s2.ld',
    iramOrigin: 0x40020000,
    dramOrigin: 0x3ffb0000,
  }),
  esp32s3: Object.freeze({
    profileId: 'esp32s3',
    board: 'ESP32-S3 (Xtensa LX7)',
    status: 'tier2-scaffold',
    triple: 'xtensa-esp-elf',
    cpu: 'esp32s3',
    abi: 'windowed',
    boot: 'fixture/boot.s',
    linkerScript: 'extensions/esp32s3.ld',
    iramOrigin: 0x40370000,
    dramOrigin: 0x3fc88000,
  }),
  esp8266: Object.freeze({
    profileId: 'esp8266',
    board: 'ESP8266 (Xtensa LX106)',
    status: 'tier2-scaffold',
    triple: 'xtensa-esp-elf',
    cpu: 'esp8266',
    abi: 'call0',
    boot: 'extensions/boot-call0.s',
    linkerScript: 'extensions/esp8266.ld',
    iramOrigin: 0x40100000,
    dramOrigin: 0x3ffe8000,
  }),
});

export function getXtensaExtendedProfile(profileId) {
  if (typeof profileId === 'string' && /^esp32-?(?:c\d|h\d|p\d)/i.test(profileId)) {
    throw new Error(`${profileId} is a RISC-V ESP32 target; use the general RISCV backend (e.g. esp32c3-console), not LLVM-Xtensa`);
  }
  const spec = XTENSA_EXTENDED_PROFILES[profileId];
  if (!spec) {
    throw new Error(`unknown Xtensa extension profile "${profileId}"`);
  }
  return spec;
}

export function xtensaExtendedFlags(profileId) {
  const spec = getXtensaExtendedProfile(profileId);
  const target = ['-triple', spec.triple, '-target-cpu', spec.cpu];
  const abiFlags = spec.abi === 'call0' ? ['-target-abi', 'call0'] : [];
  return {
    spec,
    assemble: ['-cc1as', ...target, ...abiFlags, '-filetype', 'obj', 'boot.s', '-o', 'boot.o'],
    compile: (unit, opt, output = unit + '.o') => [
      '-cc1', ...target, ...abiFlags, '-mrelocation-model', 'static', '-ffreestanding',
      '-nostdsysteminc', '-nobuiltininc', '-std=c11', '-Wall', '-Wextra', '-Werror',
      '-emit-obj', opt, unit + '.c', '-o', output,
    ],
    linkObjects: (objects) => ['--emit-relocs', '-T', 'board.ld', 'boot.o', ...objects, '-o', 'program.elf'],
  };
}
