#include "calc.h"
volatile int scale = FACTOR;
int calc(int n) { return scale * n; }
