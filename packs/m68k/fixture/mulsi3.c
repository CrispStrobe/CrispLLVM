/* AMIGA-06: Original base-MC68000 32x32->32 integer multiply (__mulsi3).
   LLVM compiler-rt/lib/builtins omits mulsi3.c; this pure shift-and-add
   implementation never recurses into __mulsi3 and uses only base MC68000 ops. */
unsigned int __mulsi3(unsigned int a, unsigned int b) {
  unsigned int res = 0;
  while (b != 0u) {
    if (b & 1u) res += a;
    a <<= 1;
    b >>= 1;
  }
  return res;
}
