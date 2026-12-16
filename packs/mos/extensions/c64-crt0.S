; Commodore 64 freestanding startup + KERNAL console stubs (MOS 6510 / NMOS 6502).
; Compatible with Brickwright's clean-room Pascuals-BASIC / KERNAL ROM and standard C64 KERNAL.
.section .text._start,"ax",@progbits
.global _start
.global c64_chrout
.global c64_chrin
.global c64_stop

_start:
  ; Initialize LLVM-MOS soft stack pointer (__rc0/__rc1) from __stack.
  lda #<__stack
  sta __rc0
  lda #>__stack
  sta __rc0+1
  ; Zero .bss before calling main().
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

; void c64_chrout(unsigned char ch) — A holds character, KERNAL CHROUT at $FFD2.
c64_chrout:
  jmp $ffd2

; unsigned char c64_chrin(void) — returns character in A via KERNAL CHRIN at $FFCF.
c64_chrin:
  jmp $ffcf

; unsigned char c64_stop(void) — returns 1 if STOP key pressed, else 0 ($FFE1).
c64_stop:
  jsr $ffe1
  beq .Lstop_pressed
  lda #0
  rts
.Lstop_pressed:
  lda #1
  rts
