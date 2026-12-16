#include "calc.h"

// Direct Ricoh 2A03 / PPU / Joypad registers (no Eater UART, no W65C02 STP).
#define PPUCTRL   (*(volatile u8 *)0x2000)
#define PPUMASK   (*(volatile u8 *)0x2001)
#define PPUSTATUS (*(volatile u8 *)0x2002)
#define OAMADDR   (*(volatile u8 *)0x2003)
#define PPUSCROLL (*(volatile u8 *)0x2005)
#define PPUADDR   (*(volatile u8 *)0x2006)
#define PPUDATA   (*(volatile u8 *)0x2007)
#define OAMDMA    (*(volatile u8 *)0x4014)
#define JOYPAD1   (*(volatile u8 *)0x4016)

// Page-aligned OAM shadow buffer at $0200 (256 bytes).
__attribute__((section(".aligned"))) volatile u8 oam_shadow[256];

// Observable guest state for independent NES machine verification.
volatile u8 nmi_frames;
volatile u8 pad1_state;
volatile i16 guest_signature;
volatile u8 guest_ready;

// Registered into the SDK's default NMI handler chain (.nmi section).
__attribute__((used, section(".nmi"))) static void on_nmi_tick(void) {
  nmi_frames++;
}

static u8 read_controller_1(void) {
  JOYPAD1 = 1;
  JOYPAD1 = 0;
  u8 buttons = 0;
  for (u8 i = 0; i < 8; i++) {
    buttons = (u8)((buttons << 1) | (JOYPAD1 & 1));
  }
  return buttons;
}

static void init_palette_and_sprite(i16 sig) {
  (void)PPUSTATUS;
  PPUADDR = 0x3f;
  PPUADDR = 0x00;
  // Universal background + BG palette 0 (4 bytes)
  PPUDATA = 0x0f;
  PPUDATA = 0x11;
  PPUDATA = 0x21;
  PPUDATA = 0x30;
  // Sprite palette 0 at $3F10
  PPUADDR = 0x3f;
  PPUADDR = 0x10;
  PPUDATA = 0x0f;
  PPUDATA = 0x16;
  PPUDATA = 0x27;
  PPUDATA = 0x30;

  // Place diamond sprite (tile 3) at position derived from signature.
  for (u16 i = 0; i < 256; i++) oam_shadow[i] = 0xff;
  oam_shadow[0] = 64;               // Y
  oam_shadow[1] = 3;                // Tile 3 (diamond)
  oam_shadow[2] = 0;                // Attributes
  oam_shadow[3] = (u8)(80 + sig);   // X
}

int main(void) {
  i16 sig = compute_signature(FACTOR);
  if (!ctor_ran || seeded_offset != 12) {
    sig = -1;
  }
  guest_signature = sig;
  init_palette_and_sprite(sig);

  PPUSCROLL = 0;
  PPUSCROLL = 0;
  // Enable NMI on vblank and show background + sprites.
  PPUCTRL = 0x80;
  PPUMASK = 0x1e;
  guest_ready = 1;

  u8 last_frame = nmi_frames;
  for (;;) {
    while (nmi_frames == last_frame) {
      // Wait for next vblank NMI.
    }
    last_frame = nmi_frames;
    OAMADDR = 0;
    OAMDMA = 0x02;
    u8 pad = read_controller_1();
    pad1_state = pad;
    if (pad & 0x01) oam_shadow[3]++;
    if (pad & 0x02) oam_shadow[3]--;
  }
  return (int)sig;
}
