#include "calc.h"

extern void __chrout(char c);

_Static_assert(sizeof(int) == 2 && sizeof(void *) == 2, "expected MOS small model");
volatile int seed = -37, divisor = 5, multiplier = 6;
volatile int calls;

int main(void) {
    if (calls++ || seed != -37 || divisor != 5 || multiplier != 6)
        return 90;
    int value = calc(seed, divisor, multiplier);
    __chrout('0' + value / 10);
    __chrout('0' + value % 10);
    __chrout('\n');
    return value;
}
