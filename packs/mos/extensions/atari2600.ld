/* Atari 2600 (MOS 6507 / NMOS 6502): 4 KiB cartridge ROM ($F000-$FFFF) and
   128 bytes of RIOT zero-page RAM ($0080-$00FF).
   __rc0..__rc31 occupy $80-$9F; .data/.bss + soft stack occupy $A0-$DF;
   hardware stack grows down from $FF ($E0-$FF). */
MEMORY {
  riot (rw) : ORIGIN = 0x0080, LENGTH = 0x0060
  rom  (rx) : ORIGIN = 0xf000, LENGTH = 0x0ffa
  vec  (rx) : ORIGIN = 0xfffa, LENGTH = 0x0006
}

__rc0  = 0x0080; __rc1  = 0x0081; __rc2  = 0x0082; __rc3  = 0x0083;
__rc4  = 0x0084; __rc5  = 0x0085; __rc6  = 0x0086; __rc7  = 0x0087;
__rc8  = 0x0088; __rc9  = 0x0089; __rc10 = 0x008a; __rc11 = 0x008b;
__rc12 = 0x008c; __rc13 = 0x008d; __rc14 = 0x008e; __rc15 = 0x008f;
__rc16 = 0x0090; __rc17 = 0x0091; __rc18 = 0x0092; __rc19 = 0x0093;
__rc20 = 0x0094; __rc21 = 0x0095; __rc22 = 0x0096; __rc23 = 0x0097;
__rc24 = 0x0098; __rc25 = 0x0099; __rc26 = 0x009a; __rc27 = 0x009b;
__rc28 = 0x009c; __rc29 = 0x009d; __rc30 = 0x009e; __rc31 = 0x009f;
PROVIDE(__stack = 0x00df);

SECTIONS {
  .zp.regs (NOLOAD) : { . += 32; } > riot
  .text : {
    KEEP(*(.text._start))
    *(.text .text.*)
  } > rom
  .rodata : { *(.rodata .rodata.*) } > rom
  .data : {
    __data_start = .;
    *(.data .data.*)
    __data_end = .;
  } > riot AT> rom
  __data_load = LOADADDR(.data);
  __data_size = SIZEOF(.data);
  .bss (NOLOAD) : {
    __bss_start = .;
    *(.zp.bss .zp.bss.*)
    *(.bss .bss.*)
    *(COMMON)
    __bss_end = .;
  } > riot
  __bss_size = SIZEOF(.bss);
  .vectors : { KEEP(*(.vectors)) } > vec
  /DISCARD/ : { *(.comment) *(.eh_frame*) }
}
