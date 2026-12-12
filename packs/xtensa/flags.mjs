// Keep the compiler and linker inputs independent of driver-discovered SDKs.
const xtensaTarget = ['-triple', 'xtensa-esp-elf', '-target-cpu', 'esp32'];
export const assemble = ['-cc1as', ...xtensaTarget, '-filetype', 'obj', 'boot.s', '-o', 'boot.o'];
export const compile = (unit, opt, output = unit + '.o') => [
  '-cc1', ...xtensaTarget, '-mrelocation-model', 'static', '-ffreestanding',
  '-nostdsysteminc', '-nobuiltininc', '-std=c11', '-Wall', '-Wextra', '-Werror',
  '-emit-obj', opt, unit + '.c', '-o', output,
];
export const linkObjects = objects => ['--emit-relocs', '-T', 'esp32.ld', 'boot.o', ...objects, '-o', 'program.elf'];
export const link = linkObjects(['main.o', 'calc.o']);
