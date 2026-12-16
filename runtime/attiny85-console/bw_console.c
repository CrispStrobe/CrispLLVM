/* CrispLLVM attiny85-console I/O (Apache-2.0).
 * ATtiny85 has no hardware USART; console bytes are written to USIDR (0x2F)
 * with GPIOR0 (0x31) carrying the exit code at bw_halt. */
#include "bw_console.h"

#define REG8(addr) (*(volatile uint8_t *)(addr))
#define USIDR  REG8(0x2F)
#define GPIOR0 REG8(0x31)

void bw_putc(char c) { USIDR = (uint8_t)c; }

void bw_puts(const char *s) { while (*s) bw_putc(*s++); }

static void put_u32(uint32_t v) {
    char buf[11];
    int i = sizeof buf;
    buf[--i] = 0;
    do { buf[--i] = (char)('0' + v % 10); v /= 10; } while (v);
    bw_puts(&buf[i]);
}

void bw_put_i32(int32_t v) {
    if (v < 0) { bw_putc('-'); put_u32((uint32_t)0 - (uint32_t)v); }
    else put_u32((uint32_t)v);
}

void bw_put_hex(uint32_t v) {
    static const char digits[] = "0123456789abcdef";
    bw_puts("0x");
    for (int i = 0; i < 8; i++) bw_putc(digits[(v >> (28 - 4 * i)) & 15]);
}

_Noreturn void bw_exit(int code) {
    GPIOR0 = (uint8_t)code;
    __asm__ volatile("cli\n.globl bw_halt\nbw_halt:\nrjmp bw_halt");
    __builtin_unreachable();
}
