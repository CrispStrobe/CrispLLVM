#ifndef CALC_H
#define CALC_H

#include <stdint.h>

#define FACTOR 7

extern int32_t table[4];   /* initialized data */
extern int32_t tally;      /* zeroed .bss */

int32_t scale(int32_t x);
int64_t ratio(int64_t a, int64_t b);   /* 64-bit division: a runtime helper on RV32 */

#endif
