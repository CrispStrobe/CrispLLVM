; Atari 2600 (MOS 6507) 4 KiB cartridge startup + TIA register helper + vectors.
.section .text._start,"ax",@progbits
.global _start
.global a2600_colubk

_start:
  sei
  cld
  ldx #$ff
  txs
  lda #<__stack
  sta __rc0
  lda #>__stack
  sta __rc0+1
  ; Copy initialized .data from ROM to RIOT RAM ($A0..).
  ldx #0
.Ldata_loop:
  cpx #<__data_size
  beq .Ldata_done
  lda __data_load,x
  sta __data_start,x
  inx
  jmp .Ldata_loop
.Ldata_done:
  ; Zero .bss in RIOT RAM.
  ldx #0
  lda #0
.Lbss_loop:
  cpx #<__bss_size
  beq .Lbss_done
  sta __bss_start,x
  inx
  jmp .Lbss_loop
.Lbss_done:
  jsr main
_halt:
  brk

; void a2600_colubk(unsigned char color) — write TIA COLUBK ($09).
a2600_colubk:
  sta $09
  rts

.section .vectors,"a",@progbits
  .short _start ; NMI
  .short _start ; RESET
  .short _halt  ; IRQ/BRK
