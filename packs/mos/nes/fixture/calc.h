#ifndef CALC_H
#define CALC_H

#include <stdint.h>

#define FACTOR 7

extern int16_t seeded_offset;
extern int16_t bss_accumulator;
extern uint8_t ctor_ran;

int16_t compute_signature(int16_t factor);

#endif
