/* CrispLLVM i386-console layout (Apache-2.0): 32-bit protected-mode x86 ELF
 * loaded at 0x00100000 with 1 MiB RAM window and 16 KiB stack guard. */
OUTPUT_ARCH(i386)
ENTRY(_start)
MEMORY
{
    RAM (rwx) : ORIGIN = 0x00100000, LENGTH = 1024K
}
SECTIONS
{
    .text : {
        KEEP(*(.text.start))
        *(.text .text.*)
        *(.rodata .rodata.*)
        . = ALIGN(4);
    } > RAM
    .data : ALIGN(4) {
        *(.data .data.*)
        . = ALIGN(4);
    } > RAM
    .bss (NOLOAD) : ALIGN(4) {
        __bss_start = .;
        *(.bss .bss.*)
        *(COMMON)
        . = ALIGN(4);
        __bss_end = .;
    } > RAM
    __stack_top = ORIGIN(RAM) + LENGTH(RAM);
    ASSERT(__bss_end <= __stack_top - 0x4000, "program leaves less than 16 KiB of stack")
    /DISCARD/ : { *(.comment) *(.note.*) }
}
