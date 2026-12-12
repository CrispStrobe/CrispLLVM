/* CP/M 2.2, 64K BIOS. Leave the CCP at $e400 intact and reserve a
   1 KiB stack plus a 256-byte guard immediately below it. */
ENTRY(_start)
MEMORY {
  TPA (rwx) : ORIGIN = 0x0100, LENGTH = 0xde00
}
SECTIONS {
  .text : { KEEP(*(.entry)) *(.text .text.*) } > TPA
  .rodata : { *(.rodata .rodata.*) } > TPA
  .data : { *(.data .data.*) } > TPA
  /* CCP loads whole 128-byte records. Keep BSS clear of the final record. */
  .bss (NOLOAD) : ALIGN(128) { *(.bss .bss.*) *(COMMON) } > TPA
  __bss_start = ADDR(.bss);
  __bss_size = SIZEOF(.bss);
  /DISCARD/ : { *(.comment) *(.eh_frame*) }
}
