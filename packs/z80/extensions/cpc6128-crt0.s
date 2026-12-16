; Amstrad CPC 6128 RAM startup + open-cpc-firmware console stubs (LLVM-Z80).
.section .entry,"ax",@progbits
.globl _start
.globl _cpc_putch
.globl _cpc_getch
.globl _cpc_scr_set_mode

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

; void cpc_putch(unsigned char ch) — TXT_OUTPUT (&BB5A), preserving IX for LLVM-Z80.
_cpc_putch:
  push ix
  call 0xbb5a
  pop ix
  ret

; unsigned char cpc_getch(void) — KM_WAIT_CHAR (&BB06), returns char in A.
_cpc_getch:
  push ix
  call 0xbb06
  pop ix
  ret

; void cpc_scr_set_mode(unsigned char mode) — SCR_SET_MODE (&BC0E).
_cpc_scr_set_mode:
  push ix
  call 0xbc0e
  pop ix
  ret
