#include "calc.h"

int32_t table[4] = {3, -5, 11, -2};
int32_t tally;

int32_t scale(int32_t x) {
    tally++;
    return x * FACTOR;
}

int64_t ratio(int64_t a, int64_t b) { return a / b; }
