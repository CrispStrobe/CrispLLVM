#include "shapes.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// Global objects: constructed before main (crt1-command), destroyed at exit.
struct Announce {
  const char *what;
  explicit Announce(const char *w) : what(w) { printf("ctor %s\n", what); }
  ~Announce() { printf("dtor %s\n", what); }
};
static Announce first("first");
static Announce second("second");

int counter() { static int calls = 0; return ++calls; }   // function-local static

int main() {
  Shape *shapes[3] = { make_shape(0, 4), make_shape(1, 2), make_shape(0, 2) };
  long total = 0;
  for (Shape *s : shapes) { printf("%s %ld\n", s->name(), s->area()); total += s->area(); }
  for (Shape *s : shapes) delete s;

  Ring<long, 4> ring;
  for (long v = 1; v <= 6; ++v) ring.push(v * v);
  long sum = ring.fold(0L, [](long a, long b) { return a + b; });
  long maxv = ring.fold(0L, [](long a, long b) { return a > b ? a : b; });
  printf("ring sum=%ld max=%ld\n", sum, maxv);

  int *dyn = new int[5];
  for (int i = 0; i < 5; ++i) dyn[i] = i * 3;
  printf("dyn[4]=%d\n", dyn[4]);
  delete[] dyn;

  const char *text = "CrispLLVM";
  printf("checksum=%d\n", legacy_checksum(reinterpret_cast<const unsigned char *>(text), (int)strlen(text)));
  counter(); counter();
  printf("counter=%d fact=%ld total=%ld\n", counter(), factorial(10), total);
  return (int)(total % 256);
}
