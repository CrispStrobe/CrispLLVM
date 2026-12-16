/* CrispLLVM esp32c3-console I/O (Apache-2.0): ESP32-C3 UART0 FIFO at 0x60000000. */
#include "bw_console.h"

#define REG32(addr) (*(volatile uint32_t *)(addr))
#define UART0_FIFO   REG32(0x60000000u)
#define UART0_STATUS REG32(0x6000001Cu)

void bw_putc(char c) {
    while (((UART0_STATUS >> 16) & 0xFFu) >= 126u) {} /* TXFIFO_CNT */
    UART0_FIFO = (uint32_t)(uint8_t)c;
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
    while (((UART0_STATUS >> 16) & 0xFFu) != 0u) {}
    register int a0 __asm__("a0") = code;
    __asm__ volatile(".globl bw_halt\nbw_halt:\nj bw_halt" : : "r"(a0));
    __builtin_unreachable();
}
