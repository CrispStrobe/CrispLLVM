; Bare-metal startup for the two 32 KiB regions on z80-pd-bench.
.section .reset,"ax",@progbits
.globl _start
.globl _boot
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
  in a,(0)
  ld (_switches),a
  call _main
  ld a,e
  out (0),a
_halt:
  halt
