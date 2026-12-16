/* MOS KIM-1 with 8 KiB expanded RAM ($2000-$3FFF).
   Preserves 6530 RRIOT monitor zero page ($EF-$FF, incl. 7-seg display $F9-$FB). */
MEMORY {
  zp  (rw)  : ORIGIN = 0x0000, LENGTH = 0x00ee
  ram (rwx) : ORIGIN = 0x2000, LENGTH = 0x2000
}

__rc0  = 0x0000; __rc1  = 0x0001; __rc2  = 0x0002; __rc3  = 0x0003;
__rc4  = 0x0004; __rc5  = 0x0005; __rc6  = 0x0006; __rc7  = 0x0007;
__rc8  = 0x0008; __rc9  = 0x0009; __rc10 = 0x000a; __rc11 = 0x000b;
__rc12 = 0x000c; __rc13 = 0x000d; __rc14 = 0x000e; __rc15 = 0x000f;
__rc16 = 0x0010; __rc17 = 0x0011; __rc18 = 0x0012; __rc19 = 0x0013;
__rc20 = 0x0014; __rc21 = 0x0015; __rc22 = 0x0016; __rc23 = 0x0017;
__rc24 = 0x0018; __rc25 = 0x0019; __rc26 = 0x001a; __rc27 = 0x001b;
__rc28 = 0x001c; __rc29 = 0x001d; __rc30 = 0x001e; __rc31 = 0x001f;
PROVIDE(__stack = 0x3fff);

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
