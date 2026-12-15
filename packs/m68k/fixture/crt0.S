| AMIGA-06: Minimal base-68000 freestanding startup.
| Big-endian, 16-bit aligned, no 68020+ or FPU instructions.
  .section .text.startup,"ax",@progbits
  .align 2
  .globl _start
_start:
  | Call C entry point main(); 32-bit return value lands in d0.
  jsr main
_halt:
  | Deterministic freestanding halt loop (d0 preserves exit code).
  bra.s _halt
