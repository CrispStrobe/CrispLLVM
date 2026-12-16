; Amstrad CPC 6128 upper ROM header + RSX init stub (slot 0-7, &C000).
.section .rom_header,"ax",@progbits
.globl _rom_header
.globl _rom_init
_rom_header:
  .byte 0x01          ; Background ROM type
  .byte 0x01, 0x00, 0x00 ; Mark 1, Version 0, Mod 0
  .short _rsx_names   ; RSX command name table
  jp _rom_init        ; ROM init vector (called by KL ROM WALK)

_rsx_names:
  .byte 'C','R','I','S','P'+0x80
  .byte 0x00

_rom_init:
  ; Return carry set to indicate successful ROM initialization.
  scf
  ret
