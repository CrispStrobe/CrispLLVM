/* CrispLLVM rp2040-console I/O (Apache-2.0): RP2040 PL011 UART0 at 0x40034000. */
#include "bw_console.h"

#define REG32(addr) (*(volatile uint32_t *)(addr))
#define RESETS_RESET      REG32(0x4000C000u)
#define RESETS_RESET_DONE REG32(0x4000C008u)
#define UART0_DR          REG32(0x40034000u)
#define UART0_FR          REG32(0x40034018u)
#define UART0_IBRD        REG32(0x40034024u)
#define UART0_FBRD        REG32(0x40034028u)
#define UART0_LCR_H       REG32(0x4003402Cu)
#define UART0_CR          REG32(0x40034030u)

static uint8_t ready;

void bw_putc(char c) {
    if (!ready) {
        RESETS_RESET &= ~(1u << 22);                  /* Release UART0 reset */
        while (!(RESETS_RESET_DONE & (1u << 22))) {}
        UART0_CR = 0u;
        UART0_IBRD = 67u;                             /* 115200 baud @ 125 MHz */
        UART0_FBRD = 52u;
        UART0_LCR_H = (3u << 5) | (1u << 4);          /* 8N1 + FIFO */
        UART0_CR = (1u << 8) | (1u << 0);             /* TXE | UARTEN */
        ready = 1;
    }
    while (UART0_FR & (1u << 5)) {}                   /* TXFF */
    UART0_DR = (uint32_t)(uint8_t)c;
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
    if (ready) while (UART0_FR & (1u << 3)) {}        /* BUSY */
    register int r0 __asm__("r0") = code;
    __asm__ volatile(".globl bw_halt\nbw_halt:\nb bw_halt" : : "r"(r0));
    __builtin_unreachable();
}
