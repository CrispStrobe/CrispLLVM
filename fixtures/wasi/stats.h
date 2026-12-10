#ifndef STATS_H
#define STATS_H
#include <stddef.h>
#define SCALE 7
double mean(const int *v, size_t n);
double stddev(const int *v, size_t n);
int checked_ratio(int a, int b, int *out);   /* setjmp/longjmp error path */
#endif
