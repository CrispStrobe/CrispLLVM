/* CrispLLVM attiny85-console layout (Apache-2.0): ATtiny85, 8 KiB flash from 0
 * with 15-entry rjmp vectors first; 512 B SRAM at 0x60..0x25F, stack at top. */
OUTPUT_ARCH(avr:25)
ENTRY(__vectors)
MEMORY
{
    FLASH (rx)  : ORIGIN = 0, LENGTH = 8K
    RAM   (rw!x): ORIGIN = 0x800060, LENGTH = 512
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
    __stack = 0x80025F;
    ASSERT(__bss_end <= 0x800220, "program leaves less than 64 bytes of stack")
}
