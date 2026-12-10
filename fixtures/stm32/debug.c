#include <bw_console.h>

static int32_t square(int32_t x) {
    return x * x;
}

int main(void) {
    int32_t total = 0;
    for (int32_t i = 1; i <= 4; i++) {
        total += square(i);
    }
    bw_put_i32(total);
    bw_putc('\n');
    return total;
}
