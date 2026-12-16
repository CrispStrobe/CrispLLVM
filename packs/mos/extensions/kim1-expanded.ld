/* MOS KIM-1 with 8 KiB expanded RAM ($2000-$3FFF).
   Preserves 6530 RRIOT monitor zero page ($EF-$FF, incl. 7-seg display $F9-$FB). */
MEMORY {
  zp  (rw)  : ORIGIN = 0x0000, LENGTH = 0x00ee
  ram (rwx) : ORIGIN = 0x2000, LENGTH = 0x2000
}

__rc0 = 0x0000;
PROVIDE(__stack = 0x3fff);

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
