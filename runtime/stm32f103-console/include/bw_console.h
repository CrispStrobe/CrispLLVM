/* CrispLLVM stm32f103-console I/O (Apache-2.0). Not a libc: USART1 output
 * (PA9, 115200 baud at the 8 MHz reset clock) and a halt that reports an exit
 * code. */
#ifndef BW_CONSOLE_H
#define BW_CONSOLE_H

#include <stddef.h>
#include <stdint.h>

void bw_putc(char c);
void bw_puts(const char *s);          /* no newline added */
void bw_put_i32(int32_t v);
void bw_put_i64(int64_t v);
void bw_put_hex(uint32_t v);
/* Waits for the last byte to leave USART1, then halts in bw_halt with the
 * exit code in r0; the console reports r0 & 0xff as the exit code. */
_Noreturn void bw_exit(int code);

#endif
