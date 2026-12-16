// AMIGA-06: Minimal freestanding base-68000 (EM_68K) ELF32 big-endian static linker.
// LLVM 23.1.7 has no lld/ELF/Arch/M68k.cpp; non-PIC freestanding M68000 objects
// emit only the six S_None RELA relocations (R_68K_{32,16,8} and R_68K_PC{32,16,8}).
// Supports multi-unit linking at arbitrary even load addresses, enforces 16-bit
// alignment, rejects PIC/TLS/GOT/PLT relocations and unresolved/duplicate symbols,
// and retains relocated section/symbol/relocation metadata.

export const EM_68K = 4;
const ET_REL = 1;
const SHT_PROGBITS = 1;
const SHT_SYMTAB = 2;
const SHT_RELA = 4;
const SHT_NOBITS = 8;
const SHF_WRITE = 0x1;
const SHF_ALLOC = 0x2;
const SHF_EXECINSTR = 0x4;
const SHN_UNDEF = 0;
const SHN_ABS = 0xfff1;
const SHN_COMMON = 0xfff2;
const STB_LOCAL = 0;
const STB_GLOBAL = 1;
const STB_WEAK = 2;

export const R_68K_NONE = 0;
export const R_68K_32 = 1;
export const R_68K_16 = 2;
export const R_68K_8 = 3;
export const R_68K_PC32 = 4;
export const R_68K_PC16 = 5;
export const R_68K_PC8 = 6;

const u16be = (b, o) => (b[o] << 8) | b[o + 1];
const u32be = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const i32be = (b, o) => (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
const writeU16be = (b, o, v) => { b[o] = (v >>> 8) & 0xff; b[o + 1] = v & 0xff; };
const writeU32be = (b, o, v) => {
  b[o] = (v >>> 24) & 0xff;
  b[o + 1] = (v >>> 16) & 0xff;
  b[o + 2] = (v >>> 8) & 0xff;
  b[o + 3] = v & 0xff;
};
const alignUp = (v, align) => {
  const a = Math.max(2, align || 2);
  return (v + a - 1) & ~(a - 1);
};

function readCString(buf, offset) {
  if (offset >= buf.length) return '';
  let end = offset;
  while (end < buf.length && buf[end] !== 0) end++;
  return new TextDecoder().decode(buf.subarray(offset, end));
}

export function parseM68kObject(elf, unitName = 'object.o') {
  if (!(elf instanceof Uint8Array) || elf.length < 52) {
    throw new Error(`${unitName}: malformed ELF header`);
  }
  if (elf[0] !== 0x7f || elf[1] !== 0x45 || elf[2] !== 0x4c || elf[3] !== 0x46) {
    throw new Error(`${unitName}: invalid ELF magic`);
  }
  if (elf[4] !== 1) throw new Error(`${unitName}: expected ELFCLASS32`);
  if (elf[5] !== 2) throw new Error(`${unitName}: expected big-endian ELFDATA2MSB for M68k`);
  const type = u16be(elf, 16);
  if (type !== ET_REL) throw new Error(`${unitName}: expected relocatable ET_REL object, got ${type}`);
  const machine = u16be(elf, 18);
  if (machine !== EM_68K) throw new Error(`${unitName}: expected EM_68K (${EM_68K}), got ${machine}`);

  const shoff = u32be(elf, 32);
  const shentsize = u16be(elf, 46);
  const shnum = u16be(elf, 48);
  const shstrndx = u16be(elf, 50);
  if (!shoff || !shnum || shentsize < 40 || shoff + shnum * shentsize > elf.length) {
    throw new Error(`${unitName}: invalid ELF section header table`);
  }
  if (shstrndx >= shnum) throw new Error(`${unitName}: invalid shstrndx`);

  const raw = [];
  for (let i = 0; i < shnum; i++) {
    const o = shoff + i * shentsize;
    const sh = {
      index: i,
      sh_name: u32be(elf, o),
      type: u32be(elf, o + 4),
      flags: u32be(elf, o + 8),
      addr: u32be(elf, o + 12),
      offset: u32be(elf, o + 16),
      size: u32be(elf, o + 20),
      link: u32be(elf, o + 24),
      info: u32be(elf, o + 28),
      addralign: u32be(elf, o + 32),
      entsize: u32be(elf, o + 36),
    };
    if (sh.type !== SHT_NOBITS && sh.offset + sh.size > elf.length) {
      throw new Error(`${unitName}: section ${i} extends past EOF`);
    }
    raw.push(sh);
  }

  const shstr = raw[shstrndx];
  const shstrBuf = elf.subarray(shstr.offset, shstr.offset + shstr.size);
  const sections = raw.map((s) => ({
    ...s,
    name: readCString(shstrBuf, s.sh_name),
    alloc: (s.flags & SHF_ALLOC) !== 0,
    write: (s.flags & SHF_WRITE) !== 0,
    exec: (s.flags & SHF_EXECINSTR) !== 0,
    data: s.type === SHT_NOBITS ? null : elf.subarray(s.offset, s.offset + s.size),
  }));

  const symtab = sections.find((s) => s.type === SHT_SYMTAB);
  const symbols = [];
  if (symtab && symtab.data && symtab.link < sections.length) {
    const strBuf = sections[symtab.link]?.data ?? new Uint8Array(0);
    const entsize = symtab.entsize || 16;
    const count = Math.floor(symtab.size / entsize);
    for (let i = 0; i < count; i++) {
      const o = i * entsize;
      const st_name = u32be(symtab.data, o);
      const value = u32be(symtab.data, o + 4);
      const size = u32be(symtab.data, o + 8);
      const info = symtab.data[o + 12];
      const shndx = u16be(symtab.data, o + 14);
      symbols.push({
        index: i,
        name: readCString(strBuf, st_name),
        value,
        size,
        bind: info >> 4,
        type: info & 0x0f,
        shndx,
      });
    }
  }

  const relas = [];
  for (const sec of sections) {
    if (sec.type !== SHT_RELA || !sec.data) continue;
    const entsize = sec.entsize || 12;
    const count = Math.floor(sec.size / entsize);
    const entries = [];
    for (let i = 0; i < count; i++) {
      const o = i * entsize;
      const r_offset = u32be(sec.data, o);
      const r_info = u32be(sec.data, o + 4);
      const r_addend = i32be(sec.data, o + 8);
      entries.push({
        offset: r_offset,
        sym: r_info >>> 8,
        type: r_info & 0xff,
        addend: r_addend,
      });
    }
    relas.push({ targetSection: sec.info, entries });
  }

  return { unitName, sections, symbols, relas };
}

function classifyOutputGroup(sec) {
  if (!sec.alloc || sec.size === 0) return null;
  if (sec.type === SHT_NOBITS) return 'bss';
  if (sec.exec) return 'text';
  if (sec.write) return 'data';
  if (sec.type === SHT_PROGBITS) return 'rodata';
  return null;
}

export function linkM68kObjects(
  objectList,
  { loadAddress = 0x00001000, entrySymbol = '_start', maxBytes = 512 * 1024, libraryObjects = [] } = {},
) {
  if (!Array.isArray(objectList) || objectList.length === 0) {
    throw new Error('expected at least one M68k ELF object');
  }
  if (!Number.isSafeInteger(loadAddress) || loadAddress < 0 || (loadAddress & 1) !== 0) {
    throw new Error(`loadAddress 0x${loadAddress.toString(16)} must be a non-negative even address`);
  }

  const parseEntry = (entry, fallbackName) => {
    const bytes = entry instanceof Uint8Array ? entry : entry.bytes;
    const name = entry instanceof Uint8Array ? fallbackName : (entry.name || fallbackName);
    return parseM68kObject(bytes, name);
  };

  const units = objectList.map((entry, idx) => parseEntry(entry, `unit-${idx}.o`));

  // Lazily pull in only library/builtin objects that resolve currently undefined
  // symbols (iterated to fixed point for transitive builtin dependencies).
  if (Array.isArray(libraryObjects) && libraryObjects.length > 0) {
    const libPool = libraryObjects.map((entry, idx) => ({
      used: false,
      unit: parseEntry(entry, `lib-${idx}.o`),
    }));
    const defined = new Set();
    const needed = new Set([entrySymbol]);
    const scanUnit = (u) => {
      for (const s of u.symbols) {
        if (!s.name || s.bind === STB_LOCAL) continue;
        if (s.shndx === SHN_UNDEF) needed.add(s.name);
        else defined.add(s.name);
      }
    };
    for (const u of units) scanUnit(u);

    let progress = true;
    while (progress) {
      progress = false;
      for (const item of libPool) {
        if (item.used) continue;
        const providesNeeded = item.unit.symbols.some(
          (s) => s.name && s.bind !== STB_LOCAL && s.shndx !== SHN_UNDEF && needed.has(s.name) && !defined.has(s.name),
        );
        if (providesNeeded) {
          item.used = true;
          units.push(item.unit);
          scanUnit(item.unit);
          progress = true;
        }
      }
    }
  }

  // 1. Assign addresses to .text, .rodata, .data, .bss (even-aligned for base 68000).
  const groups = { text: [], rodata: [], data: [], bss: [] };
  const sectionAddr = new Map(); // `${unitIdx}:${shIdx}` -> addr
  for (let u = 0; u < units.length; u++) {
    for (const sec of units[u].sections) {
      const g = classifyOutputGroup(sec);
      if (g) groups[g].push({ u, sec });
    }
  }

  let cursor = loadAddress;
  const bounds = {};
  for (const g of ['text', 'rodata', 'data', 'bss']) {
    cursor = alignUp(cursor, 2);
    const start = cursor;
    for (const item of groups[g]) {
      cursor = alignUp(cursor, Math.max(2, item.sec.addralign));
      sectionAddr.set(`${item.u}:${item.sec.index}`, cursor);
      item.addr = cursor;
      cursor += item.sec.size;
    }
    bounds[g] = { start, size: cursor - start };
  }

  const totalRamBytes = cursor - loadAddress;
  if (totalRamBytes > maxBytes) {
    throw new Error(`M68k image size ${totalRamBytes} exceeds budget ${maxBytes} bytes`);
  }

  // 2. Copy PROGBITS sections (.text, .rodata, .data) into flat big-endian image.
  const imageEnd = bounds.data.start + bounds.data.size;
  const image = new Uint8Array(imageEnd - loadAddress);
  for (const g of ['text', 'rodata', 'data']) {
    for (const item of groups[g]) {
      image.set(item.sec.data, item.addr - loadAddress);
    }
  }

  // 3. Build global symbol table (detect duplicate strong definitions).
  const globals = new Map();
  for (let u = 0; u < units.length; u++) {
    for (const sym of units[u].symbols) {
      if (!sym.name || sym.shndx === SHN_UNDEF || sym.bind === STB_LOCAL) continue;
      let addr;
      let sectionName = null;
      if (sym.shndx === SHN_COMMON) {
        throw new Error(`unsupported SHN_COMMON symbol ${sym.name} in ${units[u].unitName} (compile with -fno-common)`);
      }
      if (sym.shndx === SHN_ABS) {
        addr = sym.value;
        sectionName = '*ABS*';
      } else {
        const base = sectionAddr.get(`${u}:${sym.shndx}`);
        if (base === undefined) continue;
        addr = (base + sym.value) >>> 0;
        sectionName = units[u].sections[sym.shndx].name;
      }
      const prev = globals.get(sym.name);
      if (prev) {
        if (prev.bind === STB_GLOBAL && sym.bind === STB_GLOBAL) {
          throw new Error(`duplicate global M68k symbol ${sym.name}`);
        }
        if (prev.bind === STB_GLOBAL) continue; // strong beats weak
      }
      globals.set(sym.name, { name: sym.name, address: addr, size: sym.size, bind: sym.bind, section: sectionName });
    }
  }

  // 4. Apply non-PIC RELA relocations.
  const relocationsApplied = [];
  for (let u = 0; u < units.length; u++) {
    const unit = units[u];
    for (const rela of unit.relas) {
      const targetBase = sectionAddr.get(`${u}:${rela.targetSection}`);
      if (targetBase === undefined) continue;
      const targetSec = unit.sections[rela.targetSection];
      if (targetSec.type === SHT_NOBITS) continue;

      for (const r of rela.entries) {
        if (r.type === R_68K_NONE) continue;
        const sym = unit.symbols[r.sym];
        if (!sym) throw new Error(`${unit.unitName}: invalid relocation symbol index ${r.sym}`);

        let S;
        if (sym.bind === STB_LOCAL) {
          if (sym.shndx === SHN_ABS) S = sym.value;
          else {
            const sb = sectionAddr.get(`${u}:${sym.shndx}`);
            if (sb === undefined) throw new Error(`${unit.unitName}: relocation against unallocated local section ${sym.shndx}`);
            S = (sb + sym.value) >>> 0;
          }
        } else {
          const resolved = globals.get(sym.name);
          if (!resolved) throw new Error(`unresolved M68k symbol ${sym.name} in ${unit.unitName}`);
          S = resolved.address;
        }

        const P = (targetBase + r.offset) >>> 0;
        const imgOff = P - loadAddress;
        const A = r.addend;

        switch (r.type) {
          case R_68K_32: {
            const val = (S + A) >>> 0;
            writeU32be(image, imgOff, val);
            break;
          }
          case R_68K_16: {
            const val = S + A;
            if (val < -32768 || val > 65535) throw new Error(`R_68K_16 overflow (${val}) at 0x${P.toString(16)}`);
            writeU16be(image, imgOff, val & 0xffff);
            break;
          }
          case R_68K_8: {
            const val = S + A;
            if (val < -128 || val > 255) throw new Error(`R_68K_8 overflow (${val}) at 0x${P.toString(16)}`);
            image[imgOff] = val & 0xff;
            break;
          }
          case R_68K_PC32: {
            const val = (S + A - P) | 0;
            writeU32be(image, imgOff, val >>> 0);
            break;
          }
          case R_68K_PC16: {
            const val = S + A - P;
            if (val < -32768 || val > 32767) throw new Error(`R_68K_PC16 overflow (${val}) at 0x${P.toString(16)}`);
            writeU16be(image, imgOff, val & 0xffff);
            break;
          }
          case R_68K_PC8: {
            const val = S + A - P;
            if (val < -128 || val > 127) throw new Error(`R_68K_PC8 overflow (${val}) at 0x${P.toString(16)}`);
            image[imgOff] = val & 0xff;
            break;
          }
          default:
            throw new Error(`unsupported M68k relocation type ${r.type} in ${unit.unitName} (PIC/GOT/PLT/TLS forbidden in freestanding base 68000)`);
        }
        relocationsApplied.push({ unit: unit.unitName, type: r.type, address: P, target: S, addend: A });
      }
    }
  }

  const entrySym = globals.get(entrySymbol);
  if (!entrySym) throw new Error(`missing M68k entry symbol ${entrySymbol}`);
  if ((entrySym.address & 1) !== 0) {
    throw new Error(`M68k entry ${entrySymbol} at odd address 0x${entrySym.address.toString(16)}`);
  }

  return {
    image,
    entry: entrySym.address,
    layout: {
      loadAddress,
      textStart: bounds.text.start,
      textSize: bounds.text.size,
      rodataStart: bounds.rodata.start,
      rodataSize: bounds.rodata.size,
      dataStart: bounds.data.start,
      dataSize: bounds.data.size,
      bssStart: bounds.bss.start,
      bssSize: bounds.bss.size,
      totalRamBytes,
    },
    symbols: [...globals.values()].sort((a, b) => a.address - b.address),
    relocationsApplied,
  };
}
