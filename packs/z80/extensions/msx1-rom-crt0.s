; MSX1 cartridge ROM header ("AB") + startup + BIOS CHPUT (0x00A2) stub (LLVM-Z80).
.section .rom_header,"ax",@progbits
.globl _rom_header
.globl _start
.globl _msx_putch

_rom_header:
  .byte 'A', 'B'        ; MSX cartridge signature
  .short _start         ; INIT address
  .short 0x0000         ; STATEMENT
  .short 0x0000         ; DEVICE
  .short 0x0000         ; TEXT
  .short 0x0000, 0x0000, 0x0000 ; RESERVED

_start:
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
  ret

; void msx_putch(unsigned char ch) — MSX BIOS CHPUT (0x00A2), preserving IX/IY.
_msx_putch:
  push ix
  push iy
  call 0x00a2
  pop iy
  pop ix
  ret
