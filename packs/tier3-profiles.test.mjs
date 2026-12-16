import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TIER3_PROFILES, getTier3Profile } from './tier3-profiles.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

test('Tier 3 optional profiles define complete AArch64 and i386 runtime sources and linker scripts', () => {
  assert.deepEqual(Object.keys(TIER3_PROFILES), ['aarch64-console', 'i386-console']);
  for (const [id, spec] of Object.entries(TIER3_PROFILES)) {
    assert.equal(getTier3Profile(id), spec);
    const dir = join(root, 'runtime', id);
    for (const f of ['crt0.S', 'link.ld', 'bw_console.c', 'include/bw_console.h']) {
      assert.ok(existsSync(join(dir, f)), `missing runtime file runtime/${id}/${f}`);
    }
    const ld = readFileSync(join(dir, 'link.ld'), 'utf8');
    assert.match(ld, new RegExp(`OUTPUT_ARCH\\(${spec.outputArch}\\)`));
    assert.match(ld, /ASSERT\(__bss_end\s*<=/);
  }
});

test('Tier 3 refuses true 16-bit 8086 and MCS-51/STC89/STC12 with clear ACK guidance', () => {
  assert.throws(() => getTier3Profile('8086'), /ACK dos86/);
  assert.throws(() => getTier3Profile('dos86'), /ACK dos86/);
  assert.throws(() => getTier3Profile('stc12'), /ACK mcs51\/turbo51/);
  assert.throws(() => getTier3Profile('stc89'), /ACK mcs51\/turbo51/);
  assert.throws(() => getTier3Profile('8051'), /ACK mcs51\/turbo51/);
  assert.throws(() => getTier3Profile('pdp11'), /unknown Tier 3 profile/);
});
