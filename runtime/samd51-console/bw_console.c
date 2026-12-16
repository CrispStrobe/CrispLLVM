/* CrispLLVM samd51-console I/O (Apache-2.0): SAMD51 SERCOM0 USART at 0x40003000. */
#include "bw_console.h"

#define REG8(addr)  (*(volatile uint8_t *)(addr))
#define REG16(addr) (*(volatile uint16_t *)(addr))
#define REG32(addr) (*(volatile uint32_t *)(addr))
#define SERCOM0_CTRLA   REG32(0x40003000u)
#define SERCOM0_CTRLB   REG32(0x40003004u)
#define SERCOM0_BAUD    REG16(0x4000300Cu)
#define SERCOM0_INTFLAG REG8(0x40003018u)
#define SERCOM0_SYNCBSY REG32(0x4000301Cu)
#define SERCOM0_DATA    REG16(0x40003028u)

static uint8_t ready;

void bw_putc(char c) {
    if (!ready) {
        SERCOM0_CTRLA = (1u << 2);                    /* MODE = USART internal clock */
        SERCOM0_CTRLB = (1u << 16);                   /* TXEN */
        SERCOM0_BAUD = 63019u;                        /* 115200 baud @ 48 MHz */
        SERCOM0_CTRLA |= (1u << 1);                   /* ENABLE */
        while (SERCOM0_SYNCBSY) {}
        ready = 1;
    }
    while (!(SERCOM0_INTFLAG & 0x01u)) {}             /* DRE */
    SERCOM0_DATA = (uint16_t)(uint8_t)c;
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
    if (ready) while (!(SERCOM0_INTFLAG & 0x02u)) {}  /* TXC */
    register int r0 __asm__("r0") = code;
    __asm__ volatile(".globl bw_halt\nbw_halt:\nb bw_halt" : : "r"(r0));
    __builtin_unreachable();
}
