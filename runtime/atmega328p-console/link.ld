/* CrispLLVM atmega328p-console layout (Apache-2.0): 32 KiB flash from 0 with
 * the vectors first; .rodata and .data live in SRAM (0x100..0x8FF), loaded from
 * flash by crt0; the stack starts at the top of SRAM. */
OUTPUT_ARCH(avr:5)
ENTRY(__vectors)
MEMORY
{
    FLASH (rx)  : ORIGIN = 0, LENGTH = 32K
    RAM   (rw!x): ORIGIN = 0x800100, LENGTH = 2K
}
SECTIONS
{
    .text : { KEEP(*(.vectors)) *(.text .text.*) *(.progmem*) . = ALIGN(2); } > FLASH
    .data : {
        __data_start = .;
        *(.rodata .rodata.*) *(.data .data.*)
        . = ALIGN(2);
        __data_end = .;
    } > RAM AT > FLASH
    __data_load_start = LOADADDR(.data);
    .bss (NOLOAD) : { __bss_start = .; *(.bss .bss.*) *(COMMON) __bss_end = .; } > RAM
    __stack = 0x8008FF;
    ASSERT(__bss_end <= 0x800800, "program leaves less than 256 bytes of stack")
}
