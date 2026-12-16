/* Tier 2 ESP8266 (Xtensa LX106, call0 ABI) RAM-loaded simulator layout. */
ENTRY(_start)
MEMORY {
  IRAM (rx) : ORIGIN = 0x40100000, LENGTH = 32K
  DRAM (rw) : ORIGIN = 0x3ffe8000, LENGTH = 76K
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
