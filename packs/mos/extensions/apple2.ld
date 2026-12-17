/* Apple II (NMOS 6502 + Monitor ROM).
   Uses safe zero-page window $60-$7F (32 bytes for __rc0..__rc31) and loads at $0803. */
MEMORY {
  zp  (rw)  : ORIGIN = 0x0060, LENGTH = 0x0020
  ram (rwx) : ORIGIN = 0x0803, LENGTH = 0x8dfd
}

__rc0  = 0x0060; __rc1  = 0x0061; __rc2  = 0x0062; __rc3  = 0x0063;
__rc4  = 0x0064; __rc5  = 0x0065; __rc6  = 0x0066; __rc7  = 0x0067;
__rc8  = 0x0068; __rc9  = 0x0069; __rc10 = 0x006a; __rc11 = 0x006b;
__rc12 = 0x006c; __rc13 = 0x006d; __rc14 = 0x006e; __rc15 = 0x006f;
__rc16 = 0x0070; __rc17 = 0x0071; __rc18 = 0x0072; __rc19 = 0x0073;
__rc20 = 0x0074; __rc21 = 0x0075; __rc22 = 0x0076; __rc23 = 0x0077;
__rc24 = 0x0078; __rc25 = 0x0079; __rc26 = 0x007a; __rc27 = 0x007b;
__rc28 = 0x007c; __rc29 = 0x007d; __rc30 = 0x007e; __rc31 = 0x007f;
PROVIDE(__stack = 0x95ff);

SECTIONS {
  .zp.regs (NOLOAD) : { . += 32; } > zp
  .zp.bss (NOLOAD) : { *(.zp.bss .zp.bss.*) } > zp
  .text : {
    KEEP(*(.text._start))
    *(.text .text.*)
  } > ram
  .rodata : { *(.rodata .rodata.*) } > ram
  .data   : { *(.data .data.*) } > ram
  .bss (NOLOAD) : {
    __bss_start = .;
    *(.bss .bss.*)
    *(COMMON)
    __bss_end = .;
  } > ram
  /DISCARD/ : { *(.comment) *(.eh_frame*) }
}
