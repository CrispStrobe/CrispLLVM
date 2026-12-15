#include "calc.h"

int32_t seeded_data = 0x11223344;
int32_t zero_bss;

__attribute__((noinline)) int32_t compute_m68k_result(int32_t factor) {
  int32_t sum = 0;
  for (int32_t i = 0; i < 6; i++) {
    sum += factor;
  }
  zero_bss += sum;
  // Verify big-endian 32-bit initialized data intact.
  if (seeded_data != 0x11223344) return -1;
  return zero_bss;
}
