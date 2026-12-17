; Sega Master System bare-metal ROM startup + VDP / PSG I/O helpers (LLVM-Z80).
.section .reset,"ax",@progbits
.globl _start
.globl _boot
.globl _sms_vdp_data
.globl _sms_vdp_ctrl
.globl _sms_psg_write
.globl _halt

_start:
  jp _boot
_boot:
  di
  im 1
  ld sp,0xdffe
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

_sms_vdp_data:
  out (0xbe),a
  ret

_sms_vdp_ctrl:
  out (0xbf),a
  ret

_sms_psg_write:
  out (0x7f),a
  ret
