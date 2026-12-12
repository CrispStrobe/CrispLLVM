/* Brickwright z80-pd-bench. Reserve the top 1 KiB and a 256-byte guard. */
ENTRY(_start)
MEMORY {
  ROM (rx) : ORIGIN = 0, LENGTH = 0x8000
  RAM (rw) : ORIGIN = 0x8000, LENGTH = 0x7b00
}
SECTIONS {
  .text : { KEEP(*(.reset)) *(.text .text.*) } > ROM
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
