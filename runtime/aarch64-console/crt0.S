/* CrispLLVM aarch64-console start-up (Apache-2.0, original): Raspberry Pi
 * 64-bit bare-metal entry (0x80000). Parks secondary cores, sets SP, zeroes
 * .bss, calls main(), and exits via bw_exit(). */
    .section .text.start, "ax"
    .globl _start
_start:
    mrs x0, mpidr_el1
    and x0, x0, #3
    cbnz x0, 3f
    adrp x0, __stack_top
    add x0, x0, :lo12:__stack_top
    mov sp, x0
    adrp x1, __bss_start
    add x1, x1, :lo12:__bss_start
    adrp x2, __bss_end
    add x2, x2, :lo12:__bss_end
1:  cmp x1, x2
    b.hs 2f
    str xzr, [x1], #8
    b 1b
2:  bl main
    b bw_exit
3:  wfe
    b 3b
