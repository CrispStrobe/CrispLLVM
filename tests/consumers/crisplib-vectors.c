/* LLVM-08a. The same C89 client links against both sets of target objects. */
#include <crisp/bcd_decode.h>
#include <crisp/calendar.h>
#include <crisp/ceildiv.h>
#include <crisp/crc16.h>
#include <crisp/crc8.h>
#include <crisp/gcd.h>
#include <crisp/isqrt.h>
#include <crisp/popcount16.h>
#include <crisp/prng.h>
#include <crisp/q8.h>
#include "edit.h"

#if !defined(__STRICT_ANSI__) || defined(__STDC_VERSION__)
#error expected strict C89
#endif

#ifdef __riscv
#include <bw_console.h>
#define emit(s) bw_puts(s)
#else
#include <stdio.h>
#define emit(s) fputs(s, stdout)
#endif

typedef char ilp32[(sizeof(int) == 4 && sizeof(long) == 4 &&
                    sizeof(void *) == 4 && sizeof(cl_size) == 4 &&
                    sizeof(cl_status) == 4) ? 1 : -1];
typedef char scalars[(CHAR_BIT == 8 && sizeof(cl_u8) == 1 &&
                      sizeof(cl_i16) == 2 && sizeof(cl_u16) == 2 &&
                      (cl_u8)-1 == 255 && (cl_u16)-1 == 65535 &&
                      (cl_i16)-1 < 0 && (cl_status)-1 < 0) ? 1 : -1];

#define CHECK(test, label) do { if (!(test)) { emit(label); return 1; } } while (0)

int main(void)
{
    cl_u16 crc;
#include "vectors.h"
    emit(CHAR_MIN < 0 ? "ILP32 signed char\n" : "ILP32 unsigned char\n");
    return crisp_bcd_decode(EDIT_BCD);
}
