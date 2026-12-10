#ifndef STATS_H
#define STATS_H
#include <stddef.h>
#define SCALE 7
double mean(const int *v, size_t n);
double stddev(const int *v, size_t n);
#endif
