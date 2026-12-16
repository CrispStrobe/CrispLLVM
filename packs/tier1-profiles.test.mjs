import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TARGETS, TARGET_ALIASES, resolveTarget } from '../packages/core/llvm-core.mjs';
import { BOARD_ALIASES, TIER1_PROFILES } from './tier1-profiles.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const generalBackends = new Set(['WebAssembly', 'RISCV', 'AVR', 'ARM']);

test('Tier 1 MCU profiles reuse only existing general LLVM backends and are wired in TARGETS', () => {
  const ids = Object.keys(TIER1_PROFILES);
  assert.equal(ids.length, 8);
  for (const [id, spec] of Object.entries(TIER1_PROFILES)) {
    assert.ok(Object.hasOwn(TARGETS, id), `Tier 1 profile ${id} must be registered in TARGETS`);
    assert.equal(TARGETS[id].runtime, id);
    assert.ok(generalBackends.has(spec.backend), `unsupported backend ${spec.backend} for ${id}`);
    assert.equal(spec.runtime, id);
    const dir = join(root, 'runtime', id);
    for (const f of ['crt0.S', 'link.ld', 'bw_console.c', 'include/bw_console.h']) {
      assert.ok(existsSync(join(dir, f)), `missing runtime file runtime/${id}/${f}`);
    }
    const ld = readFileSync(join(dir, 'link.ld'), 'utf8');
    assert.match(ld, new RegExp(`OUTPUT_ARCH\\(${spec.outputArch}\\)`), `wrong OUTPUT_ARCH in runtime/${id}/link.ld`);
    assert.match(ld, /ASSERT\(__bss_end\s*<=/, `missing stack guard ASSERT in runtime/${id}/link.ld`);
    const crt0 = readFileSync(join(dir, 'crt0.S'), 'utf8');
    assert.match(crt0, /\bmain\b/, `missing main call in runtime/${id}/crt0.S`);
    if (spec.backend === 'ARM' && spec.clang.includes('--target=thumbv6m-none-eabi')) {
      assert.doesNotMatch(crt0, /\[r\d+\],\s*#4/, `Thumb-2 post-increment forbidden in Thumb-1 runtime/${id}/crt0.S`);
      assert.doesNotMatch(crt0, /\borr\s+r0,/, `Thumb-2 orr immediate forbidden in Thumb-1 runtime/${id}/crt0.S`);
    }
    if (id === 'attiny85-console') {
      assert.doesNotMatch(crt0, /\b(?:jmp|call)\s/, 'avr25 ATtiny85 crt0.S must use rjmp/rcall, never jmp/call');
    }
  }
});

test('Board aliases resolve only to shipped TARGETS or defined TIER1_PROFILES', () => {
  for (const [alias, targetId] of Object.entries(BOARD_ALIASES)) {
    assert.ok(
      Object.hasOwn(TARGETS, targetId) || Object.hasOwn(TIER1_PROFILES, targetId),
      `alias ${alias} -> unknown target ${targetId}`,
    );
  }
});
