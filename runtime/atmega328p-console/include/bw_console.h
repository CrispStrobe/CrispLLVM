/* CrispLLVM atmega328p-console I/O (Apache-2.0). Not a libc: USART0 output at
 * 9600 baud (16 MHz) and a halt that reports an exit code. */
#ifndef BW_CONSOLE_H
#define BW_CONSOLE_H

#include <stddef.h>
#include <stdint.h>

void bw_putc(char c);
void bw_puts(const char *s);          /* no newline added */
void bw_put_i32(int32_t v);
void bw_put_i64(int64_t v);
void bw_put_hex(uint32_t v);
/* Stores the low byte of code in GPIOR0 and halts in bw_halt; the console
 * reports that byte as the exit code. */
_Noreturn void bw_exit(int code);

#endif
