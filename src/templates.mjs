// CrispLLVM clean-room starter project templates (Apache-2.0).
// Zero-dependency, browser- and Node-safe registry and scaffolder for
// CrispWright / CrispLLVM targets:
//   avr-uno, rp2040-pico, esp32-c3, esp32-xtensa, stm32-f103, w65c02, z80
//
// Each target provides four self-contained freestanding starter sketches:
//   - led-blink   : Status LED blink via direct GPIO/port registers
//   - uart-hello  : Serial console greeting banner
//   - i2c-scan    : 7-bit I2C bus scan (0x08..0x77)
//   - nrf24-ping  : nRF24L01+ SPI probe and 2.4 GHz ping packet transmit

import { UF2_FAMILY_IDS } from './flash-formats.mjs';

const SAFE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9_./-]+$/;

export const TEMPLATE_CATEGORIES = Object.freeze([
  'led-blink',
  'uart-hello',
  'i2c-scan',
  'nrf24-ping',
]);

export const TEMPLATE_TARGETS = Object.freeze({
  'avr-uno': Object.freeze({
    id: 'avr-uno',
    name: 'ATmega328P Board (AVR)',
    arch: 'avr',
    mcu: 'atmega328p',
    compilerTarget: 'atmega328p-console',
    pack: 'general',
    language: 'c',
    std: 'c11',
    defaultOpt: '-Os',
    flashFormat: 'ihex',
    uf2FamilyId: null,
    loadAddress: 0x00000000,
    clockHz: 16_000_000,
    peripherals: Object.freeze({
      led: 'PB5 (D13)',
      uart: 'USART0 @ 9600 8N1',
      i2c: 'TWI0 (PC4 SDA, PC5 SCL)',
      spi: 'SPI0 (PB2 CSN, PB3 MOSI, PB4 MISO, PB5 SCK, PB1 CE)',
    }),
  }),
  'rp2040-pico': Object.freeze({
    id: 'rp2040-pico',
    name: 'RP2040 Pico (ARM Cortex-M0+)',
    arch: 'thumbv6m',
    mcu: 'rp2040',
    compilerTarget: 'rp2040-console',
    pack: 'general',
    language: 'c',
    std: 'c11',
    defaultOpt: '-Os',
    flashFormat: 'uf2',
    uf2FamilyId: UF2_FAMILY_IDS.rp2040,
    loadAddress: 0x10000000,
    clockHz: 125_000_000,
    peripherals: Object.freeze({
      led: 'GPIO25',
      uart: 'UART0 (GP0 TX, GP1 RX)',
      i2c: 'I2C0 (GP4 SDA, GP5 SCL)',
      spi: 'SPI0 (GP16 MISO, GP17 CSN, GP18 SCK, GP19 MOSI, GP20 CE)',
    }),
  }),
  'esp32-c3': Object.freeze({
    id: 'esp32-c3',
    name: 'ESP32-C3 (RISC-V RV32IMC)',
    arch: 'riscv32',
    mcu: 'esp32c3',
    compilerTarget: 'esp32c3-console',
    pack: 'general',
    language: 'c',
    std: 'c11',
    defaultOpt: '-Os',
    flashFormat: 'uf2',
    uf2FamilyId: UF2_FAMILY_IDS.esp32c3,
    loadAddress: 0x42000000,
    clockHz: 160_000_000,
    peripherals: Object.freeze({
      led: 'GPIO8',
      uart: 'UART0',
      i2c: 'I2C0 (GPIO4 SDA, GPIO5 SCL)',
      spi: 'SPI2 (GPIO2 MISO, GPIO6 SCK, GPIO7 MOSI, GPIO10 CSN, GPIO3 CE)',
    }),
  }),
  'esp32-xtensa': Object.freeze({
    id: 'esp32-xtensa',
    name: 'ESP32 Classic (Xtensa LX6)',
    arch: 'xtensa',
    mcu: 'esp32',
    compilerTarget: 'esp32-xtensa',
    pack: 'xtensa',
    language: 'c',
    std: 'c11',
    defaultOpt: '-Os',
    flashFormat: 'uf2',
    uf2FamilyId: UF2_FAMILY_IDS.esp32,
    loadAddress: 0x400d0000,
    clockHz: 240_000_000,
    peripherals: Object.freeze({
      led: 'GPIO2',
      uart: 'UART0 (0x3FF40000)',
      i2c: 'I2C0 (GPIO21 SDA, GPIO22 SCL)',
      spi: 'VSPI (GPIO19 MISO, GPIO18 SCK, GPIO23 MOSI, GPIO5 CSN, GPIO4 CE)',
    }),
  }),
  'stm32-f103': Object.freeze({
    id: 'stm32-f103',
    name: 'STM32F103C8 (ARM Cortex-M3)',
    arch: 'thumbv7m',
    mcu: 'stm32f103c8',
    compilerTarget: 'stm32f103-console',
    pack: 'general',
    language: 'c',
    std: 'c11',
    defaultOpt: '-Os',
    flashFormat: 'ihex',
    uf2FamilyId: UF2_FAMILY_IDS.stm32f1,
    loadAddress: 0x08000000,
    clockHz: 8_000_000,
    peripherals: Object.freeze({
      led: 'PC13',
      uart: 'USART1 (PA9 TX @ 115200)',
      i2c: 'I2C1 (PB6 SCL, PB7 SDA)',
      spi: 'SPI1 (PA4 CSN, PA5 SCK, PA6 MISO, PA7 MOSI, PB0 CE)',
    }),
  }),
  w65c02: Object.freeze({
    id: 'w65c02',
    name: 'W65C02 Breadboard (6502)',
    arch: 'mos',
    mcu: 'w65c02',
    compilerTarget: 'mos-eater',
    pack: 'mos',
    language: 'c',
    std: 'c11',
    defaultOpt: '-Os',
    flashFormat: 'ihex',
    uf2FamilyId: null,
    loadAddress: 0x00008000,
    clockHz: 1_000_000,
    peripherals: Object.freeze({
      led: '6522 VIA Port B bit 0 ($6000)',
      uart: 'Console __chrout / 6551 ACIA',
      i2c: 'Bit-banged on 6522 VIA Port A (PA0 SDA, PA1 SCL)',
      spi: 'Bit-banged on 6522 VIA Port B (PB1 CSN, PB2 SCK, PB3 MOSI, PB4 MISO, PB5 CE)',
    }),
  }),
  z80: Object.freeze({
    id: 'z80',
    name: 'Z80 SBC (Zilog Z80)',
    arch: 'z80',
    mcu: 'z80',
    compilerTarget: 'z80-bench',
    pack: 'z80',
    language: 'c',
    std: 'c11',
    defaultOpt: '-Os',
    flashFormat: 'ihex',
    uf2FamilyId: null,
    loadAddress: 0x00000000,
    clockHz: 4_000_000,
    peripherals: Object.freeze({
      led: 'MMIO GPIO latch @ 0xF000 bit 0',
      uart: 'MMIO UART TX @ 0xF001 / status @ 0xF002',
      i2c: 'Bit-banged on MMIO GPIO @ 0xF000 (bit 1 SDA, bit 2 SCL)',
      spi: 'Bit-banged on MMIO GPIO @ 0xF000 (bits 3..7)',
    }),
  }),
});

const TARGET_ALIASES = Object.freeze({
  uno: 'avr-uno',
  atmega328p: 'avr-uno',
  'atmega328p-console': 'avr-uno',
  pico: 'rp2040-pico',
  rp2040: 'rp2040-pico',
  'rp2040-console': 'rp2040-pico',
  esp32c3: 'esp32-c3',
  'esp32c3-console': 'esp32-c3',
  esp32: 'esp32-xtensa',
  xtensa: 'esp32-xtensa',
  stm32f103: 'stm32-f103',
  'stm32f103-console': 'stm32-f103',
  '6502': 'w65c02',
  mos: 'w65c02',
  'mos-eater': 'w65c02',
  'z80-bench': 'z80',
});

export function resolveTemplateTarget(name) {
  if (typeof name !== 'string') throw new TypeError('target name must be a string');
  const key = name.trim().toLowerCase();
  const canonical = TARGET_ALIASES[key] ?? key;
  if (!Object.prototype.hasOwnProperty.call(TEMPLATE_TARGETS, canonical)) {
    throw new RangeError(`unknown template target "${name}"`);
  }
  return canonical;
}

// --- clean-room target board headers ----------------------------------------

const BOARD_HEADERS = {
  'avr-uno': `/* Clean-room ATmega328P register definitions for CrispLLVM (Apache-2.0). */
#ifndef BOARD_H
#define BOARD_H

#include <stdint.h>
#include <bw_console.h>

#define MMIO8(addr) (*(volatile uint8_t *)(uintptr_t)(addr))

#define PINB   MMIO8(0x23u)
#define DDRB   MMIO8(0x24u)
#define PORTB  MMIO8(0x25u)
#define PINC   MMIO8(0x26u)
#define DDRC   MMIO8(0x27u)
#define PORTC  MMIO8(0x28u)

#define BOARD_LED_MASK (1u << 5) /* PB5 */
#define BOARD_SDA_MASK (1u << 4) /* PC4 */
#define BOARD_SCL_MASK (1u << 5) /* PC5 */

#define BOARD_SPI_CSN  (1u << 2) /* PB2 */
#define BOARD_SPI_MOSI (1u << 3) /* PB3 */
#define BOARD_SPI_MISO (1u << 4) /* PB4 */
#define BOARD_SPI_SCK  (1u << 5) /* PB5 */
#define BOARD_SPI_CE   (1u << 1) /* PB1 */

static inline void board_delay(uint32_t ticks) {
  for (volatile uint32_t i = 0; i < ticks; ++i) {
    __asm__ volatile ("");
  }
}

static inline void board_led_init(void) { DDRB |= BOARD_LED_MASK; }
static inline void board_led_toggle(void) { PORTB ^= BOARD_LED_MASK; }
static inline void board_putc(char c) { bw_putc(c); }
static inline void board_puts(const char *s) { bw_puts(s); }

static inline void board_i2c_sda_low(void)  { PORTC &= (uint8_t)~BOARD_SDA_MASK; DDRC |= BOARD_SDA_MASK; }
static inline void board_i2c_sda_high(void) { DDRC &= (uint8_t)~BOARD_SDA_MASK; PORTC |= BOARD_SDA_MASK; }
static inline uint8_t board_i2c_sda_read(void) { return (PINC & BOARD_SDA_MASK) ? 1u : 0u; }
static inline void board_i2c_scl_low(void)  { PORTC &= (uint8_t)~BOARD_SCL_MASK; DDRC |= BOARD_SCL_MASK; }
static inline void board_i2c_scl_high(void) { DDRC &= (uint8_t)~BOARD_SCL_MASK; PORTC |= BOARD_SCL_MASK; }

static inline void board_spi_init(void) {
  DDRB |= (BOARD_SPI_CSN | BOARD_SPI_MOSI | BOARD_SPI_SCK | BOARD_SPI_CE);
  DDRB &= (uint8_t)~BOARD_SPI_MISO;
  PORTB |= BOARD_SPI_CSN;
  PORTB &= (uint8_t)~(BOARD_SPI_SCK | BOARD_SPI_CE);
}
static inline void board_spi_csn(uint8_t high) {
  if (high) PORTB |= BOARD_SPI_CSN; else PORTB &= (uint8_t)~BOARD_SPI_CSN;
}
static inline void board_spi_ce(uint8_t high) {
  if (high) PORTB |= BOARD_SPI_CE; else PORTB &= (uint8_t)~BOARD_SPI_CE;
}
static inline uint8_t board_spi_xfer(uint8_t tx) {
  uint8_t rx = 0;
  for (uint8_t bit = 0x80u; bit != 0; bit >>= 1) {
    if (tx & bit) PORTB |= BOARD_SPI_MOSI; else PORTB &= (uint8_t)~BOARD_SPI_MOSI;
    PORTB |= BOARD_SPI_SCK;
    if (PINB & BOARD_SPI_MISO) rx |= bit;
    PORTB &= (uint8_t)~BOARD_SPI_SCK;
  }
  return rx;
}

#endif
`,

  'rp2040-pico': `/* Clean-room RP2040 SIO/IO_BANK0 register definitions for CrispLLVM (Apache-2.0). */
#ifndef BOARD_H
#define BOARD_H

#include <stdint.h>
#include <bw_console.h>

#define MMIO32(addr) (*(volatile uint32_t *)(uintptr_t)(addr))

#define IO_BANK0_GPIO_CTRL(n) MMIO32(0x40014004u + ((uint32_t)(n) * 8u))
#define SIO_GPIO_IN           MMIO32(0xD0000004u)
#define SIO_GPIO_OUT_SET      MMIO32(0xD0000014u)
#define SIO_GPIO_OUT_CLR      MMIO32(0xD0000018u)
#define SIO_GPIO_OUT_XOR      MMIO32(0xD000001Cu)
#define SIO_GPIO_OE_SET       MMIO32(0xD0000024u)
#define SIO_GPIO_OE_CLR       MMIO32(0xD0000028u)

#define BOARD_LED_PIN  25u
#define BOARD_SDA_PIN  4u
#define BOARD_SCL_PIN  5u
#define BOARD_SPI_MISO 16u
#define BOARD_SPI_CSN  17u
#define BOARD_SPI_SCK  18u
#define BOARD_SPI_MOSI 19u
#define BOARD_SPI_CE   20u

static inline void board_delay(uint32_t ticks) {
  for (volatile uint32_t i = 0; i < ticks; ++i) {
    __asm__ volatile ("");
  }
}

static inline void board_gpio_sio(uint32_t pin) { IO_BANK0_GPIO_CTRL(pin) = 5u; }
static inline void board_led_init(void) {
  board_gpio_sio(BOARD_LED_PIN);
  SIO_GPIO_OE_SET = (1u << BOARD_LED_PIN);
}
static inline void board_led_toggle(void) { SIO_GPIO_OUT_XOR = (1u << BOARD_LED_PIN); }
static inline void board_putc(char c) { bw_putc(c); }
static inline void board_puts(const char *s) { bw_puts(s); }

static inline void board_i2c_sda_low(void) {
  board_gpio_sio(BOARD_SDA_PIN);
  SIO_GPIO_OUT_CLR = (1u << BOARD_SDA_PIN);
  SIO_GPIO_OE_SET = (1u << BOARD_SDA_PIN);
}
static inline void board_i2c_sda_high(void) {
  board_gpio_sio(BOARD_SDA_PIN);
  SIO_GPIO_OE_CLR = (1u << BOARD_SDA_PIN);
}
static inline uint8_t board_i2c_sda_read(void) {
  return (SIO_GPIO_IN & (1u << BOARD_SDA_PIN)) ? 1u : 0u;
}
static inline void board_i2c_scl_low(void) {
  board_gpio_sio(BOARD_SCL_PIN);
  SIO_GPIO_OUT_CLR = (1u << BOARD_SCL_PIN);
  SIO_GPIO_OE_SET = (1u << BOARD_SCL_PIN);
}
static inline void board_i2c_scl_high(void) {
  board_gpio_sio(BOARD_SCL_PIN);
  SIO_GPIO_OE_CLR = (1u << BOARD_SCL_PIN);
}

static inline void board_spi_init(void) {
  board_gpio_sio(BOARD_SPI_CSN);
  board_gpio_sio(BOARD_SPI_SCK);
  board_gpio_sio(BOARD_SPI_MOSI);
  board_gpio_sio(BOARD_SPI_MISO);
  board_gpio_sio(BOARD_SPI_CE);
  SIO_GPIO_OE_SET = (1u << BOARD_SPI_CSN) | (1u << BOARD_SPI_SCK) | (1u << BOARD_SPI_MOSI) | (1u << BOARD_SPI_CE);
  SIO_GPIO_OE_CLR = (1u << BOARD_SPI_MISO);
  SIO_GPIO_OUT_SET = (1u << BOARD_SPI_CSN);
  SIO_GPIO_OUT_CLR = (1u << BOARD_SPI_SCK) | (1u << BOARD_SPI_CE);
}
static inline void board_spi_csn(uint8_t high) {
  if (high) SIO_GPIO_OUT_SET = (1u << BOARD_SPI_CSN); else SIO_GPIO_OUT_CLR = (1u << BOARD_SPI_CSN);
}
static inline void board_spi_ce(uint8_t high) {
  if (high) SIO_GPIO_OUT_SET = (1u << BOARD_SPI_CE); else SIO_GPIO_OUT_CLR = (1u << BOARD_SPI_CE);
}
static inline uint8_t board_spi_xfer(uint8_t tx) {
  uint8_t rx = 0;
  for (uint8_t bit = 0x80u; bit != 0; bit >>= 1) {
    if (tx & bit) SIO_GPIO_OUT_SET = (1u << BOARD_SPI_MOSI);
    else SIO_GPIO_OUT_CLR = (1u << BOARD_SPI_MOSI);
    SIO_GPIO_OUT_SET = (1u << BOARD_SPI_SCK);
    if (SIO_GPIO_IN & (1u << BOARD_SPI_MISO)) rx |= bit;
    SIO_GPIO_OUT_CLR = (1u << BOARD_SPI_SCK);
  }
  return rx;
}

#endif
`,

  'esp32-c3': `/* Clean-room ESP32-C3 GPIO register definitions for CrispLLVM (Apache-2.0). */
#ifndef BOARD_H
#define BOARD_H

#include <stdint.h>
#include <bw_console.h>

#define MMIO32(addr) (*(volatile uint32_t *)(uintptr_t)(addr))

#define GPIO_OUT_REG      MMIO32(0x60004004u)
#define GPIO_OUT_W1TS_REG MMIO32(0x60004008u)
#define GPIO_OUT_W1TC_REG MMIO32(0x6000400Cu)
#define GPIO_ENABLE_W1TS  MMIO32(0x60004024u)
#define GPIO_ENABLE_W1TC  MMIO32(0x60004028u)
#define GPIO_IN_REG       MMIO32(0x6000403Cu)

#define BOARD_LED_PIN  8u
#define BOARD_SDA_PIN  4u
#define BOARD_SCL_PIN  5u
#define BOARD_SPI_MISO 2u
#define BOARD_SPI_CE   3u
#define BOARD_SPI_SCK  6u
#define BOARD_SPI_MOSI 7u
#define BOARD_SPI_CSN  10u

static inline void board_delay(uint32_t ticks) {
  for (volatile uint32_t i = 0; i < ticks; ++i) {
    __asm__ volatile ("");
  }
}

static inline void board_led_init(void) { GPIO_ENABLE_W1TS = (1u << BOARD_LED_PIN); }
static inline void board_led_toggle(void) {
  if (GPIO_OUT_REG & (1u << BOARD_LED_PIN)) GPIO_OUT_W1TC_REG = (1u << BOARD_LED_PIN);
  else GPIO_OUT_W1TS_REG = (1u << BOARD_LED_PIN);
}
static inline void board_putc(char c) { bw_putc(c); }
static inline void board_puts(const char *s) { bw_puts(s); }

static inline void board_i2c_sda_low(void) {
  GPIO_OUT_W1TC_REG = (1u << BOARD_SDA_PIN);
  GPIO_ENABLE_W1TS = (1u << BOARD_SDA_PIN);
}
static inline void board_i2c_sda_high(void) { GPIO_ENABLE_W1TC = (1u << BOARD_SDA_PIN); }
static inline uint8_t board_i2c_sda_read(void) { return (GPIO_IN_REG & (1u << BOARD_SDA_PIN)) ? 1u : 0u; }
static inline void board_i2c_scl_low(void) {
  GPIO_OUT_W1TC_REG = (1u << BOARD_SCL_PIN);
  GPIO_ENABLE_W1TS = (1u << BOARD_SCL_PIN);
}
static inline void board_i2c_scl_high(void) { GPIO_ENABLE_W1TC = (1u << BOARD_SCL_PIN); }

static inline void board_spi_init(void) {
  GPIO_ENABLE_W1TS = (1u << BOARD_SPI_CSN) | (1u << BOARD_SPI_SCK) | (1u << BOARD_SPI_MOSI) | (1u << BOARD_SPI_CE);
  GPIO_ENABLE_W1TC = (1u << BOARD_SPI_MISO);
  GPIO_OUT_W1TS_REG = (1u << BOARD_SPI_CSN);
  GPIO_OUT_W1TC_REG = (1u << BOARD_SPI_SCK) | (1u << BOARD_SPI_CE);
}
static inline void board_spi_csn(uint8_t high) {
  if (high) GPIO_OUT_W1TS_REG = (1u << BOARD_SPI_CSN); else GPIO_OUT_W1TC_REG = (1u << BOARD_SPI_CSN);
}
static inline void board_spi_ce(uint8_t high) {
  if (high) GPIO_OUT_W1TS_REG = (1u << BOARD_SPI_CE); else GPIO_OUT_W1TC_REG = (1u << BOARD_SPI_CE);
}
static inline uint8_t board_spi_xfer(uint8_t tx) {
  uint8_t rx = 0;
  for (uint8_t bit = 0x80u; bit != 0; bit >>= 1) {
    if (tx & bit) GPIO_OUT_W1TS_REG = (1u << BOARD_SPI_MOSI);
    else GPIO_OUT_W1TC_REG = (1u << BOARD_SPI_MOSI);
    GPIO_OUT_W1TS_REG = (1u << BOARD_SPI_SCK);
    if (GPIO_IN_REG & (1u << BOARD_SPI_MISO)) rx |= bit;
    GPIO_OUT_W1TC_REG = (1u << BOARD_SPI_SCK);
  }
  return rx;
}

#endif
`,

  'esp32-xtensa': `/* Clean-room ESP32 Xtensa LX6 GPIO/UART0 register definitions for CrispLLVM (Apache-2.0). */
#ifndef BOARD_H
#define BOARD_H

#include <stdint.h>

#define MMIO32(addr) (*(volatile uint32_t *)(uintptr_t)(addr))

#define UART0_FIFO_REG    MMIO32(0x3FF40000u)
#define GPIO_OUT_REG      MMIO32(0x3FF44004u)
#define GPIO_OUT_W1TS_REG MMIO32(0x3FF44008u)
#define GPIO_OUT_W1TC_REG MMIO32(0x3FF4400Cu)
#define GPIO_ENABLE_W1TS  MMIO32(0x3FF44024u)
#define GPIO_ENABLE_W1TC  MMIO32(0x3FF44028u)
#define GPIO_IN_REG       MMIO32(0x3FF4403Cu)

#define BOARD_LED_PIN  2u
#define BOARD_SDA_PIN  21u
#define BOARD_SCL_PIN  22u
#define BOARD_SPI_CE   4u
#define BOARD_SPI_CSN  5u
#define BOARD_SPI_SCK  18u
#define BOARD_SPI_MISO 19u
#define BOARD_SPI_MOSI 23u

static inline void board_delay(uint32_t ticks) {
  for (volatile uint32_t i = 0; i < ticks; ++i) {
    __asm__ volatile ("");
  }
}

static inline void board_led_init(void) { GPIO_ENABLE_W1TS = (1u << BOARD_LED_PIN); }
static inline void board_led_toggle(void) {
  if (GPIO_OUT_REG & (1u << BOARD_LED_PIN)) GPIO_OUT_W1TC_REG = (1u << BOARD_LED_PIN);
  else GPIO_OUT_W1TS_REG = (1u << BOARD_LED_PIN);
}
static inline void board_putc(char c) { UART0_FIFO_REG = (uint32_t)(uint8_t)c; }
static inline void board_puts(const char *s) {
  while (*s) board_putc(*s++);
}

static inline void board_i2c_sda_low(void) {
  GPIO_OUT_W1TC_REG = (1u << BOARD_SDA_PIN);
  GPIO_ENABLE_W1TS = (1u << BOARD_SDA_PIN);
}
static inline void board_i2c_sda_high(void) { GPIO_ENABLE_W1TC = (1u << BOARD_SDA_PIN); }
static inline uint8_t board_i2c_sda_read(void) { return (GPIO_IN_REG & (1u << BOARD_SDA_PIN)) ? 1u : 0u; }
static inline void board_i2c_scl_low(void) {
  GPIO_OUT_W1TC_REG = (1u << BOARD_SCL_PIN);
  GPIO_ENABLE_W1TS = (1u << BOARD_SCL_PIN);
}
static inline void board_i2c_scl_high(void) { GPIO_ENABLE_W1TC = (1u << BOARD_SCL_PIN); }

static inline void board_spi_init(void) {
  GPIO_ENABLE_W1TS = (1u << BOARD_SPI_CSN) | (1u << BOARD_SPI_SCK) | (1u << BOARD_SPI_MOSI) | (1u << BOARD_SPI_CE);
  GPIO_ENABLE_W1TC = (1u << BOARD_SPI_MISO);
  GPIO_OUT_W1TS_REG = (1u << BOARD_SPI_CSN);
  GPIO_OUT_W1TC_REG = (1u << BOARD_SPI_SCK) | (1u << BOARD_SPI_CE);
}
static inline void board_spi_csn(uint8_t high) {
  if (high) GPIO_OUT_W1TS_REG = (1u << BOARD_SPI_CSN); else GPIO_OUT_W1TC_REG = (1u << BOARD_SPI_CSN);
}
static inline void board_spi_ce(uint8_t high) {
  if (high) GPIO_OUT_W1TS_REG = (1u << BOARD_SPI_CE); else GPIO_OUT_W1TC_REG = (1u << BOARD_SPI_CE);
}
static inline uint8_t board_spi_xfer(uint8_t tx) {
  uint8_t rx = 0;
  for (uint8_t bit = 0x80u; bit != 0; bit >>= 1) {
    if (tx & bit) GPIO_OUT_W1TS_REG = (1u << BOARD_SPI_MOSI);
    else GPIO_OUT_W1TC_REG = (1u << BOARD_SPI_MOSI);
    GPIO_OUT_W1TS_REG = (1u << BOARD_SPI_SCK);
    if (GPIO_IN_REG & (1u << BOARD_SPI_MISO)) rx |= bit;
    GPIO_OUT_W1TC_REG = (1u << BOARD_SPI_SCK);
  }
  return rx;
}

#endif
`,

  'stm32-f103': `/* Clean-room STM32F103C8 RCC/GPIO register definitions for CrispLLVM (Apache-2.0). */
#ifndef BOARD_H
#define BOARD_H

#include <stdint.h>
#include <bw_console.h>

#define MMIO32(addr) (*(volatile uint32_t *)(uintptr_t)(addr))

#define RCC_APB2ENR MMIO32(0x40021018u)
#define GPIOA_CRL   MMIO32(0x40010800u)
#define GPIOA_IDR   MMIO32(0x40010808u)
#define GPIOA_BSRR  MMIO32(0x40010810u)
#define GPIOB_CRL   MMIO32(0x40010C00u)
#define GPIOB_IDR   MMIO32(0x40010C08u)
#define GPIOB_BSRR  MMIO32(0x40010C10u)
#define GPIOC_CRH   MMIO32(0x40011004u)
#define GPIOC_ODR   MMIO32(0x4001100Cu)

#define RCC_IOPAEN (1u << 2)
#define RCC_IOPBEN (1u << 3)
#define RCC_IOPCEN (1u << 4)

static inline void board_delay(uint32_t ticks) {
  for (volatile uint32_t i = 0; i < ticks; ++i) {
    __asm__ volatile ("");
  }
}

static inline void board_led_init(void) {
  RCC_APB2ENR |= RCC_IOPCEN;
  GPIOC_CRH = (GPIOC_CRH & ~(0xFu << 20)) | (0x2u << 20); /* PC13 push-pull 2 MHz */
}
static inline void board_led_toggle(void) { GPIOC_ODR ^= (1u << 13); }
static inline void board_putc(char c) { bw_putc(c); }
static inline void board_puts(const char *s) { bw_puts(s); }

static inline void board_i2c_sda_low(void) {
  RCC_APB2ENR |= RCC_IOPBEN;
  GPIOB_CRL = (GPIOB_CRL & ~(0xFu << 28)) | (0x6u << 28); /* PB7 open-drain */
  GPIOB_BSRR = (1u << (7u + 16u));
}
static inline void board_i2c_sda_high(void) {
  RCC_APB2ENR |= RCC_IOPBEN;
  GPIOB_BSRR = (1u << 7u);
}
static inline uint8_t board_i2c_sda_read(void) { return (GPIOB_IDR & (1u << 7u)) ? 1u : 0u; }
static inline void board_i2c_scl_low(void) {
  RCC_APB2ENR |= RCC_IOPBEN;
  GPIOB_CRL = (GPIOB_CRL & ~(0xFu << 24)) | (0x6u << 24); /* PB6 open-drain */
  GPIOB_BSRR = (1u << (6u + 16u));
}
static inline void board_i2c_scl_high(void) {
  RCC_APB2ENR |= RCC_IOPBEN;
  GPIOB_BSRR = (1u << 6u);
}

static inline void board_spi_init(void) {
  RCC_APB2ENR |= (RCC_IOPAEN | RCC_IOPBEN);
  /* PA4 CSN, PA5 SCK, PA7 MOSI push-pull; PA6 MISO floating input; PB0 CE push-pull */
  GPIOA_CRL = (GPIOA_CRL & 0x0000FFFFu) | 0x24220000u;
  GPIOB_CRL = (GPIOB_CRL & ~0xFu) | 0x2u;
  GPIOA_BSRR = (1u << 4u) | (1u << (5u + 16u));
  GPIOB_BSRR = (1u << (0u + 16u));
}
static inline void board_spi_csn(uint8_t high) {
  GPIOA_BSRR = high ? (1u << 4u) : (1u << (4u + 16u));
}
static inline void board_spi_ce(uint8_t high) {
  GPIOB_BSRR = high ? (1u << 0u) : (1u << (0u + 16u));
}
static inline uint8_t board_spi_xfer(uint8_t tx) {
  uint8_t rx = 0;
  for (uint8_t bit = 0x80u; bit != 0; bit >>= 1) {
    GPIOA_BSRR = (tx & bit) ? (1u << 7u) : (1u << (7u + 16u));
    GPIOA_BSRR = (1u << 5u);
    if (GPIOA_IDR & (1u << 6u)) rx |= bit;
    GPIOA_BSRR = (1u << (5u + 16u));
  }
  return rx;
}

#endif
`,

  w65c02: `/* Clean-room W65C02 + 6522 VIA register definitions for CrispLLVM (Apache-2.0). */
#ifndef BOARD_H
#define BOARD_H

#include <stdint.h>

extern void __chrout(char c);

#define MMIO8(addr) (*(volatile uint8_t *)(uintptr_t)(addr))

#define VIA_PORTB MMIO8(0x6000u)
#define VIA_PORTA MMIO8(0x6001u)
#define VIA_DDRB  MMIO8(0x6002u)
#define VIA_DDRA  MMIO8(0x6003u)

#define BOARD_LED_MASK (1u << 0) /* PB0 */
#define BOARD_SDA_MASK (1u << 0) /* PA0 */
#define BOARD_SCL_MASK (1u << 1) /* PA1 */

#define BOARD_SPI_CSN  (1u << 1) /* PB1 */
#define BOARD_SPI_SCK  (1u << 2) /* PB2 */
#define BOARD_SPI_MOSI (1u << 3) /* PB3 */
#define BOARD_SPI_MISO (1u << 4) /* PB4 */
#define BOARD_SPI_CE   (1u << 5) /* PB5 */

static inline void board_delay(uint16_t ticks) {
  for (volatile uint16_t i = 0; i < ticks; ++i) {
    __asm__ volatile ("");
  }
}

static inline void board_led_init(void) { VIA_DDRB |= BOARD_LED_MASK; }
static inline void board_led_toggle(void) { VIA_PORTB ^= BOARD_LED_MASK; }
static inline void board_putc(char c) { __chrout(c); }
static inline void board_puts(const char *s) {
  while (*s) __chrout(*s++);
}

static inline void board_i2c_sda_low(void)  { VIA_PORTA &= (uint8_t)~BOARD_SDA_MASK; VIA_DDRA |= BOARD_SDA_MASK; }
static inline void board_i2c_sda_high(void) { VIA_DDRA &= (uint8_t)~BOARD_SDA_MASK; }
static inline uint8_t board_i2c_sda_read(void) { return (VIA_PORTA & BOARD_SDA_MASK) ? 1u : 0u; }
static inline void board_i2c_scl_low(void)  { VIA_PORTA &= (uint8_t)~BOARD_SCL_MASK; VIA_DDRA |= BOARD_SCL_MASK; }
static inline void board_i2c_scl_high(void) { VIA_DDRA &= (uint8_t)~BOARD_SCL_MASK; }

static inline void board_spi_init(void) {
  VIA_DDRB |= (BOARD_SPI_CSN | BOARD_SPI_SCK | BOARD_SPI_MOSI | BOARD_SPI_CE);
  VIA_DDRB &= (uint8_t)~BOARD_SPI_MISO;
  VIA_PORTB |= BOARD_SPI_CSN;
  VIA_PORTB &= (uint8_t)~(BOARD_SPI_SCK | BOARD_SPI_CE);
}
static inline void board_spi_csn(uint8_t high) {
  if (high) VIA_PORTB |= BOARD_SPI_CSN; else VIA_PORTB &= (uint8_t)~BOARD_SPI_CSN;
}
static inline void board_spi_ce(uint8_t high) {
  if (high) VIA_PORTB |= BOARD_SPI_CE; else VIA_PORTB &= (uint8_t)~BOARD_SPI_CE;
}
static inline uint8_t board_spi_xfer(uint8_t tx) {
  uint8_t rx = 0;
  for (uint8_t bit = 0x80u; bit != 0; bit >>= 1) {
    if (tx & bit) VIA_PORTB |= BOARD_SPI_MOSI; else VIA_PORTB &= (uint8_t)~BOARD_SPI_MOSI;
    VIA_PORTB |= BOARD_SPI_SCK;
    if (VIA_PORTB & BOARD_SPI_MISO) rx |= bit;
    VIA_PORTB &= (uint8_t)~BOARD_SPI_SCK;
  }
  return rx;
}

#endif
`,

  z80: `/* Clean-room Z80 SBC memory-mapped I/O definitions for CrispLLVM (Apache-2.0). */
#ifndef BOARD_H
#define BOARD_H

#include <stdint.h>

#define MMIO8(addr) (*(volatile uint8_t *)(uintptr_t)(addr))

#define Z80_GPIO_OUT  MMIO8(0xF000u)
#define Z80_GPIO_IN   MMIO8(0xF000u)
#define Z80_UART_TX   MMIO8(0xF001u)
#define Z80_UART_STAT MMIO8(0xF002u)

#define BOARD_LED_MASK (1u << 0)
#define BOARD_SDA_MASK (1u << 1)
#define BOARD_SCL_MASK (1u << 2)
#define BOARD_SPI_CSN  (1u << 3)
#define BOARD_SPI_SCK  (1u << 4)
#define BOARD_SPI_MOSI (1u << 5)
#define BOARD_SPI_MISO (1u << 6)
#define BOARD_SPI_CE   (1u << 7)

static uint8_t z80_gpio_shadow = BOARD_SPI_CSN | BOARD_SDA_MASK | BOARD_SCL_MASK;

static inline void board_delay(uint16_t ticks) {
  for (volatile uint16_t i = 0; i < ticks; ++i) {
    __asm__ volatile ("");
  }
}

static inline void board_led_init(void) { Z80_GPIO_OUT = z80_gpio_shadow; }
static inline void board_led_toggle(void) {
  z80_gpio_shadow ^= BOARD_LED_MASK;
  Z80_GPIO_OUT = z80_gpio_shadow;
}
static inline void board_putc(char c) { Z80_UART_TX = (uint8_t)c; }
static inline void board_puts(const char *s) {
  while (*s) board_putc(*s++);
}

static inline void board_i2c_sda_low(void)  { z80_gpio_shadow &= (uint8_t)~BOARD_SDA_MASK; Z80_GPIO_OUT = z80_gpio_shadow; }
static inline void board_i2c_sda_high(void) { z80_gpio_shadow |= BOARD_SDA_MASK; Z80_GPIO_OUT = z80_gpio_shadow; }
static inline uint8_t board_i2c_sda_read(void) { return (Z80_GPIO_IN & BOARD_SDA_MASK) ? 1u : 0u; }
static inline void board_i2c_scl_low(void)  { z80_gpio_shadow &= (uint8_t)~BOARD_SCL_MASK; Z80_GPIO_OUT = z80_gpio_shadow; }
static inline void board_i2c_scl_high(void) { z80_gpio_shadow |= BOARD_SCL_MASK; Z80_GPIO_OUT = z80_gpio_shadow; }

static inline void board_spi_init(void) {
  z80_gpio_shadow = (uint8_t)((z80_gpio_shadow | BOARD_SPI_CSN) & ~(BOARD_SPI_SCK | BOARD_SPI_CE));
  Z80_GPIO_OUT = z80_gpio_shadow;
}
static inline void board_spi_csn(uint8_t high) {
  if (high) z80_gpio_shadow |= BOARD_SPI_CSN; else z80_gpio_shadow &= (uint8_t)~BOARD_SPI_CSN;
  Z80_GPIO_OUT = z80_gpio_shadow;
}
static inline void board_spi_ce(uint8_t high) {
  if (high) z80_gpio_shadow |= BOARD_SPI_CE; else z80_gpio_shadow &= (uint8_t)~BOARD_SPI_CE;
  Z80_GPIO_OUT = z80_gpio_shadow;
}
static inline uint8_t board_spi_xfer(uint8_t tx) {
  uint8_t rx = 0;
  for (uint8_t bit = 0x80u; bit != 0; bit >>= 1) {
    if (tx & bit) z80_gpio_shadow |= BOARD_SPI_MOSI; else z80_gpio_shadow &= (uint8_t)~BOARD_SPI_MOSI;
    Z80_GPIO_OUT = z80_gpio_shadow;
    z80_gpio_shadow |= BOARD_SPI_SCK;
    Z80_GPIO_OUT = z80_gpio_shadow;
    if (Z80_GPIO_IN & BOARD_SPI_MISO) rx |= bit;
    z80_gpio_shadow &= (uint8_t)~BOARD_SPI_SCK;
    Z80_GPIO_OUT = z80_gpio_shadow;
  }
  return rx;
}

#endif
`,
};

// --- clean-room starter sketch sources --------------------------------------

function renderBlinkMain(target) {
  const delayTicks = target.clockHz >= 100_000_000 ? '500000u' : target.clockHz >= 8_000_000 ? '50000u' : '4000u';
  return `/* CrispLLVM starter template: LED blink (${target.id}). Apache-2.0. */
#include "board.h"

int main(void) {
  board_led_init();
  for (uint8_t cycle = 0; cycle < 8u; ++cycle) {
    board_led_toggle();
    board_delay(${delayTicks});
  }
  return 0;
}
`;
}

function renderUartHelloMain(target) {
  return `/* CrispLLVM starter template: UART hello (${target.id}). Apache-2.0. */
#include "board.h"

static void put_u8_dec(uint8_t v) {
  if (v >= 100u) board_putc((char)('0' + (v / 100u)));
  if (v >= 10u) board_putc((char)('0' + ((v / 10u) % 10u)));
  board_putc((char)('0' + (v % 10u)));
}

int main(void) {
  board_puts("CrispLLVM ready: ${target.id}\\n");
  for (uint8_t i = 1u; i <= 3u; ++i) {
    board_puts("tick ");
    put_u8_dec(i);
    board_putc('\\n');
  }
  return 0;
}
`;
}

function renderI2cScanMain(target) {
  return `/* CrispLLVM starter template: I2C 7-bit bus scanner (${target.id}). Apache-2.0. */
#include "board.h"

static void i2c_half_bit(void) { board_delay(8u); }

static void i2c_start(void) {
  board_i2c_sda_high();
  board_i2c_scl_high();
  i2c_half_bit();
  board_i2c_sda_low();
  i2c_half_bit();
  board_i2c_scl_low();
}

static void i2c_stop(void) {
  board_i2c_sda_low();
  i2c_half_bit();
  board_i2c_scl_high();
  i2c_half_bit();
  board_i2c_sda_high();
  i2c_half_bit();
}

static uint8_t i2c_write_byte(uint8_t value) {
  for (uint8_t bit = 0x80u; bit != 0; bit >>= 1) {
    if (value & bit) board_i2c_sda_high();
    else board_i2c_sda_low();
    i2c_half_bit();
    board_i2c_scl_high();
    i2c_half_bit();
    board_i2c_scl_low();
  }
  board_i2c_sda_high();
  i2c_half_bit();
  board_i2c_scl_high();
  i2c_half_bit();
  uint8_t ack = board_i2c_sda_read() == 0u ? 1u : 0u;
  board_i2c_scl_low();
  return ack;
}

static void put_hex8(uint8_t v) {
  static const char hex[] = "0123456789ABCDEF";
  board_putc('0');
  board_putc('x');
  board_putc(hex[(v >> 4) & 0x0Fu]);
  board_putc(hex[v & 0x0Fu]);
}

int main(void) {
  uint8_t found = 0u;
  board_puts("I2C scan (${target.id})\\n");
  for (uint8_t addr = 0x08u; addr <= 0x77u; ++addr) {
    i2c_start();
    uint8_t ack = i2c_write_byte((uint8_t)(addr << 1));
    i2c_stop();
    if (ack) {
      board_puts("  found ");
      put_hex8(addr);
      board_putc('\\n');
      ++found;
    }
  }
  board_puts("scan complete\\n");
  return (int)found;
}
`;
}

function renderNrf24PingMain(target) {
  return `/* CrispLLVM starter template: nRF24L01+ 2.4 GHz ping (${target.id}). Apache-2.0. */
#include "board.h"

#define NRF_CMD_R_REGISTER   0x00u
#define NRF_CMD_W_REGISTER   0x20u
#define NRF_CMD_W_TX_PAYLOAD 0xA0u
#define NRF_CMD_FLUSH_TX     0xE1u
#define NRF_CMD_NOP          0xFFu

#define NRF_REG_CONFIG       0x00u
#define NRF_REG_EN_AA        0x01u
#define NRF_REG_SETUP_AW     0x03u
#define NRF_REG_RF_CH        0x05u
#define NRF_REG_RF_SETUP     0x06u
#define NRF_REG_STATUS       0x07u
#define NRF_REG_TX_ADDR      0x10u

static uint8_t nrf_write_reg(uint8_t reg, uint8_t value) {
  board_spi_csn(0u);
  uint8_t status = board_spi_xfer((uint8_t)(NRF_CMD_W_REGISTER | (reg & 0x1Fu)));
  board_spi_xfer(value);
  board_spi_csn(1u);
  return status;
}

static uint8_t nrf_read_reg(uint8_t reg) {
  board_spi_csn(0u);
  board_spi_xfer((uint8_t)(NRF_CMD_R_REGISTER | (reg & 0x1Fu)));
  uint8_t value = board_spi_xfer(NRF_CMD_NOP);
  board_spi_csn(1u);
  return value;
}

static void nrf_write_buf(uint8_t cmd, const uint8_t *buf, uint8_t len) {
  board_spi_csn(0u);
  board_spi_xfer(cmd);
  for (uint8_t i = 0u; i < len; ++i) {
    board_spi_xfer(buf[i]);
  }
  board_spi_csn(1u);
}

int main(void) {
  static const uint8_t tx_addr[5] = { 0xE7u, 0xE7u, 0xE7u, 0xE7u, 0xE7u };
  static const uint8_t ping_payload[4] = { 'P', 'I', 'N', 'G' };

  board_spi_init();
  nrf_write_reg(NRF_REG_CONFIG, 0x0Au);   /* PWR_UP=1, EN_CRC=1, PTX */
  nrf_write_reg(NRF_REG_EN_AA, 0x01u);    /* Auto-ACK pipe 0 */
  nrf_write_reg(NRF_REG_SETUP_AW, 0x03u); /* 5-byte address width */
  nrf_write_reg(NRF_REG_RF_CH, 76u);      /* 2476 MHz */
  nrf_write_reg(NRF_REG_RF_SETUP, 0x06u); /* 1 Mbps, 0 dBm */
  nrf_write_buf((uint8_t)(NRF_CMD_W_REGISTER | NRF_REG_TX_ADDR), tx_addr, 5u);

  board_spi_csn(0u);
  board_spi_xfer(NRF_CMD_FLUSH_TX);
  board_spi_csn(1u);

  nrf_write_buf(NRF_CMD_W_TX_PAYLOAD, ping_payload, 4u);
  board_spi_ce(1u);
  board_delay(64u);
  board_spi_ce(0u);

  uint8_t cfg = nrf_read_reg(NRF_REG_CONFIG);
  board_puts("nRF24L01+ ping sent (${target.id})\\n");
  return (cfg == 0x0Au) ? 0 : 1;
}
`;
}

const CATEGORY_METADATA = Object.freeze({
  'led-blink': Object.freeze({
    title: 'LED Blink',
    description: 'Toggle the board status LED using direct freestanding GPIO/port registers.',
    renderMain: renderBlinkMain,
  }),
  'uart-hello': Object.freeze({
    title: 'UART Hello',
    description: 'Print a startup banner and tick counter over the target serial console.',
    renderMain: renderUartHelloMain,
  }),
  'i2c-scan': Object.freeze({
    title: 'I2C Bus Scan',
    description: 'Probe 7-bit I2C addresses 0x08..0x77 and report acknowledging devices over UART.',
    renderMain: renderI2cScanMain,
  }),
  'nrf24-ping': Object.freeze({
    title: 'nRF24L01+ Ping',
    description: 'Configure an nRF24L01+ transceiver over SPI and transmit a 4-byte PING frame.',
    renderMain: renderNrf24PingMain,
  }),
});

function buildTemplateRecord(targetId, category) {
  const target = TEMPLATE_TARGETS[targetId];
  const meta = CATEGORY_METADATA[category];
  const id = `${target.id}/${category}`;
  const build = Object.freeze({
    targetId: target.id,
    compilerTarget: target.compilerTarget,
    pack: target.pack,
    language: target.language,
    std: target.std,
    opt: target.defaultOpt,
    units: Object.freeze(['main.c']),
    includeDirs: Object.freeze([]),
    defines: Object.freeze({
      CRISPLLVM_TEMPLATE: id,
      F_CPU: String(target.clockHz),
    }),
    flashFormat: target.flashFormat,
    uf2FamilyId: target.uf2FamilyId,
    loadAddress: target.loadAddress,
  });

  const manifestJson = `${JSON.stringify(
    {
      schema: 'crispllvm-template/v1',
      id,
      title: `${target.name} — ${meta.title}`,
      category,
      build,
    },
    null,
    2,
  )}\n`;

  const files = Object.freeze({
    'board.h': BOARD_HEADERS[target.id],
    'main.c': meta.renderMain(target),
    'crispllvm.json': manifestJson,
  });

  return Object.freeze({
    id,
    target: target.id,
    category,
    title: `${target.name} — ${meta.title}`,
    description: meta.description,
    language: target.language,
    files,
    build,
  });
}

const TEMPLATE_INDEX = Object.freeze(
  Object.fromEntries(
    Object.keys(TEMPLATE_TARGETS).flatMap((targetId) =>
      TEMPLATE_CATEGORIES.map((category) => {
        const tpl = buildTemplateRecord(targetId, category);
        return [tpl.id, tpl];
      }),
    ),
  ),
);

// --- public API -------------------------------------------------------------

export function listTargets() {
  return Object.values(TEMPLATE_TARGETS).map((t) => ({
    ...t,
    peripherals: { ...t.peripherals },
  }));
}

export function listTemplates({ target = null, category = null } = {}) {
  const resolvedTarget = target ? resolveTemplateTarget(target) : null;
  if (category && !TEMPLATE_CATEGORIES.includes(category)) {
    throw new RangeError(`unknown template category "${category}"`);
  }
  const out = [];
  for (const tpl of Object.values(TEMPLATE_INDEX)) {
    if (resolvedTarget && tpl.target !== resolvedTarget) continue;
    if (category && tpl.category !== category) continue;
    out.push({
      id: tpl.id,
      target: tpl.target,
      category: tpl.category,
      title: tpl.title,
      description: tpl.description,
      language: tpl.language,
      files: Object.keys(tpl.files),
      build: {
        ...tpl.build,
        units: [...tpl.build.units],
        includeDirs: [...tpl.build.includeDirs],
        defines: { ...tpl.build.defines },
      },
    });
  }
  return out;
}

export function getTemplate(idOrTarget, category = null) {
  let targetId;
  let cat;
  if (category !== null && category !== undefined) {
    targetId = resolveTemplateTarget(idOrTarget);
    cat = String(category).trim().toLowerCase();
  } else if (typeof idOrTarget === 'string' && idOrTarget.includes('/')) {
    const [rawTarget, rawCat] = idOrTarget.split('/', 2);
    targetId = resolveTemplateTarget(rawTarget);
    cat = rawCat.trim().toLowerCase();
  } else {
    throw new RangeError(`template id must be "<target>/<category>" or (target, category), got "${idOrTarget}"`);
  }

  const key = `${targetId}/${cat}`;
  const tpl = TEMPLATE_INDEX[key];
  if (!tpl) {
    throw new RangeError(`unknown template "${key}"`);
  }
  return tpl;
}

export function scaffoldTemplate(idOrTarget, options = {}) {
  const {
    category = null,
    projectName = null,
    opt = null,
    extraDefines = null,
  } = options;
  const tpl = getTemplate(idOrTarget, category);
  const chosenOpt = opt ?? tpl.build.opt;
  const defines = {
    ...tpl.build.defines,
    ...(extraDefines && typeof extraDefines === 'object' ? extraDefines : {}),
  };
  const build = {
    ...tpl.build,
    opt: chosenOpt,
    units: [...tpl.build.units],
    includeDirs: [...tpl.build.includeDirs],
    defines,
  };
  const files = { ...tpl.files };
  if (projectName || opt || extraDefines) {
    files['crispllvm.json'] = `${JSON.stringify(
      {
        schema: 'crispllvm-template/v1',
        id: tpl.id,
        projectName: projectName ?? tpl.id.replace('/', '-'),
        title: tpl.title,
        category: tpl.category,
        build,
      },
      null,
      2,
    )}\n`;
  }

  // Ready-to-pass request object matching CrispLLVM's buildProject / Worker contract.
  const compileRequest = {
    target: build.compilerTarget,
    opt: build.opt,
    units: [...build.units],
    exports: [],
    includeDirs: [...build.includeDirs],
    files: Object.fromEntries(
      Object.entries(files).filter(([name]) => !name.endsWith('.json')),
    ),
  };

  return {
    id: tpl.id,
    projectName: projectName ?? tpl.id.replace('/', '-'),
    target: tpl.target,
    category: tpl.category,
    title: tpl.title,
    description: tpl.description,
    language: tpl.language,
    files,
    build,
    compileRequest,
  };
}

export function validateTemplate(template) {
  const errors = [];
  if (!template || typeof template !== 'object') {
    return { ok: false, errors: ['template must be an object'] };
  }
  if (typeof template.id !== 'string' || !template.id.includes('/')) {
    errors.push('template.id must be a "<target>/<category>" string');
  }
  if (!TEMPLATE_TARGETS[template.target]) {
    errors.push(`unknown template.target "${template.target}"`);
  }
  if (!TEMPLATE_CATEGORIES.includes(template.category)) {
    errors.push(`unknown template.category "${template.category}"`);
  }
  if (typeof template.title !== 'string' || template.title.length === 0) {
    errors.push('template.title must be a non-empty string');
  }
  if (typeof template.description !== 'string' || template.description.length === 0) {
    errors.push('template.description must be a non-empty string');
  }
  if (!template.files || typeof template.files !== 'object') {
    errors.push('template.files must be an object');
  } else {
    const names = Object.keys(template.files);
    if (names.length === 0) errors.push('template.files must not be empty');
    for (const name of names) {
      if (!SAFE_PATH.test(name)) errors.push(`unsafe file path "${name}"`);
      if (typeof template.files[name] !== 'string' || template.files[name].length === 0) {
        errors.push(`template.files["${name}"] must be a non-empty string`);
      }
    }
  }
  const b = template.build;
  if (!b || typeof b !== 'object') {
    errors.push('template.build must be an object');
  } else {
    if (typeof b.compilerTarget !== 'string' || !b.compilerTarget) {
      errors.push('template.build.compilerTarget must be a non-empty string');
    }
    if (!Array.isArray(b.units) || b.units.length === 0) {
      errors.push('template.build.units must be a non-empty array');
    } else if (template.files) {
      for (const u of b.units) {
        if (!Object.prototype.hasOwnProperty.call(template.files, u)) {
          errors.push(`template.build.units references missing file "${u}"`);
        }
      }
    }
    if (!['ihex', 'uf2', 'srec'].includes(b.flashFormat)) {
      errors.push(`unsupported template.build.flashFormat "${b.flashFormat}"`);
    }
    if (!Number.isInteger(b.loadAddress) || b.loadAddress < 0 || b.loadAddress > 0xffffffff) {
      errors.push('template.build.loadAddress must be a uint32');
    }
  }
  return { ok: errors.length === 0, errors };
}
