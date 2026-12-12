#include "calc.h"

_Static_assert(sizeof(int) == 2 && sizeof(void *) == 2, "Z80 ABI");
volatile int scale = -FACTOR;
volatile unsigned char switches;
volatile int count;

/* Both signs, truncation toward zero, 8 and 16 bit divisors and multipliers. */
static const struct { int a, b, c, expected; } checks[] = {
  { -37, -6, -4, -24 }, { 37, -6, 4, -24 }, { -37, 6, 4, -24 },
  { 32767, 128, 127, 32385 }, { -32767, 255, -255, 32640 },
  { -32768, -256, -256, -32768 }, { 32767, 32767, 32767, 32767 },
  { 0, 1, -32768, 0 }, { 1, -32768, 1, 0 }, { -30000, 1000, 513, -15390 }
};

int main(void) {
  if (count != 0 || switches != 6) return -1;
  for (unsigned i = 0; i < sizeof(checks) / sizeof(checks[0]); ++i) {
    if (calc(checks[i].a, checks[i].b, checks[i].c) != checks[i].expected) return -2;
    ++count;
  }
  return calc(-37, switches, scale);
}
