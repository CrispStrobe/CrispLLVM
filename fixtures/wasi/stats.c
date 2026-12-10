#include <math.h>
#include "stats.h"

double mean(const int *v, size_t n) {
    double s = 0;
    for (size_t i = 0; i < n; i++) s += v[i];
    return s / (double)n;
}

double stddev(const int *v, size_t n) {
    double m = mean(v, n), s = 0;
    for (size_t i = 0; i < n; i++) s += (v[i] - m) * (v[i] - m);
    return sqrt(s / (double)n);
}

/* Error trapping as CrispBASIC emits it: setjmp/longjmp over Wasm EH. */
#include <setjmp.h>
static jmp_buf trap;
static void fail(int code) { longjmp(trap, code); }
int checked_ratio(int a, int b, int *out) {
    int code = setjmp(trap);
    if (code) return code;
    if (b == 0) fail(18);
    *out = a / b;
    return 0;
}
