import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { XTENSA_EXTENDED_PROFILES, getXtensaExtendedProfile, xtensaExtendedFlags } from './extensions.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));

test('Tier 2 Xtensa extension profiles define valid boot/linker assets and windowed vs call0 flags', () => {
  assert.deepEqual(Object.keys(XTENSA_EXTENDED_PROFILES), ['esp32s2', 'esp32s3', 'esp8266']);
  for (const [id, spec] of Object.entries(XTENSA_EXTENDED_PROFILES)) {
    assert.ok(existsSync(join(here, spec.boot)), `missing boot file ${spec.boot} for ${id}`);
    assert.ok(existsSync(join(here, spec.linkerScript)), `missing linker script ${spec.linkerScript} for ${id}`);
    const boot = readFileSync(join(here, spec.boot), 'utf8');
    const ld = readFileSync(join(here, spec.linkerScript), 'utf8');
    assert.match(ld, /ENTRY\(_start\)/);
    const f = xtensaExtendedFlags(id);
    const cArgs = f.compile('main', '-Os');
    assert.ok(cArgs.includes(spec.cpu));
    if (spec.abi === 'call0') {
      assert.match(boot, /\bcall0\s+main\b/);
      assert.doesNotMatch(boot, /\bcall8\b/);
      assert.ok(cArgs.includes('-target-abi') && cArgs.includes('call0'));
    } else {
      assert.match(boot, /\bcall8\s+main\b/);
      assert.ok(!cArgs.includes('call0'));
    }
  }
});

test('Tier 2 Xtensa extensions refuse RISC-V ESP32 models and unknown profiles', () => {
  assert.throws(() => getXtensaExtendedProfile('esp32c3'), /RISC-V ESP32 target/);
  assert.throws(() => getXtensaExtendedProfile('esp32-c6'), /RISC-V ESP32 target/);
  assert.throws(() => getXtensaExtendedProfile('esp32-p4'), /RISC-V ESP32 target/);
  assert.throws(() => getXtensaExtendedProfile('esp9999'), /unknown Xtensa extension profile/);
});
