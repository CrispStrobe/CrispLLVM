// RETRO-00: CrispLLVM supplier profile descriptors and receipt contract validator
// for the proposed NES NROM (nes-nrom) and Amiga OCS bare-68000 (amiga-ocs-bare)
// targets. Derived directly from the locked packs/mos/nes/inputs.json and
// packs/m68k/inputs.json files; rejects wrong CPU, wrong artifact format, stale
// source/artifact digests, missing runtime pins, unsupported operations, and
// unauthorized media.
import { readFileSync } from 'node:fs';

const nesLock = JSON.parse(readFileSync(new URL('./mos/nes/inputs.json', import.meta.url), 'utf8'));
const m68kLock = JSON.parse(readFileSync(new URL('./m68k/inputs.json', import.meta.url), 'utf8'));

const SHA256_RE = /^[0-9a-f]{64}$/;
const COMMIT_RE = /^[0-9a-f]{40}$/;
const UNAUTHORIZED_MEDIA_RE = /\b(kickstart|workbench|amigaos-rom|fds-bios|super-mario|commercial-rom|proprietary-rom)\b/i;

export const SUPPLIER_PROFILES = Object.freeze({
  'nes-nrom': Object.freeze({
    schema: 'crispllvm-retro-profile/1',
    profileId: 'nes-nrom',
    supplierTarget: nesLock.target,
    cpu: nesLock.contract.cpu, // mos6502 (Ricoh 2A03 nondecimal)
    endian: 'little',
    artifactFormat: 'ines2',
    mapper: 0,
    memoryLimits: Object.freeze({
      ramBytes: 2048,
      zeroPageAllocBytes: 224,
      hardwareStackBytes: 256,
      prgRomKiB: [16, 32],
      chrRomKiB: [8],
    }),
    compilerCommit: nesLock.compiler.commit,
    runtimePin: nesLock.sdk.commit,
    allowedOperations: Object.freeze(['compile-c', 'compile-asm', 'link-ines2', 'debug-symbols', 'debug-dwarf-line']),
    forbiddenOperations: Object.freeze(['w65c02-opcodes', 'decimal-bcd', 'eater-uart', 'mapper-mmc1', 'mapper-mmc3', 'c++']),
  }),
  'amiga-ocs-bare': Object.freeze({
    schema: 'crispllvm-retro-profile/1',
    profileId: 'amiga-ocs-bare',
    supplierTarget: m68kLock.target,
    cpu: m68kLock.contract.cpu, // M68000
    endian: 'big',
    artifactFormat: 'm68k-bare-elf32',
    memoryLimits: Object.freeze({
      chipRamBytes: m68kLock.contract.defaultChipRamLimitBytes,
      minAlignmentBytes: 2,
    }),
    compilerCommit: m68kLock.compiler.commit,
    runtimePin: m68kLock.compiler.commit,
    allowedOperations: Object.freeze(['compile-c', 'compile-asm', 'link-m68k-bare', 'emit-elf32', 'debug-symbols', 'debug-dwarf-line']),
    forbiddenOperations: Object.freeze(['68020-plus', 'fpu-68881', 'pic-got-plt', 'linux-elf-syscall', 'amigaos-hunk', 'c++']),
  }),
});

export function validateProfileDescriptor(descriptor) {
  if (!descriptor || typeof descriptor !== 'object') {
    throw new Error('expected profile descriptor object');
  }
  if (descriptor.schema !== 'crispllvm-retro-profile/1') {
    throw new Error(`unsupported profile schema ${descriptor.schema}`);
  }
  const canonical = SUPPLIER_PROFILES[descriptor.profileId];
  if (!canonical) {
    throw new Error(`unknown retro profile ${descriptor.profileId}`);
  }
  if (descriptor.cpu !== canonical.cpu) {
    throw new Error(`wrong CPU ${descriptor.cpu} for ${canonical.profileId}: expected ${canonical.cpu}`);
  }
  if (descriptor.endian !== canonical.endian) {
    throw new Error(`wrong byte order ${descriptor.endian} for ${canonical.profileId}: expected ${canonical.endian}`);
  }
  if (descriptor.artifactFormat !== canonical.artifactFormat) {
    throw new Error(`wrong artifact format ${descriptor.artifactFormat} for ${canonical.profileId}: expected ${canonical.artifactFormat}`);
  }
  if (!COMMIT_RE.test(descriptor.compilerCommit || '')) {
    throw new Error(`missing or invalid compiler commit for ${canonical.profileId}`);
  }
  if (!COMMIT_RE.test(descriptor.runtimePin || '')) {
    throw new Error(`missing runtime pin for ${canonical.profileId}`);
  }
  for (const op of descriptor.requestedOperations ?? []) {
    if (!canonical.allowedOperations.includes(op)) {
      throw new Error(`unsupported operation ${op} for ${canonical.profileId}`);
    }
  }
  for (const media of descriptor.mediaAssets ?? []) {
    const label = typeof media === 'string' ? media : String(media?.name ?? media?.path ?? '');
    if (UNAUTHORIZED_MEDIA_RE.test(label) || (typeof media === 'object' && media?.proprietary === true)) {
      throw new Error(`unauthorized media rejected: ${label}`);
    }
  }
  return canonical;
}

export function validateBuildReceipt(receipt, { expectedSourceSha256, expectedArtifactSha256 } = {}) {
  if (!receipt || typeof receipt !== 'object') {
    throw new Error('expected build receipt object');
  }
  if (receipt.schema !== 'crispllvm-retro-receipt/1') {
    throw new Error(`unsupported receipt schema ${receipt.schema}`);
  }
  const canonical = validateProfileDescriptor(receipt.profile);
  if (!SHA256_RE.test(receipt.sourceSha256 || '')) {
    throw new Error('missing or malformed sourceSha256 in receipt');
  }
  if (!SHA256_RE.test(receipt.artifactSha256 || '')) {
    throw new Error('missing or malformed artifactSha256 in receipt');
  }
  if (expectedSourceSha256 && receipt.sourceSha256 !== expectedSourceSha256) {
    throw new Error('stale receipt: sourceSha256 mismatch');
  }
  if (expectedArtifactSha256 && receipt.artifactSha256 !== expectedArtifactSha256) {
    throw new Error('stale receipt: artifactSha256 mismatch');
  }
  if (!receipt.runtimeMembers?.length) {
    throw new Error(`missing runtime members in ${canonical.profileId} receipt`);
  }
  return { ok: true, profileId: canonical.profileId, supplierTarget: canonical.supplierTarget };
}
