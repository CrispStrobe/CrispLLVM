/* Commodore 64 (MOS 6510, open Pascuals-BASIC / KERNAL ROM).
   Loads at $080D right after the 12-byte BASIC `10 SYS 2061` stub at $0801.
   Reserves KERNAL/BASIC zero page ($90-$FF) and uses $02-$8F for LLVM-MOS ZP. */
MEMORY {
  zp  (rw)  : ORIGIN = 0x0002, LENGTH = 0x008e
  ram (rwx) : ORIGIN = 0x080d, LENGTH = 0x97f3
}

__rc0  = 0x0002; __rc1  = 0x0003; __rc2  = 0x0004; __rc3  = 0x0005;
__rc4  = 0x0006; __rc5  = 0x0007; __rc6  = 0x0008; __rc7  = 0x0009;
__rc8  = 0x000a; __rc9  = 0x000b; __rc10 = 0x000c; __rc11 = 0x000d;
__rc12 = 0x000e; __rc13 = 0x000f; __rc14 = 0x0010; __rc15 = 0x0011;
__rc16 = 0x0012; __rc17 = 0x0013; __rc18 = 0x0014; __rc19 = 0x0015;
__rc20 = 0x0016; __rc21 = 0x0017; __rc22 = 0x0018; __rc23 = 0x0019;
__rc24 = 0x001a; __rc25 = 0x001b; __rc26 = 0x001c; __rc27 = 0x001d;
__rc28 = 0x001e; __rc29 = 0x001f; __rc30 = 0x0020; __rc31 = 0x0021;
PROVIDE(__stack = 0x9fff);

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
