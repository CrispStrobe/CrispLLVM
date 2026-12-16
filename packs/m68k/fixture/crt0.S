| AMIGA-06: Base-68000 freestanding startup (MC68000 only, big-endian, 16-bit aligned).
| Initializes %sp from linker-provided __stack_top, zeroes [__bss_start, __bss_end),
| calls main(), preserves the 32-bit return value in %d0, and halts deterministically.
  .section .text.startup,"ax",@progbits
  .align 2
  .globl _start
_start:
  movea.l #__stack_top, %sp
  movea.l #__bss_start, %a0
  movea.l #__bss_end, %a1
.Lbss_loop:
  cmpa.l %a1, %a0
  bhs.s .Lbss_done
  clr.b (%a0)+
  bra.s .Lbss_loop
.Lbss_done:
  jsr main
_halt:
  bra.s _halt
