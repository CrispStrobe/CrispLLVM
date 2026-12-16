/* CrispLLVM attiny85-console start-up (Apache-2.0, original): 15-entry
 * ATtiny85 vector table using rjmp (avr25 has no jmp/call), stack at top of
 * 512 B SRAM, .data copied from flash, .bss zeroed, main() called via rcall. */
    .section .vectors, "ax"
    .globl __vectors
__vectors:
    rjmp __start
    .rept 14
    rjmp __bad_interrupt
    .endr

    .text
    .globl __bad_interrupt
__bad_interrupt:
    rjmp __vectors

    .globl __start
__start:
    clr r1
    out 0x3f, r1                /* SREG = 0 */
    ldi r28, lo8(__stack)
    ldi r29, hi8(__stack)
    out 0x3e, r29               /* SPH */
    out 0x3d, r28               /* SPL */
    ldi r26, lo8(__data_start)
    ldi r27, hi8(__data_start)
    ldi r30, lo8(__data_load_start)
    ldi r31, hi8(__data_load_start)
    ldi r17, hi8(__data_end)
1:  cpi r26, lo8(__data_end)
    cpc r27, r17
    breq 2f
    lpm r0, Z+
    st X+, r0
    rjmp 1b
2:  ldi r26, lo8(__bss_start)
    ldi r27, hi8(__bss_start)
    ldi r17, hi8(__bss_end)
3:  cpi r26, lo8(__bss_end)
    cpc r27, r17
    breq 4f
    st X+, r1
    rjmp 3b
4:  rcall main
    rjmp bw_exit                /* r25:r24 = main's return value */
