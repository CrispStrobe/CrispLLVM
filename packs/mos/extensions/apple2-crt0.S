; Apple II freestanding startup + Monitor ROM COUT ($FDED) / RDKEY ($FD0C) stubs.
.section .text._start,"ax",@progbits
.global _start
.global apple2_cout
.global apple2_rdkey

_start:
  lda #<__stack
  sta __rc0
  lda #>__stack
  sta __rc0+1
  lda #<__bss_start
  sta __rc2
  lda #>__bss_start
  sta __rc3
.Lbss_loop:
  lda __rc2
  cmp #<__bss_end
  bne .Lbss_zero
  lda __rc3
  cmp #>__bss_end
  beq .Lbss_done
.Lbss_zero:
  lda #0
  ldy #0
  sta (__rc2),y
  inc __rc2
  bne .Lbss_loop
  inc __rc3
  jmp .Lbss_loop
.Lbss_done:
  jsr main
  rts

; void apple2_cout(unsigned char ch) — Apple II normal ASCII sets bit 7 before COUT ($FDED).
apple2_cout:
  ora #$80
  jmp $fded

; unsigned char apple2_rdkey(void) — Monitor RDKEY ($FD0C), clears bit 7.
apple2_rdkey:
  jsr $fd0c
  and #$7f
  rts
