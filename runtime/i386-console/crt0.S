/* CrispLLVM i386-console start-up (Apache-2.0, original): 32-bit protected-mode
 * x86 entry at 0x00100000. Sets ESP, zeroes .bss, calls main(), and exits via
 * bw_exit() with return value in EAX. True 16-bit 8086 uses ACK dos86 instead. */
    .code32
    .section .text.start, "ax"
    .globl _start
_start:
    movl $__stack_top, %esp
    cld
    movl $__bss_start, %edi
    movl $__bss_end, %ecx
    subl %edi, %ecx
    xorl %eax, %eax
    rep stosb
    call main
    pushl %eax
    call bw_exit
1:  cli
    hlt
    jmp 1b
