#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include "stats.h"

static int by_value(const void *a, const void *b) { return *(const int *)a - *(const int *)b; }

int main(void) {
    int data[] = {42, -7, 19, 3, 3, 100};
    size_t n = sizeof data / sizeof data[0];
    int *copy = malloc(n * sizeof *copy);
    memcpy(copy, data, sizeof data);
    qsort(copy, n, sizeof *copy, by_value);
    printf("sorted:");
    for (size_t i = 0; i < n; i++) printf(" %d", copy[i]);
    printf("\nmean=%.3f sd=%.3f\n", mean(copy, n), stddev(copy, n));
    char buf[64];
    snprintf(buf, sizeof buf, "%s/%lld/%x", "wasi", -9000000000LL, 255u);
    printf("%s len=%zu sqrt2=%.6f\n", buf, strlen(buf), sqrt(2.0));
    int q = 0;
    printf("ratio=%d err=%d ", checked_ratio(84, 2, &q) ? -1 : q, checked_ratio(1, 0, &q));
    printf("\n");
    free(copy);
    fprintf(stderr, "done\n");
    return SCALE * 6;
}
