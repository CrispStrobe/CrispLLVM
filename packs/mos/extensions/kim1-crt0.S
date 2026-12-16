; MOS KIM-1 freestanding startup + 6530 RRIOT monitor I/O stubs (NMOS 6502).
; Replaces cc65 in Brickwright's KIM-1 lane using the pinned LLVM-MOS Wasm binary.
.section .text._start,"ax",@progbits
.global _start
.global kim1_outch
.global kim1_getch
.global kim1_scands
.global kim1_getkey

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
  ; Return cleanly to KIM-1 monitor START ($1C4F).
  jmp $1c4f

; void kim1_outch(unsigned char ch) — serial TTY output ($1EA0).
kim1_outch:
  jmp $1ea0

; unsigned char kim1_getch(void) — serial TTY input ($1E5A).
kim1_getch:
  jmp $1e5a

; void kim1_scands(void) — refresh 6-digit 7-segment display from $00F9-$00FB ($1F1F).
kim1_scands:
  jmp $1f1f

; unsigned char kim1_getkey(void) — poll hex keypad ($1F6A).
kim1_getkey:
  jmp $1f6a
