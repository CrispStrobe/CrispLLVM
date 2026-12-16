import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SUPPLIER_PROFILES,
  validateBuildReceipt,
  validateProfileDescriptor,
} from './retro-contract.mjs';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

test('RETRO-00 contract accepts valid nes-nrom and amiga-ocs-bare supplier descriptors and receipts', () => {
  for (const id of ['nes-nrom', 'amiga-ocs-bare']) {
    const profile = {
      ...SUPPLIER_PROFILES[id],
      requestedOperations: ['compile-c', 'debug-symbols'],
      mediaAssets: [{ name: 'original-tiles.chr', proprietary: false }],
    };
    const canonical = validateProfileDescriptor(profile);
    assert.equal(canonical.profileId, id);

    const receipt = {
      schema: 'crispllvm-retro-receipt/1',
      profile,
      sourceSha256: HASH_A,
      artifactSha256: HASH_B,
      runtimeMembers: ['crt0.o'],
    };
    const checked = validateBuildReceipt(receipt, {
      expectedSourceSha256: HASH_A,
      expectedArtifactSha256: HASH_B,
    });
    assert.equal(checked.ok, true);
    assert.equal(checked.profileId, id);
  }
});

test('RETRO-00 contract rejects wrong CPU, ROM format, stale source, missing runtime, unsupported op and unauthorized media', () => {
  const nes = SUPPLIER_PROFILES['nes-nrom'];
  const amiga = SUPPLIER_PROFILES['amiga-ocs-bare'];

  // Wrong CPU (W65C02 on NES, M68020 on Amiga OCS)
  assert.throws(() => validateProfileDescriptor({ ...nes, cpu: 'mosw65c02' }), /wrong CPU mosw65c02/);
  assert.throws(() => validateProfileDescriptor({ ...amiga, cpu: 'M68020' }), /wrong CPU M68020/);

  // Wrong artifact/ROM format (Eater ROM on NES, Linux ELF on Amiga)
  assert.throws(() => validateProfileDescriptor({ ...nes, artifactFormat: 'eater-rom' }), /wrong artifact format/);
  assert.throws(() => validateProfileDescriptor({ ...amiga, artifactFormat: 'linux-elf' }), /wrong artifact format/);

  // Missing runtime pin
  assert.throws(() => validateProfileDescriptor({ ...nes, runtimePin: '' }), /missing runtime pin/);

  // Unsupported operations
  assert.throws(() => validateProfileDescriptor({ ...nes, requestedOperations: ['decimal-bcd'] }), /unsupported operation decimal-bcd/);
  assert.throws(() => validateProfileDescriptor({ ...amiga, requestedOperations: ['amigaos-hunk'] }), /unsupported operation amigaos-hunk/);
  assert.throws(() => validateProfileDescriptor({ ...amiga, requestedOperations: ['c++'] }), /unsupported operation c\+\+/);

  // Unauthorized media
  assert.throws(() => validateProfileDescriptor({ ...amiga, mediaAssets: ['kickstart-1.3.rom'] }), /unauthorized media/);
  assert.throws(() => validateProfileDescriptor({ ...nes, mediaAssets: [{ name: 'game.nes', proprietary: true }] }), /unauthorized media/);

  // Stale source and missing runtime in receipt
  const baseReceipt = {
    schema: 'crispllvm-retro-receipt/1',
    profile: nes,
    sourceSha256: HASH_A,
    artifactSha256: HASH_B,
    runtimeMembers: ['nes-crt0.c.o'],
  };
  assert.throws(
    () => validateBuildReceipt(baseReceipt, { expectedSourceSha256: 'c'.repeat(64) }),
    /stale receipt: sourceSha256 mismatch/,
  );
  assert.throws(
    () => validateBuildReceipt({ ...baseReceipt, runtimeMembers: [] }),
    /missing runtime members/,
  );
});
