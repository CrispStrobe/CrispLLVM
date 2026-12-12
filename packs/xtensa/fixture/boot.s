.section .text.start,"ax",@progbits
.global _start
.global bw_halt
.p2align 2
.Lbegin:
    .long __bss_start
.Lend:
    .long __bss_end
.Lstack:
    .long __stack_top
_start:
    l32r a1, .Lstack
    l32r a2, .Lbegin
    l32r a3, .Lend
    movi a4, 0
.Lclear:
    beq a2, a3, .Lrun
    s32i a4, a2, 0
    addi a2, a2, 4
    j .Lclear
.p2align 2
.Lrun:
    call8 main
bw_halt:
    j bw_halt
