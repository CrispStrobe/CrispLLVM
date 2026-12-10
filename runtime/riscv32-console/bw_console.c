/* CrispLLVM riscv32-console I/O (Apache-2.0). */
#include "bw_console.h"

long bw_write(const void *buf, size_t len) {
    register long a0 __asm__("a0") = 1;
    register const void *a1 __asm__("a1") = buf;
    register size_t a2 __asm__("a2") = len;
    register long a7 __asm__("a7") = 64;
    __asm__ volatile("ecall" : "+r"(a0) : "r"(a1), "r"(a2), "r"(a7) : "memory");
    return a0;
}

void bw_putc(char c) { bw_write(&c, 1); }

void bw_puts(const char *s) {
    size_t n = 0;
    while (s[n]) n++;
    bw_write(s, n);
}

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
    char buf[11] = "0x";
    for (int i = 0; i < 8; i++) buf[2 + i] = digits[(v >> (28 - 4 * i)) & 15];
    buf[10] = 0;
    bw_puts(buf);
}

_Noreturn void bw_exit(int code) {
    register long a0 __asm__("a0") = code;
    register long a7 __asm__("a7") = 93;
    __asm__ volatile("ecall" : : "r"(a0), "r"(a7));
    for (;;) {}
}
