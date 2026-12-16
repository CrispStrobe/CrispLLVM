/* Commodore 64 (MOS 6510, open Pascuals-BASIC / KERNAL ROM).
   Loads at $080D right after the 12-byte BASIC `10 SYS 2061` stub at $0801.
   Reserves KERNAL/BASIC zero page ($90-$FF) and uses $02-$8F for LLVM-MOS ZP. */
MEMORY {
  zp  (rw)  : ORIGIN = 0x0002, LENGTH = 0x008e
  ram (rwx) : ORIGIN = 0x080d, LENGTH = 0x97f3
}

__rc0 = 0x0002;
PROVIDE(__stack = 0x9fff);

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
