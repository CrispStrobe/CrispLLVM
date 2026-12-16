// AMIGA-06: Exercises 32-bit/64-bit integer arithmetic helpers (__mulsi3,
// __divsi3, __udivsi3, __modsi3, __umodsi3, __muldi3, __ashldi3) and exact-width
// overflow detection (__builtin_mul_overflow / __builtin_add_overflow) on base 68000.
#include "calc.h"

__attribute__((noinline)) i32 verify_m68k_arith(i32 a, i32 b) {
  // 32-bit signed multiply / divide / modulo (needs compiler-rt on MC68000)
  i32 prod = a * b;
  i32 quot = prod / b;
  i32 rem = (prod + 5) % b;
  if (quot != a || rem != 5) return -1;

  // 32-bit unsigned divide / modulo
  unsigned int ua = (unsigned int)a * 1000u + 17u;
  unsigned int ub = 13u;
  if ((ua / ub) * ub + (ua % ub) != ua) return -2;

  // 64-bit shift and multiply
  long long wide = ((long long)a << 20) + (long long)b;
  if ((wide >> 20) != a) return -3;

  // Exact-width overflow detection (__mulosi4 / overflow check)
  i32 ov_out = 0;
  if (!__builtin_mul_overflow(0x40000000, 4, &ov_out)) return -4;
  if (__builtin_mul_overflow(a, b, &ov_out) || ov_out != prod) return -5;
  return 0;
}
