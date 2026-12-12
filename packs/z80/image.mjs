// ELF32 output of ld.lld with bench.ld or cpm.ld. The browser needs the
// equivalent of llvm-objcopy -O binary and the addresses of exported symbols.
export function readZ80Image(elf, profile) {
  const check = (ok, why) => {
    if (!ok) throw new Error('invalid Z80 ELF: ' + why);
  };
  check(profile === 'bench' || profile === 'cpm', 'unknown profile');
  const bench = profile === 'bench';
  const base = bench ? 0 : 0x100;
  const end = bench ? 0x8000 : 0xdf00;
  check(elf instanceof Uint8Array && elf.length >= 52, 'missing header');
  const view = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
  const u16 = at => view.getUint16(at, true);
  const u32 = at => view.getUint32(at, true);
  check(view.getUint32(0) === 0x7f454c46 && elf[4] === 1 && elf[5] === 1 && elf[6] === 1 &&
    u16(16) === 2 && u16(18) === 220 && u32(20) === 1 && (u32(36) & 255) <= 1 &&
    u16(40) === 52, 'expected little-endian ELF32 Z80 executable');
  check(u32(24) === base, 'entry point');

  const ph = u32(28), sh = u32(32), nph = u16(44), nsh = u16(48);
  check(ph >= 52 && u16(42) === 32 && nph && ph + nph * 32 <= elf.length, 'program headers');
  check(sh >= 52 && u16(46) === 40 && nsh && sh + nsh * 40 <= elf.length, 'section headers');
  const loads = [];
  for (let i = 0; i < nph; i++) {
    const p = ph + i * 32;
    if (u32(p) !== 1) continue; // PT_LOAD
    const offset = u32(p + 4), size = u32(p + 16);
    check(offset + size <= elf.length && size <= u32(p + 20), 'load segment bounds');
    if (size) loads.push({ offset, size, vma: u32(p + 8), lma: u32(p + 12) });
  }

  // Copy only file-backed SHF_ALLOC sections. A segment may contain ELF
  // headers or padding. On the bench, .data lives in RAM but loads from ROM.
  const chunks = [];
  let symtab;
  for (let i = 1; i < nsh; i++) {
    const s = sh + i * 40;
    const type = u32(s + 4), flags = u32(s + 8), address = u32(s + 12);
    const offset = u32(s + 16), size = u32(s + 20);
    if (type !== 8) check(offset + size <= elf.length, 'section bounds');
    if (type === 2) { // SHT_SYMTAB
      check(!symtab && u32(s + 36) === 16 && size % 16 === 0, 'symbol table');
      symtab = { offset, size, link: u32(s + 24) };
    }
    if (!(flags & 2) || !size) continue;
    check(address >= base && address + size <= (bench ? 0xfb00 : end), 'section outside memory map');
    if (type === 8) continue; // SHT_NOBITS (.bss)
    const load = loads.find(p => offset >= p.offset && offset + size <= p.offset + p.size &&
      address - p.vma === offset - p.offset);
    check(load, 'section without matching load segment');
    const start = load.lma + offset - load.offset;
    check(start >= base && start + size <= end, 'section outside image');
    check((bench && address >= 0x8000) || start === address, 'unexpected load address');
    chunks.push({ start, offset, size, flags });
  }
  chunks.sort((a, b) => a.start - b.start);
  check(chunks[0]?.start === base && (chunks[0].flags & 4), 'missing entry code');
  let next = base;
  for (const { start, size } of chunks) {
    check(start >= next, 'overlapping load addresses');
    next = start + size;
  }
  const bytes = new Uint8Array(next - base);
  for (const { start, offset, size } of chunks) bytes.set(elf.subarray(offset, offset + size), start - base);

  // The string table is selected by sh_link. File-local names may repeat
  // across translation units. Retain global and weak definitions, even ABS.
  check(symtab && symtab.link > 0 && symtab.link < nsh, 'missing symbol table or bad string table index');
  const strings = sh + symtab.link * 40;
  check(u32(strings + 4) === 3, 'expected string table');
  const begin = u32(strings + 16);
  const names = elf.subarray(begin, begin + u32(strings + 20));
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const symbols = new Map();
  for (let p = symtab.offset; p < symtab.offset + symtab.size; p += 16) {
    const binding = elf[p + 12] >> 4, section = u16(p + 14);
    if (!section || (binding !== 1 && binding !== 2)) continue;
    check(section < nsh || section === 0xfff1, 'symbol section index');
    const pos = u32(p), stop = names.indexOf(0, pos);
    check(stop > pos, 'symbol name');
    const name = decoder.decode(names.subarray(pos, stop));
    check(!symbols.has(name), 'duplicate exported symbol');
    symbols.set(name, u32(p + 4));
  }
  check(symbols.get('_start') === base, 'missing or misplaced _start');
  return { bytes, symbols: Object.fromEntries(symbols) };
}
