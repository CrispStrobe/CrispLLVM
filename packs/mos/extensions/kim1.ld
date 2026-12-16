/* MOS KIM-1 stock 1 KiB RAM ($0200-$03FF).
   Preserves 6530 RRIOT monitor zero page ($EF-$FF, incl. 7-seg display $F9-$FB). */
MEMORY {
  zp  (rw)  : ORIGIN = 0x0000, LENGTH = 0x00ee
  ram (rwx) : ORIGIN = 0x0200, LENGTH = 0x0200
}

__rc0 = 0x0000;
PROVIDE(__stack = 0x03ff);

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
