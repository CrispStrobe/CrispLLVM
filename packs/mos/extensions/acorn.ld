/* Acorn Electron / BBC Micro (NMOS 6502 / 65C02 + Acorn MOS).
   Uses Acorn MOS user zero-page ($70-$8F) and loads at $1900 below MODE 6 screen ($6000). */
MEMORY {
  zp  (rw)  : ORIGIN = 0x0070, LENGTH = 0x0020
  ram (rwx) : ORIGIN = 0x1900, LENGTH = 0x4700
}

__rc0 = 0x0070;
PROVIDE(__stack = 0x5fff);

SECTIONS {
  .text : {
    KEEP(*(.text._start))
    *(.text .text.*)
  } > ram
  .rodata : { *(.rodata .rodata.*) } > ram
  .data   : { *(.data .data.*) } > ram
  .zp.bss (NOLOAD) : { *(.zp.bss .zp.bss.*) } > zp
  .bss (NOLOAD) : {
    __bss_start = .;
    *(.bss .bss.*)
    *(COMMON)
    __bss_end = .;
  } > ram
  /DISCARD/ : { *(.comment) *(.eh_frame*) }
}
