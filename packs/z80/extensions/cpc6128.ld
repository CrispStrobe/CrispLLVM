/* Amstrad CPC 6128 RAM executable (open-cpc-firmware / standard 6128 map).
   Leaves HIMEM (&AB7F), host block (&B580), and high kernel jumpblock (&B900) intact. */
ENTRY(_start)
MEMORY {
  RAM (rwx) : ORIGIN = 0x4000, LENGTH = 0x6700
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
