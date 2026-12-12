#include "calc.h"

void putch(unsigned char c);
volatile int scale = -FACTOR;
volatile int result;

int main(void) {
  const volatile unsigned char *tail = (const volatile unsigned char *)0x80;
  /* One nonzero decimal divisor, passed by the command processor. */
  if (result || tail[0] != 2 || tail[1] != ' ' || tail[2] < '1' || tail[2] > '9') {
    putch('?');
    return -1;
  }
  result = calc(-37, tail[2] - '0', scale);
  int value = result;
  if (value < 0 || value > 99) {
    putch('!');
    return -2;
  }
  int tens = value / 10;
  putch('0' + tens);
  putch('0' + value - 10 * tens);
  putch('\r');
  putch('\n');
  return result;
}
