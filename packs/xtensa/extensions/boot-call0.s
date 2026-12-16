/* Tier 2 ESP8266 (Xtensa LX106, call0 ABI) start-up (Apache-2.0, original).
   LX106 has no windowed register file; calls main() via call0. */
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
    call0 main
bw_halt:
    j bw_halt
