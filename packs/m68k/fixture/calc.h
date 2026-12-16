#ifndef CALC_H
#define CALC_H

typedef int i32;
_Static_assert(sizeof(i32) == 4 && sizeof(void *) == 4, "expected M68k 32-bit freestanding model");

#define FACTOR 7

extern i32 seeded_data;
extern i32 zero_bss;

i32 compute_m68k_result(i32 factor);
i32 verify_m68k_arith(i32 a, i32 b);

#endif
