/* ZX Spectrum 48K/128K RAM executable (.tap CODE block loaded at $8000).
   Placed in uncontended RAM ($8000-$FAFF) with stack below $FB00. */
ENTRY(_start)
MEMORY {
  RAM (rwx) : ORIGIN = 0x8000, LENGTH = 0x7b00
}
SECTIONS {
  .text : { KEEP(*(.entry)) *(.text .text.*) } > RAM
  .rodata : { *(.rodata .rodata.*) } > RAM
  .data : { *(.data .data.*) } > RAM
  .bss (NOLOAD) : { *(.bss .bss.*) *(COMMON) } > RAM
  __bss_start = ADDR(.bss);
  __bss_size = SIZEOF(.bss);
  /DISCARD/ : { *(.comment) *(.eh_frame*) }
}
