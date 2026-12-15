// AMIGA-06: Base-68000 (MC68000) ISA entry-point and alignment validator.
// Verifies even alignment of code/entry points and rejects forbidden Line-F
// (68881/68882 FPU), Line-A, and 68010/68020+ opcodes at function entry words
// (avoiding false positives on multi-word immediate operands).

const readOpcodeWord = (b, o) => (b[o] << 8) | b[o + 1];

export function classifyM68kOpcodeWord(word) {
  const highNibble = (word >>> 12) & 0xf;
  if (highNibble === 0xf) return 'forbidden Line-F 68881/68882 FPU instruction';
  if (highNibble === 0xa) return 'forbidden Line-A unimplemented trap';
  if (word === 0x4e7a || word === 0x4e7b) return 'forbidden 68010+ MOVEC instruction';
  if ((word & 0xffc0) === 0x4c00) return 'forbidden 68020+ MULS.L/MULU.L instruction';
  if ((word & 0xffc0) === 0x4c40) return 'forbidden 68020+ DIVS.L/DIVU.L instruction';
  if ((word & 0xf9c0) === 0x08c0) return 'forbidden 68020+ CAS/CAS2 instruction';
  return null;
}

export function validateM68kBaseImage({ image, entry, layout, symbols }) {
  if (!(image instanceof Uint8Array)) throw new Error('expected Uint8Array M68k image');
  if ((layout.loadAddress & 1) !== 0 || (entry & 1) !== 0) {
    throw new Error('base-68000 requires even loadAddress and entry');
  }
  if ((layout.textSize & 1) !== 0) {
    throw new Error(`base-68000 .text size ${layout.textSize} must be even`);
  }

  let checkedEntries = 0;
  const textEnd = layout.textStart + layout.textSize;
  for (const sym of symbols) {
    if (sym.address < layout.textStart || sym.address + 2 > textEnd) continue;
    if ((sym.address & 1) !== 0) {
      throw new Error(`base-68000 code symbol ${sym.name} at odd address 0x${sym.address.toString(16)}`);
    }
    const off = sym.address - layout.loadAddress;
    const word = readOpcodeWord(image, off);
    const problem = classifyM68kOpcodeWord(word);
    if (problem) {
      throw new Error(`${problem} (0x${word.toString(16).padStart(4, '0')}) at ${sym.name} (0x${sym.address.toString(16)})`);
    }
    checkedEntries++;
  }
  if (checkedEntries === 0) {
    throw new Error('no executable base-68000 entry points found in .text');
  }
  return { checkedEntries };
}
