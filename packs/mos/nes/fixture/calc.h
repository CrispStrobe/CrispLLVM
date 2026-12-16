#ifndef CALC_H
#define CALC_H

typedef unsigned char u8;
typedef unsigned int u16;
typedef int i16;

_Static_assert(sizeof(u8) == 1 && sizeof(u16) == 2 && sizeof(i16) == 2 && sizeof(void *) == 2,
               "expected MOS 16-bit freestanding model");

#define FACTOR 7

extern i16 seeded_offset;
extern i16 bss_accumulator;
extern u8 ctor_ran;

i16 compute_signature(i16 factor);

#endif
