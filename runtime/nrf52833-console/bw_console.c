/* CrispLLVM nrf52833-console I/O (Apache-2.0): nRF52833 UART0 at 0x40002000. */
#include "bw_console.h"

#define REG32(addr) (*(volatile uint32_t *)(addr))
#define UART0_TASKS_STARTTX REG32(0x40002008u)
#define UART0_TASKS_STOPTX  REG32(0x4000200Cu)
#define UART0_EVENTS_TXDRDY REG32(0x4000211Cu)
#define UART0_ENABLE        REG32(0x40002500u)
#define UART0_PSELTXD       REG32(0x4000250Cu)
#define UART0_TXD           REG32(0x4000251Cu)
#define UART0_BAUDRATE      REG32(0x40002524u)

static uint8_t ready;

void bw_putc(char c) {
    if (!ready) {
        UART0_PSELTXD = 6u;           /* micro:bit v2 USB TX pin (P0.06) */
        UART0_BAUDRATE = 0x01D7E000u; /* 115200 baud */
        UART0_ENABLE = 4u;
        UART0_TASKS_STARTTX = 1u;
        ready = 1;
    }
    UART0_EVENTS_TXDRDY = 0u;
    UART0_TXD = (uint32_t)(uint8_t)c;
    while (!UART0_EVENTS_TXDRDY) {}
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
    if (ready) UART0_TASKS_STOPTX = 1u;
    register int r0 __asm__("r0") = code;
    __asm__ volatile(".globl bw_halt\nbw_halt:\nb bw_halt" : : "r"(r0));
    __builtin_unreachable();
}
