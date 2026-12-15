#ifndef CALC_H
#define CALC_H

#include <stdint.h>

#define FACTOR 7

extern int32_t seeded_data;
extern int32_t zero_bss;

int32_t compute_m68k_result(int32_t factor);

#endif
