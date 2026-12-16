; AMIGA-06: Base-68000 freestanding startup (MC68000 only, big-endian, 16-bit aligned).
; Initializes %sp from linker-provided __stack_top, zeroes .bss for poisoned-RAM
; guest safety, calls main(), preserves the 32-bit return value in %d0, and halts.
  .section .text.startup,"ax",@progbits
  .align 2
  .globl _start
_start:
  move.l #__stack_top, %sp
  move.l #__bss_start, %a0
  move.l #__bss_start, %d0
  move.l #__bss_end, %d1
.Lbss_loop:
  cmp.l %d1, %d0
  bcc .Lbss_done
  move.b #0, (%a0)
  adda.l #1, %a0
  add.l #1, %d0
  bra .Lbss_loop
.Lbss_done:
  jsr main
_halt:
  .short 0x4e72, 0x2700 ; STOP #$2700 (clean supervisor halt for Musashi/68000)
  bra _halt
