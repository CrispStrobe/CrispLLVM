/* CrispLLVM samd51-console I/O (Apache-2.0): SAMD51 SERCOM1 USART at 0x40003400
 * (PyBadge / Metro M4 Feather UART on PA16/PA17; MCLK.APBAMASK bit 13,
 * GCLK.PCHCTRL[8] = SERCOM1_CORE). */
#include "bw_console.h"

#define REG8(addr)  (*(volatile uint8_t *)(addr))
#define REG16(addr) (*(volatile uint16_t *)(addr))
#define REG32(addr) (*(volatile uint32_t *)(addr))
#define MCLK_APBAMASK    REG32(0x40000814u)
#define GCLK_PCHCTRL8    REG32(0x40001CA0u)
#define SERCOM1_CTRLA    REG32(0x40003400u)
#define SERCOM1_CTRLB    REG32(0x40003404u)
#define SERCOM1_BAUD     REG16(0x4000340Cu)
#define SERCOM1_INTFLAG  REG8(0x40003418u)
#define SERCOM1_SYNCBSY  REG32(0x4000341Cu)
#define SERCOM1_DATA     REG16(0x40003428u)

static uint8_t ready;

void bw_putc(char c) {
    if (!ready) {
        MCLK_APBAMASK |= (1u << 13);                  /* SERCOM1_ APB clock */
        GCLK_PCHCTRL8 = (1u << 6);                    /* CHEN | GEN_GCLK0 */
        SERCOM1_CTRLA = (1u << 2);                    /* MODE = USART internal clock */
        SERCOM1_CTRLB = (1u << 16);                   /* TXEN */
        SERCOM1_BAUD = 63019u;                        /* 115200 baud @ 48 MHz */
        SERCOM1_CTRLA |= (1u << 1);                   /* ENABLE */
        while (SERCOM1_SYNCBSY) {}
        ready = 1;
    }
    while (!(SERCOM1_INTFLAG & 0x01u)) {}             /* DRE */
    SERCOM1_DATA = (uint16_t)(uint8_t)c;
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
    if (ready) while (!(SERCOM1_INTFLAG & 0x01u)) {}  /* DRE */
    register int r0 __asm__("r0") = code;
    __asm__ volatile(".globl bw_halt\nbw_halt:\nb bw_halt" : : "r"(r0));
    __builtin_unreachable();
}
