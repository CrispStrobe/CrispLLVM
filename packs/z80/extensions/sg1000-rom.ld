/* Sega SG-1000 32 KiB cartridge ROM (0x0000-0x7FFF) + 1 KiB RAM (0xC000-0xC3FF).
   TMS9918 VDP on ports 0xBE/0xBF, SN76489 PSG on port 0x7F. */
ENTRY(_start)
MEMORY {
  ROM (rx) : ORIGIN = 0x0000, LENGTH = 0x8000
  RAM (rw) : ORIGIN = 0xc000, LENGTH = 0x0380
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
