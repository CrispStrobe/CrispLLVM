/* Classic ESP32 simulator. The ELF loader places both segments directly in RAM.
   Keep the last 4 KiB of data RAM for the descending stack. */
ENTRY(_start)
MEMORY {
  IRAM (rx) : ORIGIN = 0x40080000, LENGTH = 128K
  DRAM (rw) : ORIGIN = 0x3ffb0000, LENGTH = 188K
}
__stack_top = ORIGIN(DRAM) + LENGTH(DRAM) + 4K;
SECTIONS {
  /* L32R reads an aligned word behind the instruction. */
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
