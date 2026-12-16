/* CrispLLVM stm32f413-console start-up (Apache-2.0, original): Cortex-M4
 * vector table for STM32F413 (SPIKE Prime, 16 system + 102 IRQs), .data copy,
 * .bss zero, main() -> bw_exit(), bw_fault with r0 = ipsr | 0x100. */
    .syntax unified
    .thumb

    .section .vectors, "a"
    .globl __vectors
__vectors:
    .word __stack_top
    .word Reset_Handler
    .rept 14
    .word Default_Handler
    .endr
    .rept 102
    .word Default_Handler
    .endr

    .text
    .thumb_func
    .globl Reset_Handler
    .type Reset_Handler, %function
Reset_Handler:
    ldr r0, =__data_start
    ldr r1, =__data_end
    ldr r2, =__data_load_start
1:  cmp r0, r1
    bhs 2f
    ldr r3, [r2], #4
    str r3, [r0], #4
    b 1b
2:  ldr r0, =__bss_start
    ldr r1, =__bss_end
    movs r2, #0
3:  cmp r0, r1
    bhs 4f
    str r2, [r0], #4
    b 3b
4:  bl main
    b bw_exit

    .thumb_func
    .globl Default_Handler
    .type Default_Handler, %function
Default_Handler:
    mrs r0, ipsr
    orr r0, r0, #0x100
    .globl bw_fault
bw_fault:
    b bw_fault
    .pool
