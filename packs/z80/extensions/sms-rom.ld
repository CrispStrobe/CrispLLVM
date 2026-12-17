/* Sega Master System 32 KiB cartridge ROM (0x0000-0x7FEF, leaving 0x7FF0-0x7FFF
   for the 16-byte "TMR SEGA" header + checksum) and 8 KiB RAM (0xC000-0xDFFF). */
ENTRY(_start)
MEMORY {
  ROM (rx) : ORIGIN = 0x0000, LENGTH = 0x7ff0
  RAM (rw) : ORIGIN = 0xc000, LENGTH = 0x1e00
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
