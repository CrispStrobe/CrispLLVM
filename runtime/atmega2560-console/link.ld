/* CrispLLVM atmega2560-console layout (Apache-2.0): Arduino Mega 2560, 256 KiB
 * flash from 0 with the 57-entry vector table first; 8 KiB SRAM at
 * 0x200..0x21FF, .rodata/.data loaded from flash by crt0, stack at top. */
OUTPUT_ARCH(avr:6)
ENTRY(__vectors)
MEMORY
{
    FLASH (rx)  : ORIGIN = 0, LENGTH = 256K
    RAM   (rw!x): ORIGIN = 0x800200, LENGTH = 8K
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
    __stack = 0x8021FF;
    ASSERT(__bss_end <= 0x802000, "program leaves less than 512 bytes of stack")
}
