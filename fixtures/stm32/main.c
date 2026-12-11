#include <bw_console.h>
#include "calc.h"

int main(void) {
    int32_t sum = 0;
    for (int i = 0; i < 4; i++) sum += table[i];
    bw_puts("sum=");    bw_put_i32(sum);                           bw_putc('\n');
    bw_puts("scaled="); bw_put_i32(scale(-6));                     bw_putc('\n');
    bw_puts("ratio=");  bw_put_i64(ratio(-9000000000000LL, 7));    bw_putc('\n');
    bw_puts("tally=");  bw_put_i32(tally);                         bw_putc('\n');
    return scale(6);
}
