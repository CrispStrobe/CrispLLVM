// Keep the compiler and linker inputs independent of driver-discovered SDKs.
const target = ['-triple', 'xtensa-esp-elf', '-target-cpu', 'esp32'];
export const assemble = ['-cc1as', ...target, '-filetype', 'obj', 'boot.s', '-o', 'boot.o'];
export const compile = (unit, opt) => [
  '-cc1', ...target, '-mrelocation-model', 'static', '-ffreestanding',
  '-nostdsysteminc', '-nobuiltininc', '-std=c11', '-Wall', '-Wextra', '-Werror',
  '-emit-obj', opt, unit + '.c', '-o', unit + '.o',
];
export const link = ['--emit-relocs', '-T', 'esp32.ld', 'boot.o', 'main.o', 'calc.o', '-o', 'program.elf'];
