/* CrispLLVM atmega2560-console I/O (Apache-2.0). */
#ifndef BW_CONSOLE_H
#define BW_CONSOLE_H

#include <stddef.h>
#include <stdint.h>

void bw_putc(char c);
void bw_puts(const char *s);
void bw_put_i32(int32_t v);
void bw_put_i64(int64_t v);
void bw_put_hex(uint32_t v);
_Noreturn void bw_exit(int code);

#endif
