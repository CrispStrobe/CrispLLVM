/* CrispLLVM aarch64-console layout (Apache-2.0): Raspberry Pi 3/4/5 bare-metal
 * 64-bit ELF loaded at 0x80000 with 1 MiB RAM window and 16 KiB stack guard. */
OUTPUT_ARCH(aarch64)
ENTRY(_start)
MEMORY
{
    RAM (rwx) : ORIGIN = 0x00080000, LENGTH = 1024K
}
SECTIONS
{
    .text : {
        KEEP(*(.text.start))
        *(.text .text.*)
        *(.rodata .rodata.*)
        . = ALIGN(8);
    } > RAM
    .data : ALIGN(8) {
        *(.data .data.*)
        . = ALIGN(8);
    } > RAM
    .bss (NOLOAD) : ALIGN(8) {
        __bss_start = .;
        *(.bss .bss.*)
        *(COMMON)
        . = ALIGN(8);
        __bss_end = .;
    } > RAM
    __stack_top = ORIGIN(RAM) + LENGTH(RAM);
    ASSERT(__bss_end <= __stack_top - 0x4000, "program leaves less than 16 KiB of stack")
    /DISCARD/ : { *(.comment) *(.note.*) }
}
