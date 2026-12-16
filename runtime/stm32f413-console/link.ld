/* CrispLLVM stm32f413-console layout (Apache-2.0): LEGO SPIKE Prime
 * (STM32F413), 1536 KiB flash at 0x08000000 and 320 KiB SRAM at 0x20000000. */
OUTPUT_ARCH(arm)
ENTRY(Reset_Handler)
MEMORY
{
    FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 1536K
    RAM   (rwx) : ORIGIN = 0x20000000, LENGTH = 320K
}
SECTIONS
{
    .text : {
        KEEP(*(.vectors))
        *(.text .text.*)
        *(.rodata .rodata.*)
        . = ALIGN(4);
    } > FLASH
    .ARM.exidx : { *(.ARM.exidx .ARM.exidx.*) } > FLASH
    .data : ALIGN(4) {
        __data_start = .;
        *(.data .data.*)
        . = ALIGN(4);
        __data_end = .;
    } > RAM AT > FLASH
    __data_load_start = LOADADDR(.data);
    .bss (NOLOAD) : ALIGN(4) {
        __bss_start = .;
        *(.bss .bss.*) *(COMMON)
        . = ALIGN(4);
        __bss_end = .;
    } > RAM
    __stack_top = ORIGIN(RAM) + LENGTH(RAM);
    ASSERT(__bss_end <= __stack_top - 0x1000, "program leaves less than 4 KiB of stack")
    /DISCARD/ : { *(.comment) *(.note.*) *(.ARM.attributes) }
}
