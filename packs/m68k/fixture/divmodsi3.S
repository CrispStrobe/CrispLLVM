; AMIGA-06: Base-MC68000 32-bit integer division and modulo builtins (Apache-2.0, original).
; Replaces compiler-rt udivsi3/divsi3/umodsi3/modsi3 because LLVM 23.1.7's experimental
; M68k backend miscompiles 32-bit division loops at -Os/-O2 (verified on Musashi MC68000).
;
; Standard m68k-unknown-elf C stack ABI:
;   4(%sp) = 32-bit dividend (big-endian)
;   8(%sp) = 32-bit divisor  (big-endian)
;   %d0    = 32-bit result
; Preserves all callee-saved registers (%d2-%d7, %a2-%a6).
; Uses ONLY base-MC68000 instructions (no 68020+ divu.l / divs.l / bfffo).

  .section .text.__udivmodsi4_core,"ax",@progbits
  .align 2
; Internal helper: %d0 = dividend, %d2 = divisor.
; Returns: %d0 = unsigned quotient, %d1 = unsigned remainder. Clobbers %d3.
__udivmodsi4_core:
  cmpi.l #0, %d2
  bne .Ldiv_nonzero
  move.l %d0, %d1
  move.l #-1, %d0
  rts
.Ldiv_nonzero:
  move.l #0, %d1
  move.l #32, %d3
.Ldiv_loop:
  add.l %d0, %d0          ; shift dividend MSB into X/C, make room at LSB for quotient bit
  addx.l %d1, %d1         ; remainder = (remainder << 1) | X
  cmp.l %d2, %d1          ; compare remainder with divisor (C set iff remainder < divisor)
  bcs .Ldiv_skip
  sub.l %d2, %d1          ; remainder -= divisor
  add.l #1, %d0           ; set quotient LSB = 1
.Ldiv_skip:
  sub.l #1, %d3
  bne .Ldiv_loop
  rts

  .section .text.__udivsi3,"ax",@progbits
  .align 2
  .globl __udivsi3
__udivsi3:
  move.l %d2, -(%sp)
  move.l %d3, -(%sp)
  move.l 12(%sp), %d0
  move.l 16(%sp), %d2
  jsr __udivmodsi4_core
  move.l (%sp)+, %d3
  move.l (%sp)+, %d2
  rts

  .section .text.__umodsi3,"ax",@progbits
  .align 2
  .globl __umodsi3
__umodsi3:
  move.l %d2, -(%sp)
  move.l %d3, -(%sp)
  move.l 12(%sp), %d0
  move.l 16(%sp), %d2
  jsr __udivmodsi4_core
  move.l %d1, %d0
  move.l (%sp)+, %d3
  move.l (%sp)+, %d2
  rts

  .section .text.__divsi3,"ax",@progbits
  .align 2
  .globl __divsi3
__divsi3:
  move.l %d2, -(%sp)
  move.l %d3, -(%sp)
  move.l %d4, -(%sp)
  move.l 16(%sp), %d0
  move.l 20(%sp), %d2
  move.l %d0, %d4
  eor.l %d2, %d4          ; bit 31 = quotient sign
  cmpi.l #0, %d0
  bpl .Ldivsi_a_pos
  neg.l %d0
.Ldivsi_a_pos:
  cmpi.l #0, %d2
  bpl .Ldivsi_b_pos
  neg.l %d2
.Ldivsi_b_pos:
  jsr __udivmodsi4_core
  cmpi.l #0, %d4
  bpl .Ldivsi_done
  neg.l %d0
.Ldivsi_done:
  move.l (%sp)+, %d4
  move.l (%sp)+, %d3
  move.l (%sp)+, %d2
  rts

  .section .text.__modsi3,"ax",@progbits
  .align 2
  .globl __modsi3
__modsi3:
  move.l %d2, -(%sp)
  move.l %d3, -(%sp)
  move.l %d4, -(%sp)
  move.l 16(%sp), %d0
  move.l 20(%sp), %d2
  move.l %d0, %d4         ; bit 31 = remainder sign (dividend's sign per C99)
  cmpi.l #0, %d0
  bpl .Lmodsi_a_pos
  neg.l %d0
.Lmodsi_a_pos:
  cmpi.l #0, %d2
  bpl .Lmodsi_b_pos
  neg.l %d2
.Lmodsi_b_pos:
  jsr __udivmodsi4_core
  move.l %d1, %d0
  cmpi.l #0, %d4
  bpl .Lmodsi_done
  neg.l %d0
.Lmodsi_done:
  move.l (%sp)+, %d4
  move.l (%sp)+, %d3
  move.l (%sp)+, %d2
  rts
