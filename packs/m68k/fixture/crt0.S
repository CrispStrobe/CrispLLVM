; AMIGA-06: Base-68000 freestanding startup (MC68000 only, big-endian, 16-bit aligned).
; Initializes %sp from linker-provided __stack_top, zeroes .bss for poisoned-RAM
; guest safety, calls main(), preserves the 32-bit return value in %d0, and halts.
  .section .text.startup,"ax",@progbits
  .align 2
  .globl _start
_start:
  movea.l #__stack_top, %sp
  movea.l #__bss_start, %a0
  movea.l #__bss_end, %a1
.Lbss_loop:
  cmpa.l %a1, %a0
  bcc .Lbss_done
  clr.b (%a0)+
  bra .Lbss_loop
.Lbss_done:
  jsr main
_halt:
  bra _halt
