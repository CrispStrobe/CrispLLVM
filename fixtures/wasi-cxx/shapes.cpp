#include "shapes.h"
#include <stdio.h>

Shape::~Shape() { printf("~%s\n", "Shape"); }

Shape *make_shape(int kind, long size) {
  if (kind == 0) return new Square(size);
  return new Rect(size, size + SCALE);
}
