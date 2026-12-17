// AMIGA-06: Exercises 32-bit/64-bit integer arithmetic helpers (__mulsi3,
// __divsi3, __udivsi3, __modsi3, __umodsi3, __muldi3, __ashldi3) and exact-width
// overflow detection on base MC68000.
// Note: LLVM 23.1.7's experimental M68k backend emits a 68020+ `muls.l` (0x4C00)
// for `__builtin_mul_overflow(int32, int32)` even under `-mcpu=M68000`, so
// exact-width 32-bit multiply overflow is checked via 64-bit widening (`__muldi3`)
// while 32-bit add overflow uses `__builtin_add_overflow`.
#include "calc.h"

static int mul_i32_overflow(i32 a, i32 b, i32 *out) {
  long long wide = (long long)a * (long long)b;
  *out = (i32)wide;
  return wide < -2147483648LL || wide > 2147483647LL;
}

__attribute__((noinline)) i32 verify_m68k_arith(i32 a, i32 b) {
  // 32-bit signed multiply / divide / modulo (base-68000 helpers)
  i32 prod = a * b;
  i32 quot = prod / b;
  i32 rem = (prod + 5) % b;
  if (quot != a || rem != 5) return -1;

  // 32-bit signed negative division / modulo (C99 truncation toward zero)
  if ((-prod) / b != -a || (-prod - 5) % b != -5) return -6;

  // 32-bit unsigned divide / modulo
  unsigned int ua = (unsigned int)a * 1000u + 17u;
  unsigned int ub = 13u;
  if ((ua / ub) * ub + (ua % ub) != ua) return -2;

  // 64-bit shift and multiply
  long long wide = ((long long)a << 20) + (long long)b;
  if ((wide >> 20) != a) return -3;

  // Exact-width overflow detection (base-68000 safe)
  i32 ov_out = 0;
  if (!mul_i32_overflow(0x40000000, 4, &ov_out)) return -4;
  if (mul_i32_overflow(a, b, &ov_out) || ov_out != prod) return -5;
  if (!__builtin_add_overflow(0x7fffffff, 1, &ov_out)) return -7;
  return 0;
}
