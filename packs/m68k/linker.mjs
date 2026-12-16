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

  // 3. Build global symbol table (detect duplicate strong definitions) and
  // provide standard freestanding linker-defined boundary symbols.
  const globals = new Map();
  const stackTop = ((loadAddress + maxBytes) & ~3) >>> 0;
  for (const [name, address] of [
    ['__text_start', bounds.text.start],
    ['__text_end', bounds.text.start + bounds.text.size],
    ['__rodata_start', bounds.rodata.start],
    ['__rodata_end', bounds.rodata.start + bounds.rodata.size],
    ['__data_start', bounds.data.start],
    ['__data_end', bounds.data.start + bounds.data.size],
    ['__bss_start', bounds.bss.start],
    ['__bss_end', bounds.bss.start + bounds.bss.size],
    ['__stack_top', stackTop],
  ]) {
    globals.set(name, { name, address: address >>> 0, size: 0, bind: STB_WEAK, section: '*ABS*' });
  }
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

  // 4b. Collect and relocate per-unit .debug_line sections via .rela.debug_line
  // so RETRO-02 source-line debugging works on relocated base-68000 images.
  const dwarfUnits = [];
  for (let u = 0; u < units.length; u++) {
    const unit = units[u];
    const lineSec = unit.sections.find((s) => s.name === '.debug_line' && s.data && s.size > 0);
    if (!lineSec) continue;
    const lineBytes = new Uint8Array(lineSec.data); // mutable copy for relocation
    const strSec = unit.sections.find((s) => s.name === '.debug_str' && s.data);
    const lineStrSec = unit.sections.find((s) => s.name === '.debug_line_str' && s.data);
    for (const rela of unit.relas) {
      if (rela.targetSection !== lineSec.index) continue;
      for (const r of rela.entries) {
        if (r.type !== R_68K_32) continue;
        const sym = unit.symbols[r.sym];
        if (!sym) continue;
        let S = null;
        if (sym.bind === STB_LOCAL) {
          if (sym.shndx === SHN_ABS) S = sym.value;
          else {
            const sb = sectionAddr.get(`${u}:${sym.shndx}`);
            if (sb !== undefined) S = (sb + sym.value) >>> 0;
            else {
              const targetSec = unit.sections[sym.shndx];
              if (targetSec && (targetSec.name === '.debug_line_str' || targetSec.name === '.debug_str')) {
                S = sym.value >>> 0;
              }
            }
          }
        } else {
          const resolved = globals.get(sym.name);
          if (resolved) S = resolved.address;
        }
        if (S !== null && r.offset + 4 <= lineBytes.length) {
          writeU32be(lineBytes, r.offset, (S + r.addend) >>> 0);
        }
      }
    }
    dwarfUnits.push({
      unit: unit.unitName,
      debugLine: lineBytes,
      debugStr: strSec ? new Uint8Array(strSec.data) : null,
      debugLineStr: lineStrSec ? new Uint8Array(lineStrSec.data) : null,
    });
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
    dwarfUnits,
  };
}

// Emit a standards-compliant big-endian ELF32 ET_EXEC (EM_68K) binary from a
// linked base-68000 result so callers retain both the flat image and a real
// relocated ELF for disassemblers, debuggers, and Musashi/vAmiga loaders.
export function emitM68kElf(linked) {
  const { image, entry, layout, symbols } = linked;
  const enc = new TextEncoder();
  const strPool = [0];
  const shstrPool = [0];
  const addStr = (pool, s) => {
    const o = pool.length;
    for (const b of enc.encode(s)) pool.push(b);
    pool.push(0);
    return o;
  };

  // Fixed section indices:
  // 0=NULL, 1=.text, 2=.rodata, 3=.data, 4=.bss, 5=.symtab, 6=.strtab, 7=.shstrtab
  const secIdxFor = (addr) => {
    if (addr >= layout.textStart && addr < layout.textStart + layout.textSize) return 1;
    if (addr >= layout.rodataStart && addr < layout.rodataStart + layout.rodataSize) return 2;
    if (addr >= layout.dataStart && addr < layout.dataStart + layout.dataSize) return 3;
    if (addr >= layout.bssStart && addr < layout.bssStart + layout.bssSize) return 4;
    return SHN_ABS;
  };

  const symEntries = [{ name: '', value: 0, size: 0, bind: 0, type: 0, shndx: 0 }];
  for (const s of symbols) {
    symEntries.push({
      name: s.name,
      value: s.address,
      size: s.size || 0,
      bind: s.bind ?? STB_GLOBAL,
      type: secIdxFor(s.address) === 1 ? 2 : 1,
      shndx: s.section === '*ABS*' ? SHN_ABS : secIdxFor(s.address),
    });
  }
  const symBuf = new Uint8Array(symEntries.length * 16);
  const symDv = new DataView(symBuf.buffer);
  for (let i = 0; i < symEntries.length; i++) {
    const s = symEntries[i];
    const o = i * 16;
    symDv.setUint32(o, s.name ? addStr(strPool, s.name) : 0, false);
    symDv.setUint32(o + 4, s.value >>> 0, false);
    symDv.setUint32(o + 8, s.size >>> 0, false);
    symBuf[o + 12] = ((s.bind & 0xf) << 4) | (s.type & 0xf);
    symDv.setUint16(o + 14, s.shndx, false);
  }
  const strBuf = new Uint8Array(strPool);

  const ehSize = 52;
  const phSize = 32;
  const imgFileOff = ehSize + phSize; // 84 (even-aligned)
  const textSlice = image.subarray(layout.textStart - layout.loadAddress, layout.textStart - layout.loadAddress + layout.textSize);
  const rodataSlice = image.subarray(layout.rodataStart - layout.loadAddress, layout.rodataStart - layout.loadAddress + layout.rodataSize);
  const dataSlice = image.subarray(layout.dataStart - layout.loadAddress, layout.dataStart - layout.loadAddress + layout.dataSize);

  const secDefs = [
    { name: '', type: 0, flags: 0, addr: 0, offset: 0, size: 0, link: 0, info: 0, align: 0, entsize: 0 },
    { name: '.text', type: SHT_PROGBITS, flags: SHF_ALLOC | SHF_EXECINSTR, addr: layout.textStart, offset: imgFileOff + (layout.textStart - layout.loadAddress), size: textSlice.length, link: 0, info: 0, align: 2, entsize: 0 },
    { name: '.rodata', type: SHT_PROGBITS, flags: SHF_ALLOC, addr: layout.rodataStart, offset: imgFileOff + (layout.rodataStart - layout.loadAddress), size: rodataSlice.length, link: 0, info: 0, align: 2, entsize: 0 },
    { name: '.data', type: SHT_PROGBITS, flags: SHF_ALLOC | SHF_WRITE, addr: layout.dataStart, offset: imgFileOff + (layout.dataStart - layout.loadAddress), size: dataSlice.length, link: 0, info: 0, align: 2, entsize: 0 },
    { name: '.bss', type: SHT_NOBITS, flags: SHF_ALLOC | SHF_WRITE, addr: layout.bssStart, offset: imgFileOff + image.length, size: layout.bssSize, link: 0, info: 0, align: 2, entsize: 0 },
    { name: '.symtab', type: SHT_SYMTAB, flags: 0, addr: 0, offset: 0, size: symBuf.length, link: 6, info: 1, align: 4, entsize: 16 },
    { name: '.strtab', type: 3, flags: 0, addr: 0, offset: 0, size: strBuf.length, link: 0, info: 0, align: 1, entsize: 0 },
    { name: '.shstrtab', type: 3, flags: 0, addr: 0, offset: 0, size: 0, link: 0, info: 0, align: 1, entsize: 0 },
  ];
  const nameOffs = secDefs.map((s) => (s.name ? addStr(shstrPool, s.name) : 0));
  const shstrBuf = new Uint8Array(shstrPool);
  secDefs[7].size = shstrBuf.length;

  // Optionally concatenate relocated per-unit .debug_line into the retained ET_EXEC ELF.
  const dwarfUnits = linked.dwarfUnits ?? [];
  const debugLineTotal = dwarfUnits.reduce((n, u) => n + (u.debugLine?.length || 0), 0);
  let debugLineBuf = null;
  if (debugLineTotal > 0) {
    debugLineBuf = new Uint8Array(debugLineTotal);
    let p = 0;
    for (const u of dwarfUnits) {
      if (!u.debugLine?.length) continue;
      debugLineBuf.set(u.debugLine, p);
      p += u.debugLine.length;
    }
    nameOffs.push(addStr(shstrPool, '.debug_line'));
    secDefs.push({
      name: '.debug_line',
      type: SHT_PROGBITS,
      flags: 0,
      addr: 0,
      offset: 0,
      size: debugLineBuf.length,
      link: 0,
      info: 0,
      align: 1,
      entsize: 0,
    });
  }
  const finalShstrBuf = new Uint8Array(shstrPool);
  secDefs[7].size = finalShstrBuf.length;

  const symOff = alignUp(imgFileOff + image.length, 4);
  const strOff = symOff + symBuf.length;
  let curOff = strOff + strBuf.length;
  let debugLineOff = 0;
  if (debugLineBuf) {
    debugLineOff = curOff;
    secDefs[8].offset = debugLineOff;
    curOff += debugLineBuf.length;
  }
  const shstrOff = curOff;
  const shoff = alignUp(shstrOff + finalShstrBuf.length, 4);
  secDefs[5].offset = symOff;
  secDefs[6].offset = strOff;
  secDefs[7].offset = shstrOff;

  const totalSize = shoff + secDefs.length * 40;
  const elf = new Uint8Array(totalSize);
  const dv = new DataView(elf.buffer);

  // ELF32 big-endian ET_EXEC header
  elf.set([0x7f, 0x45, 0x4c, 0x46, 1, 2, 1], 0);
  dv.setUint16(16, 2, false); // ET_EXEC
  dv.setUint16(18, EM_68K, false);
  dv.setUint32(20, 1, false);
  dv.setUint32(24, entry >>> 0, false);
  dv.setUint32(28, ehSize, false); // e_phoff
  dv.setUint32(32, shoff, false);
  dv.setUint16(40, ehSize, false);
  dv.setUint16(42, phSize, false);
  dv.setUint16(44, 1, false); // e_phnum
  dv.setUint16(46, 40, false);
  dv.setUint16(48, secDefs.length, false);
  dv.setUint16(50, 7, false); // e_shstrndx

  // PT_LOAD program header
  dv.setUint32(ehSize, 1, false); // PT_LOAD
  dv.setUint32(ehSize + 4, imgFileOff, false);
  dv.setUint32(ehSize + 8, layout.loadAddress >>> 0, false);
  dv.setUint32(ehSize + 12, layout.loadAddress >>> 0, false);
  dv.setUint32(ehSize + 16, image.length >>> 0, false);
  dv.setUint32(ehSize + 20, layout.totalRamBytes >>> 0, false);
  dv.setUint32(ehSize + 24, 7, false); // PF_R | PF_W | PF_X
  dv.setUint32(ehSize + 28, 2, false); // p_align

  elf.set(image, imgFileOff);
  elf.set(symBuf, symOff);
  elf.set(strBuf, strOff);
  if (debugLineBuf) elf.set(debugLineBuf, debugLineOff);
  elf.set(finalShstrBuf, shstrOff);

  for (let i = 0; i < secDefs.length; i++) {
    const s = secDefs[i];
    const h = shoff + i * 40;
    dv.setUint32(h, nameOffs[i], false);
    dv.setUint32(h + 4, s.type, false);
    dv.setUint32(h + 8, s.flags, false);
    dv.setUint32(h + 12, s.addr >>> 0, false);
    dv.setUint32(h + 16, s.offset >>> 0, false);
    dv.setUint32(h + 20, s.size >>> 0, false);
    dv.setUint32(h + 24, s.link, false);
    dv.setUint32(h + 28, s.info, false);
    dv.setUint32(h + 32, s.align, false);
    dv.setUint32(h + 36, s.entsize, false);
  }
  return elf;
}
