// The vendor's ELF .comment can name a tag while our build records the commit.
// Compare the actual CPU inputs and observations, retaining both ELF digests.
import assert from 'node:assert/strict';
import { loadLock } from '../../scripts/inputs.mjs';
import { inspectElf } from './elf.mjs';
import { bootEsp32 } from './esp32.mjs';
import { digest } from './package.mjs';
import { modes } from './compiler.mjs';

export function checkReference(ref) {
  const { compiler, oracle } = loadLock(new URL('./inputs.json', import.meta.url));
  const { harness } = loadLock();
  assert.deepEqual([ref.pass, ref.chip, ref.abi, ref.compiler, ref.oracle, ref.board, ref.engine],
    [true, 'esp32', 'windowed', compiler, oracle, harness['bw-board'].commit, harness['labwired-wasm'].source]);
  assert.deepEqual(ref.cases.map(c => [c.opt, c.factor, c.result]),
    modes.flatMap(opt => [[opt, 7, 42], [opt, 8, 48]]));
}

export function compareEsp32(Simulator, elf, expected) {
  const { opt, factor, sha256: nativeSha256, bytes: nativeBytes, ...expectedImage } = expected;
  assert.match(nativeSha256, /^[0-9a-f]{64}$/);
  assert.ok(Number.isInteger(nativeBytes) && nativeBytes > 0);
  const { iram, dram, symbols, relocations } = inspectElf(elf);
  const image = { iramBytes: iram.length, iramSha256: digest(iram), dramBytes: dram.length,
    dramSha256: digest(dram), symbols, relocations };
  for (const [key, value] of Object.entries(image)) assert.deepEqual(value, expectedImage[key], key);
  const execution = bootEsp32(Simulator, elf, symbols, factor);
  assert.deepEqual({ ...image, ...execution }, expectedImage);
  return { opt, factor, nativeBytes, nativeSha256, bytes: elf.length, sha256: digest(elf), ...image, ...execution };
}
