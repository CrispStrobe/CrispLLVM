/* CrispLLVM atmega2560-console start-up (Apache-2.0, original): the 57-entry
 * ATmega2560 vector table, RAMPZ/EIND cleared, stack at top of 8 KiB SRAM,
 * .data copied from flash, .bss zeroed, main() called, exit via bw_exit(). */
    .section .vectors, "ax"
    .globl __vectors
__vectors:
    jmp __start
    .rept 56
    jmp __bad_interrupt
    .endr

    .text
    .globl __bad_interrupt
__bad_interrupt:
    jmp __vectors

    .globl __start
__start:
    clr r1
    out 0x3f, r1                /* SREG = 0 */
    out 0x3b, r1                /* RAMPZ = 0 */
    out 0x3c, r1                /* EIND = 0 */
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
4:  call main
    jmp bw_exit                 /* r25:r24 = main's return value */
