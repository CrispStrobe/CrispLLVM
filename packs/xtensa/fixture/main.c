#include "calc.h"

#define UART0 (*(volatile unsigned *)0x3ff40000)
volatile int result;
volatile int products[8];
static const int inputs[8] = { -32768, -257, -8, -1, 0, 1, 256, 32767 };

int main(void) {
    if (result || products[7]) return 99;
    for (unsigned i = 0; i < 8; ++i) products[i] = calc(inputs[i]);

    int value = calc(6);
    result = value;
    UART0 = '0' + value / 10;
    UART0 = '0' + value % 10;
    UART0 = '\n';
    return value;
}
