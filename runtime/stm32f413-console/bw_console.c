/* CrispLLVM stm32f413-console I/O (Apache-2.0): STM32F413 USART1 at 0x40011000. */
#include "bw_console.h"

#define REG32(addr) (*(volatile uint32_t *)(addr))
#define RCC_APB2ENR REG32(0x40023844u)
#define USART1_SR   REG32(0x40011000u)
#define USART1_DR   REG32(0x40011004u)
#define USART1_BRR  REG32(0x40011008u)
#define USART1_CR1  REG32(0x4001100Cu)

static uint8_t ready;

void bw_putc(char c) {
    if (!ready) {
        RCC_APB2ENR |= (1u << 4);          /* USART1EN */
        USART1_BRR = 139u;                 /* 115200 baud @ 16 MHz HSI */
        USART1_CR1 = (1u << 13) | (1u << 3); /* UE | TE */
        ready = 1;
    }
    while (!(USART1_SR & (1u << 7))) {}    /* TXE */
    USART1_DR = (uint32_t)(uint8_t)c;
}

void bw_puts(const char *s) { while (*s) bw_putc(*s++); }

static void put_u64(uint64_t v) {
    char buf[21];
    int i = sizeof buf;
    buf[--i] = 0;
    do { buf[--i] = (char)('0' + v % 10); v /= 10; } while (v);
    bw_puts(&buf[i]);
}

void bw_put_i64(int64_t v) {
    if (v < 0) { bw_putc('-'); put_u64((uint64_t)0 - (uint64_t)v); }
    else put_u64((uint64_t)v);
}

void bw_put_i32(int32_t v) { bw_put_i64(v); }

void bw_put_hex(uint32_t v) {
    static const char digits[] = "0123456789abcdef";
    bw_puts("0x");
    for (int i = 0; i < 8; i++) bw_putc(digits[(v >> (28 - 4 * i)) & 15]);
}

_Noreturn void bw_exit(int code) {
    if (ready) while (!(USART1_SR & (1u << 6))) {} /* TC */
    register int r0 __asm__("r0") = code;
    __asm__ volatile(".globl bw_halt\nbw_halt:\nb bw_halt" : : "r"(r0));
    __builtin_unreachable();
}
