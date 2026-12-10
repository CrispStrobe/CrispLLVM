/* CrispLLVM atmega328p-console I/O (Apache-2.0). */
#include "bw_console.h"

#define REG8(addr) (*(volatile uint8_t *)(addr))
#define UCSR0A REG8(0xC0)
#define UCSR0B REG8(0xC1)
#define UCSR0C REG8(0xC2)
#define UBRR0L REG8(0xC4)
#define UBRR0H REG8(0xC5)
#define UDR0   REG8(0xC6)
#define GPIOR0 REG8(0x3E)

static uint8_t ready;

void bw_putc(char c) {
    if (!ready) {
        UBRR0H = 0;
        UBRR0L = 103;             /* 9600 baud at 16 MHz */
        UCSR0C = 0x06;            /* 8N1 */
        UCSR0B = 0x08;            /* TXEN0 */
        ready = 1;
    }
    while (!(UCSR0A & 0x20)) {}   /* UDRE0 */
    UDR0 = (uint8_t)c;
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
    if (ready) while (!(UCSR0A & 0x40)) {}   /* TXC0: let the last byte leave */
    GPIOR0 = (uint8_t)code;
    __asm__ volatile("cli\n.globl bw_halt\nbw_halt:\nrjmp bw_halt");
    __builtin_unreachable();
}
