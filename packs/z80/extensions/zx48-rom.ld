/* ZX Spectrum 48K standalone reset ROM (matches Brickwright zx48 simulator).
   16 KiB ROM at $0000-$3FFF, ULA video at $4000-$5AFF, RAM at $5B00-$FAFF. */
ENTRY(_start)
MEMORY {
  ROM (rx) : ORIGIN = 0x0000, LENGTH = 0x4000
  RAM (rw) : ORIGIN = 0x5b00, LENGTH = 0xa000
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
