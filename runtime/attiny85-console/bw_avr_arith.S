/* CrispLLVM AVR 16-bit and 32-bit arithmetic helpers for no-MUL AVR cores (ATtiny85 / avr25).
 * Original code (Apache-2.0).
 * Clang's AVR backend calls these with libgcc's special convention:
 *   __mulhi3:     r25:r24 = r25:r24 * r23:r22
 *   __mulsi3:     r25:r22 = r25:r22 * r21:r18
 *   __udivmodsi4: quotient r21:r18, remainder r25:r22 = r25:r22 / r21:r18
 *   __divmodsi4:  the same, signed (C semantics: truncation, remainder has the
 *                 dividend's sign)
 * Every register other than those outputs is preserved (and r1 stays zero). */
    .text
    .globl __mulhi3
    .type __mulhi3, @function
__mulhi3:
    push r17
    push r22
    push r23
    push r26
    push r27
    clr r26
    clr r27
    ldi r17, 16
1:  lsr r23
    ror r22
    brcc 2f
    add r26, r24
    adc r27, r25
2:  lsl r24
    rol r25
    dec r17
    brne 1b
    movw r24, r26
    pop r27
    pop r26
    pop r23
    pop r22
    pop r17
    ret
    .size __mulhi3, .-__mulhi3

    .globl __mulsi3
    .type __mulsi3, @function
__mulsi3:
    push r16
    push r17
    push r18
    push r19
    push r20
    push r21
    push r26
    push r27
    push r30
    push r31
    clr r26                 /* accumulator r31:r30:r27:r26 = 0 */
    clr r27
    clr r30
    clr r31
    ldi r17, 32
1:  lsr r21                 /* shift multiplier r21:r18 right by 1 */
    ror r20
    ror r19
    ror r18
    brcc 2f
    add r26, r22            /* acc += multiplicand r25:r22 */
    adc r27, r23
    adc r30, r24
    adc r31, r25
2:  lsl r22                 /* multiplicand <<= 1 */
    rol r23
    rol r24
    rol r25
    dec r17
    brne 1b
    movw r22, r26           /* result -> r25:r22 */
    movw r24, r30
    pop r31
    pop r30
    pop r27
    pop r26
    pop r21
    pop r20
    pop r19
    pop r18
    pop r17
    pop r16
    ret
    .size __mulsi3, .-__mulsi3

    .globl __udivmodsi4
    .type __udivmodsi4, @function
__udivmodsi4:
    push r17
    push r26
    push r27
    push r30
    push r31
    clr r26                 /* remainder r31:r30:r27:r26 = 0 */
    clr r27
    movw r30, r26
    ldi r17, 33
    rjmp 2f
1:  rol r26                 /* remainder = remainder << 1 | next dividend bit */
    rol r27
    rol r30
    rol r31
    cp r26, r18
    cpc r27, r19
    cpc r30, r20
    cpc r31, r21
    brcs 2f                 /* remainder < divisor: quotient bit 0 (carry set) */
    sub r26, r18
    sbc r27, r19
    sbc r30, r20
    sbc r31, r21            /* carry clear: quotient bit 1 */
2:  rol r22                 /* shift the (inverted) quotient bit in */
    rol r23
    rol r24
    rol r25
    dec r17
    brne 1b
    com r22                 /* quotient bits were collected inverted */
    com r23
    com r24
    com r25
    movw r18, r22           /* quotient -> r21:r18 */
    movw r20, r24
    movw r22, r26           /* remainder -> r25:r22 */
    movw r24, r30
    pop r31
    pop r30
    pop r27
    pop r26
    pop r17
    ret
    .size __udivmodsi4, .-__udivmodsi4

    .globl __divmodsi4
    .type __divmodsi4, @function
__divmodsi4:
    push r16
    push r0
    in r0, 0x3f             /* keep SREG's T bit for the caller */
    push r0
    mov r16, r25
    eor r16, r21            /* bit 7: quotient sign */
    bst r25, 7              /* T: remainder sign (the dividend's) */
    sbrs r25, 7
    rjmp 1f
    com r25                 /* dividend = -dividend */
    com r24
    com r23
    neg r22
    sbci r23, 0xff
    sbci r24, 0xff
    sbci r25, 0xff
1:  sbrs r21, 7
    rjmp 2f
    com r21                 /* divisor = -divisor */
    com r20
    com r19
    neg r18
    sbci r19, 0xff
    sbci r20, 0xff
    sbci r21, 0xff
2:  rcall __udivmodsi4
    sbrs r16, 7
    rjmp 3f
    com r21                 /* quotient = -quotient */
    com r20
    com r19
    neg r18
    sbci r19, 0xff
    sbci r20, 0xff
    sbci r21, 0xff
3:  brtc 4f
    com r25                 /* remainder = -remainder */
    com r24
    com r23
    neg r22
    sbci r23, 0xff
    sbci r24, 0xff
    sbci r25, 0xff
4:  pop r0
    out 0x3f, r0
    pop r0
    pop r16
    ret
    .size __divmodsi4, .-__divmodsi4
