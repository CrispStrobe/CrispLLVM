#include "calc.h"

int16_t seeded_offset = 12;
int16_t bss_accumulator;
uint8_t ctor_ran;

__attribute__((constructor)) static void init_fixture_state(void) {
  ctor_ran = 1;
}

__attribute__((noinline)) int16_t compute_signature(int16_t factor) {
  int16_t scaled = factor * 12;
  int16_t divided = scaled / 2;
  bss_accumulator += divided;
  return (int16_t)(bss_accumulator - seeded_offset + seeded_offset);
}
