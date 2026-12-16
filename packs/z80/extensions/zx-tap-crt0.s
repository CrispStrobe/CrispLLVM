; ZX Spectrum 48K/128K RAM (.tap) startup + ROM RST $10 console stub (LLVM-Z80).
.section .entry,"ax",@progbits
.globl _start
.globl _zx_putch

_start:
  ld hl,__bss_start
  ld bc,__bss_size
clear:
  ld a,b
  or c
  jr z,run
  ld (hl),0
  inc hl
  dec bc
  jr clear
run:
  call _main
  ret

; void zx_putch(unsigned char ch) — Spectrum ROM print via RST $10, preserving IX/IY.
_zx_putch:
  push ix
  push iy
  rst 0x10
  pop iy
  pop ix
  ret
