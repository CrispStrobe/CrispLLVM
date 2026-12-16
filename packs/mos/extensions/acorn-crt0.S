; Acorn Electron / BBC Micro freestanding startup + Acorn MOS entry stubs.
.section .text._start,"ax",@progbits
.global _start
.global acorn_oswrch
.global acorn_osnewl
.global acorn_osrdch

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

; void acorn_oswrch(unsigned char ch) — Acorn MOS OSWRCH ($FFEE).
acorn_oswrch:
  jmp $ffee

; void acorn_osnewl(void) — Acorn MOS OSNEWL ($FFE7).
acorn_osnewl:
  jmp $ffe7

; unsigned char acorn_osrdch(void) — Acorn MOS OSRDCH ($FFE0).
acorn_osrdch:
  jmp $ffe0
