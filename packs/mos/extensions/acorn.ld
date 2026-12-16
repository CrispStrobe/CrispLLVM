/* Acorn Electron / BBC Micro (NMOS 6502 / 65C02 + Acorn MOS).
   Uses Acorn MOS user zero-page ($70-$8F = 32 bytes for __rc0..__rc31) and
   loads at $1900 below MODE 6 screen ($6000). */
MEMORY {
  zp  (rw)  : ORIGIN = 0x0070, LENGTH = 0x0020
  ram (rwx) : ORIGIN = 0x1900, LENGTH = 0x4700
}

__rc0  = 0x0070; __rc1  = 0x0071; __rc2  = 0x0072; __rc3  = 0x0073;
__rc4  = 0x0074; __rc5  = 0x0075; __rc6  = 0x0076; __rc7  = 0x0077;
__rc8  = 0x0078; __rc9  = 0x0079; __rc10 = 0x007a; __rc11 = 0x007b;
__rc12 = 0x007c; __rc13 = 0x007d; __rc14 = 0x007e; __rc15 = 0x007f;
__rc16 = 0x0080; __rc17 = 0x0081; __rc18 = 0x0082; __rc19 = 0x0083;
__rc20 = 0x0084; __rc21 = 0x0085; __rc22 = 0x0086; __rc23 = 0x0087;
__rc24 = 0x0088; __rc25 = 0x0089; __rc26 = 0x008a; __rc27 = 0x008b;
__rc28 = 0x008c; __rc29 = 0x008d; __rc30 = 0x008e; __rc31 = 0x008f;
PROVIDE(__stack = 0x5fff);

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
