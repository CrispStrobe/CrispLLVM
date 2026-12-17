/* MSX1 32 KiB cartridge ROM (Page 1 at 0x4000-0xBFFF, RAM at 0xC000-0xEFFF).
   Starts with the 16-byte MSX cartridge header ("AB" + init vector). */
ENTRY(_rom_header)
MEMORY {
  ROM (rx) : ORIGIN = 0x4000, LENGTH = 0x8000
  RAM (rw) : ORIGIN = 0xc000, LENGTH = 0x3000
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
