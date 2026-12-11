#include "calc.h"

__attribute__((noinline)) int calc(int seed, int divisor, int multiplier) {
    return (seed / divisor + FACTOR + 7) * multiplier;
}
