// LLVM-12 C++ fixture: classes, virtual dispatch, templates.
#pragma once

#define SCALE 9

struct Shape {
  virtual ~Shape();
  virtual long area() const = 0;
  virtual const char *name() const { return "shape"; }
};

struct Rect : Shape {
  long w, h;
  Rect(long w, long h) : w(w), h(h) {}
  long area() const override { return w * h; }
  const char *name() const override { return "rect"; }
};

struct Square final : Rect {
  explicit Square(long s) : Rect(s, s) {}
  const char *name() const override { return "square"; }
};

Shape *make_shape(int kind, long size);   // shapes.cpp

template <typename T, int N>
struct Ring {
  T items[N] = {};
  int head = 0, count = 0;
  void push(T v) { items[(head + count) % N] = v; if (count < N) ++count; else head = (head + 1) % N; }
  template <typename F> T fold(T init, F f) const {
    for (int i = 0; i < count; ++i) init = f(init, items[(head + i) % N]);
    return init;
  }
};

constexpr long factorial(int n) { return n <= 1 ? 1 : n * factorial(n - 1); }
static_assert(factorial(10) == 3628800, "constexpr evaluation");

extern "C" int legacy_checksum(const unsigned char *bytes, int n);   // legacy.c
