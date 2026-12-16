; AMIGA-06: Base-68000 freestanding startup (MC68000 only, big-endian, 16-bit aligned).
; Initializes %sp from linker-provided __stack_top, calls main(), preserves
; the 32-bit return value in %d0, and halts deterministically.
  .section .text.startup,"ax",@progbits
  .align 2
  .globl _start
_start:
  movea.l #__stack_top, %sp
  jsr main
_halt:
  bra _halt
