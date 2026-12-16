; ZX Spectrum 48K standalone reset ROM startup + ULA border helper (LLVM-Z80).
.section .reset,"ax",@progbits
.globl _start
.globl _boot
.globl _zx_border
.globl _halt

_start:
  jp _boot
_boot:
  di
  ld sp,0xfffe
  ld hl,__data_load
  ld de,__data_start
  ld bc,__data_size
  ld a,b
  or c
  jr z,clear
  ldir
clear:
  ld hl,__bss_start
  ld bc,__bss_size
zero:
  ld a,b
  or c
  jr z,run
  ld (hl),0
  inc hl
  dec bc
  jr zero
run:
  call _main
_halt:
  halt

; void zx_border(unsigned char color) — sets ULA border (bits 0..2) via port $FE.
_zx_border:
  and 0x07
  out (0xfe),a
  ret
