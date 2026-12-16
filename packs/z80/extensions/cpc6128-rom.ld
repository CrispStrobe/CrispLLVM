/* Amstrad CPC 6128 16 KiB upper ROM slot (slots 0-7 at &C000-&FFFF).
   Scratch workspace uses a small reserved window below HIMEM (&A000-&A7FF). */
ENTRY(_rom_header)
MEMORY {
  ROM (rx) : ORIGIN = 0xc000, LENGTH = 0x4000
  RAM (rw) : ORIGIN = 0xa000, LENGTH = 0x0800
}
SECTIONS {
  .text : { KEEP(*(.rom_header)) *(.text .text.*) } > ROM
  .rodata : { *(.rodata .rodata.*) } > ROM
  .data : { *(.data .data.*) } > RAM AT> ROM
  .bss (NOLOAD) : { *(.bss .bss.*) *(COMMON) } > RAM
  __data_load = LOADADDR(.data);
  __data_start = ADDR(.data);
  __data_size = SIZEOF(.data);
  __bss_start = ADDR(.bss);
  __bss_size = SIZEOF(.bss);
  /DISCARD/ : { *(.comment) *(.eh_frame*) }
}
