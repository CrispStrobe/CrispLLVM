#include "calc.h"

i32 seeded_data = 0x11223344;
i32 zero_bss;

__attribute__((noinline)) i32 compute_m68k_result(i32 factor) {
  i32 sum = 0;
  for (i32 i = 0; i < 6; i++) {
    sum += factor;
  }
  zero_bss += sum;
  // Verify big-endian 32-bit initialized data intact.
  if (seeded_data != 0x11223344) return -1;
  return zero_bss;
}
