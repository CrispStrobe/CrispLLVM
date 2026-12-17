; Sega SG-1000 bare-metal ROM startup + TMS9918 VDP / SN76489 PSG helpers (LLVM-Z80).
.section .reset,"ax",@progbits
.globl _start
.globl _boot
.globl _sg_vdp_data
.globl _sg_vdp_ctrl
.globl _sg_psg_write
.globl _halt

_start:
  jp _boot
_boot:
  di
  ld sp,0xc3fe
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

_sg_vdp_data:
  out (0xbe),a
  ret

_sg_vdp_ctrl:
  out (0xbf),a
  ret

_sg_psg_write:
  out (0x7f),a
  ret
