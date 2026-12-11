// CrispLLVM wasm32-wasi-console C++ support (Apache-2.0, original). The profile
// compiles C++ without exceptions, RTTI or a C++ standard library; this is the
// little the language itself needs from a runtime: allocation (over wasi-libc's
// malloc; exhaustion aborts, as there is no std::bad_alloc to throw) and the
// pure/deleted virtual traps. Global constructors run from crt1-command.o and
// destructors through wasi-libc's __cxa_atexit.
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>

namespace std { enum class align_val_t : size_t {}; struct nothrow_t { explicit nothrow_t() = default; }; }

static void *allocate(size_t n) {
  void *p = malloc(n ? n : 1);
  if (!p) { fputs("C++: out of memory in operator new\n", stderr); abort(); }
  return p;
}
static void *allocate_aligned(size_t n, std::align_val_t a) {
  size_t align = static_cast<size_t>(a);
  size_t size = ((n ? n : 1) + align - 1) / align * align;
  void *p = aligned_alloc(align, size);
  if (!p) { fputs("C++: out of memory in operator new\n", stderr); abort(); }
  return p;
}

void *operator new(size_t n) { return allocate(n); }
void *operator new[](size_t n) { return allocate(n); }
void *operator new(size_t n, const std::nothrow_t &) noexcept { return malloc(n ? n : 1); }
void *operator new[](size_t n, const std::nothrow_t &) noexcept { return malloc(n ? n : 1); }
void *operator new(size_t n, std::align_val_t a) { return allocate_aligned(n, a); }
void *operator new[](size_t n, std::align_val_t a) { return allocate_aligned(n, a); }
void operator delete(void *p) noexcept { free(p); }
void operator delete[](void *p) noexcept { free(p); }
void operator delete(void *p, size_t) noexcept { free(p); }
void operator delete[](void *p, size_t) noexcept { free(p); }
void operator delete(void *p, std::align_val_t) noexcept { free(p); }
void operator delete[](void *p, std::align_val_t) noexcept { free(p); }
void operator delete(void *p, size_t, std::align_val_t) noexcept { free(p); }
void operator delete[](void *p, size_t, std::align_val_t) noexcept { free(p); }

// Required by the vtables of abstract classes. On WebAssembly a pure call traps in
// call_indirect's signature check before reaching it; the message is for safety.
extern "C" void __cxa_pure_virtual() { fputs("C++: pure virtual function called\n", stderr); abort(); }
extern "C" void __cxa_deleted_virtual() { fputs("C++: deleted virtual function called\n", stderr); abort(); }
