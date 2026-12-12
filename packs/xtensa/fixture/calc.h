#if !defined(__XTENSA_WINDOWED_ABI__) || !defined(__XTENSA_EL__)
#error "Expected the little-endian Xtensa windowed ABI"
#endif
_Static_assert(sizeof(int) == 4 && sizeof(void *) == 4, "Expected ILP32");

#define FACTOR 7
int calc(int n);
