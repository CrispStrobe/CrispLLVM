#include "calc.h"

int main(void) {
  if (verify_m68k_arith(1234, 17) != 0) return -10;
  return (int)compute_m68k_result(FACTOR);
}
