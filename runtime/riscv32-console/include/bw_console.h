/* CrispLLVM riscv32-console I/O (Apache-2.0). Not a libc: the few calls a
 * freestanding console program needs, over the runner's ecall interface. */
#ifndef BW_CONSOLE_H
#define BW_CONSOLE_H

#include <stddef.h>
#include <stdint.h>

long bw_write(const void *buf, size_t len);
void bw_putc(char c);
void bw_puts(const char *s);          /* no newline added */
void bw_put_i32(int32_t v);
void bw_put_i64(int64_t v);           /* uses the 64-bit division helpers */
void bw_put_hex(uint32_t v);
_Noreturn void bw_exit(int code);

#endif
