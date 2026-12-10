/* CrispLLVM riscv32-console layout (Apache-2.0): code at 0x1000 like the
 * existing console routes; data follows code; the stack grows down from
 * 0x80000, inside the 4 MiB and 8 MiB machines the console runner uses. */
OUTPUT_ARCH(riscv)
ENTRY(_start)
MEMORY { RAM (rwx) : ORIGIN = 0x1000, LENGTH = 0x7F000 }
SECTIONS
{
    .text : { KEEP(*(.text.start)) *(.text .text.*) } > RAM
    .rodata : ALIGN(4) { *(.rodata .rodata.* .srodata .srodata.*) } > RAM
    .data : ALIGN(4) {
        __data_start = .;
        *(.sdata .sdata.*) *(.data .data.*)
    } > RAM
    __global_pointer$ = __data_start + 0x800;
    .bss (NOLOAD) : ALIGN(4) {
        __bss_start = .;
        *(.sbss .sbss.*) *(.bss .bss.*) *(COMMON)
        . = ALIGN(4);
        __bss_end = .;
    } > RAM
    __stack_top = ORIGIN(RAM) + LENGTH(RAM);
    ASSERT(__bss_end <= __stack_top - 0x10000, "program leaves less than 64 KiB of stack")
    /DISCARD/ : { *(.comment) *(.note.*) }
}
