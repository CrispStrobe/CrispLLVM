/* CrispLLVM esp32c3-console start-up (Apache-2.0, original): ESP32-C3 RV32IMC
 * RAM-loaded simulator entry. Sets gp/sp, zeroes .bss, calls main(), and exits
 * through bw_exit(). */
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
2:  call    main
    tail    bw_exit
