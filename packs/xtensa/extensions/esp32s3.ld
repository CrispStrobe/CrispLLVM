/* Tier 2 ESP32-S3 (Xtensa LX7, windowed ABI) RAM-loaded simulator layout. */
ENTRY(_start)
MEMORY {
  IRAM (rx) : ORIGIN = 0x40370000, LENGTH = 320K
  DRAM (rw) : ORIGIN = 0x3fc88000, LENGTH = 316K
}
__stack_top = ORIGIN(DRAM) + LENGTH(DRAM) + 4K;
SECTIONS {
  .text : {
    *(.text.start)
    *(.literal .literal.*)
    *(.text .text.*)
  } > IRAM
  .data : { *(.data .data.*) *(.rodata .rodata.*) } > DRAM
  .bss (NOLOAD) : {
    . = ALIGN(4);
    __bss_start = .;
    *(.bss .bss.* COMMON)
    . = ALIGN(4);
    __bss_end = .;
  } > DRAM
}
