/* CrispLLVM riscv32-console start-up (Apache-2.0). Matches Brickwright's RV32
 * console runner: flat RAM from 0, M-mode, Linux-style ecall (a7=64 write,
 * a7=93 exit). Sets gp and sp, zeroes .bss, calls main(0, 0), exits with its
 * return value. .data is loaded in place (the image is RAM), so no copy. */
    .section .text.start, "ax"
    .globl _start
_start:
    .option push
    .option norelax
    la      gp, __global_pointer$
    .option pop
    la      sp, __stack_top
    la      t0, __bss_start
    la      t1, __bss_end
1:  bgeu    t0, t1, 2f
    sw      zero, 0(t0)
    addi    t0, t0, 4
    j       1b
2:  li      a0, 0
    li      a1, 0
    call    main
    li      a7, 93
    ecall
3:  j       3b
