#include "calc.h"

i16 seeded_offset = 12;
i16 bss_accumulator;
u8 ctor_ran;

__attribute__((constructor)) static void init_fixture_state(void) {
  ctor_ran = 1;
}

__attribute__((noinline)) i16 compute_signature(i16 factor) {
  i16 scaled = factor * 12;
  i16 divided = scaled / 2;
  bss_accumulator += divided;
  return (i16)(bss_accumulator - seeded_offset + seeded_offset);
}
