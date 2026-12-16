/* CrispLLVM esp32c3-console layout (Apache-2.0): ESP32-C3 RV32IMC, 384 KiB
 * SRAM window at 0x40380000..0x403DFFFF for RAM-loaded simulator execution. */
OUTPUT_ARCH(riscv)
ENTRY(_start)
MEMORY
{
    RAM (rwx) : ORIGIN = 0x40380000, LENGTH = 384K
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
        __global_pointer$ = . + 0x800;
        *(.sdata .sdata.*)
        *(.data .data.*)
        . = ALIGN(4);
    } > RAM
    .bss (NOLOAD) : ALIGN(4) {
        __bss_start = .;
        *(.sbss .sbss.*)
        *(.bss .bss.*)
        *(COMMON)
        . = ALIGN(4);
        __bss_end = .;
    } > RAM
    __stack_top = ORIGIN(RAM) + LENGTH(RAM);
    ASSERT(__bss_end <= __stack_top - 0x2000, "program leaves less than 8 KiB of stack")
    /DISCARD/ : { *(.comment) *(.note.*) *(.riscv.attributes) }
}
