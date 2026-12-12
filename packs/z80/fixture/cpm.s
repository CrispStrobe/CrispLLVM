; CP/M 2.2 loads the initialized data as part of the COM file.
.section .entry,"ax",@progbits
.globl _start
.globl _exit
.globl _putch
_start:
  ld sp,0xe400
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
_exit:
  jp 0

; LLVM-Z80 passes an unsigned char in A, BDOS 2 expects E.
_putch:
  ld e,a
  ld c,2
  push ix
  call 5
  pop ix
  ret
