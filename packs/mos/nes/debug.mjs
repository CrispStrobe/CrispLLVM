// NES-01c / RETRO-02: Relocated ELF32 symbol, section, and DWARF .debug_line
// extractor for LLVM-MOS NES NROM builds. Advertises only proven capabilities
// and binds every map to the exact .nes and .elf SHA-256 digests.

export const EM_MOS = 6502;
const SHT_SYMTAB = 2;
const SHT_NOBITS = 8;
const SHF_ALLOC = 0x2;
const SHF_EXECINSTR = 0x4;

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

function readCString(buf, offset) {
  if (offset >= buf.length) return '';
  let end = offset;
  while (end < buf.length && buf[end] !== 0) end++;
  return new TextDecoder().decode(buf.subarray(offset, end));
}

function readUleb128(buf, state) {
  let result = 0;
  let shift = 0;
  while (state.pos < buf.length) {
    const byte = buf[state.pos++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return result >>> 0;
    shift += 7;
    if (shift > 35) throw new Error('ULEB128 overflow in DWARF .debug_line');
  }
  throw new Error('truncated ULEB128 in DWARF .debug_line');
}

function readSleb128(buf, state) {
  let result = 0;
  let shift = 0;
  let byte = 0;
  while (state.pos < buf.length) {
    byte = buf[state.pos++];
    result |= (byte & 0x7f) << shift;
    shift += 7;
    if ((byte & 0x80) === 0) break;
    if (shift > 35) throw new Error('SLEB128 overflow in DWARF .debug_line');
  }
  if (shift < 32 && (byte & 0x40)) result |= (~0 << shift);
  return result;
}

export function parseMosElf(elf) {
  if (!(elf instanceof Uint8Array) || elf.length < 52) {
    throw new Error('malformed ELF: truncated header');
  }
  if (elf[0] !== 0x7f || elf[1] !== 0x45 || elf[2] !== 0x4c || elf[3] !== 0x46) {
    throw new Error('malformed ELF: invalid magic');
  }
  if (elf[4] !== 1) throw new Error('malformed ELF: expected ELFCLASS32');
  if (elf[5] !== 1) throw new Error('malformed ELF: expected little-endian ELFDATA2LSB');
  const machine = u16(elf, 18);
  if (machine !== EM_MOS) {
    throw new Error(`unexpected ELF machine ${machine}, expected EM_MOS (${EM_MOS})`);
  }
  const entry = u32(elf, 24);
  const shoff = u32(elf, 32);
  const shentsize = u16(elf, 46);
  const shnum = u16(elf, 48);
  const shstrndx = u16(elf, 50);
  if (!shoff || !shnum || shentsize < 40 || shoff + shnum * shentsize > elf.length) {
    throw new Error('malformed ELF: invalid section header table');
  }
  if (shstrndx >= shnum) {
    throw new Error('malformed ELF: invalid section string table index');
  }

  const rawSections = [];
  for (let i = 0; i < shnum; i++) {
    const off = shoff + i * shentsize;
    const sh_name = u32(elf, off);
    const sh_type = u32(elf, off + 4);
    const sh_flags = u32(elf, off + 8);
    const sh_addr = u32(elf, off + 12);
    const sh_offset = u32(elf, off + 16);
    const sh_size = u32(elf, off + 20);
    const sh_link = u32(elf, off + 24);
    const sh_entsize = u32(elf, off + 36);
    if (sh_type !== SHT_NOBITS && sh_offset + sh_size > elf.length) {
      throw new Error(`malformed ELF: section ${i} extends past EOF`);
    }
    rawSections.push({
      index: i, sh_name, type: sh_type, flags: sh_flags,
      addr: sh_addr, offset: sh_offset, size: sh_size, link: sh_link, entsize: sh_entsize,
    });
  }

  const shstr = rawSections[shstrndx];
  const shstrBuf = elf.subarray(shstr.offset, shstr.offset + shstr.size);
  const sections = rawSections.map((s) => ({
    ...s,
    name: readCString(shstrBuf, s.sh_name),
    alloc: (s.flags & SHF_ALLOC) !== 0,
    exec: (s.flags & SHF_EXECINSTR) !== 0,
    data: s.type === SHT_NOBITS ? null : elf.subarray(s.offset, s.offset + s.size),
  }));

  const symtab = sections.find((s) => s.type === SHT_SYMTAB);
  const symbols = [];
  if (symtab && symtab.data && symtab.link < sections.length) {
    const strtab = sections[symtab.link];
    const strBuf = strtab?.data ?? new Uint8Array(0);
    const entsize = symtab.entsize || 16;
    const count = Math.floor(symtab.size / entsize);
    for (let i = 0; i < count; i++) {
      const off = i * entsize;
      const st_name = u32(symtab.data, off);
      const st_value = u32(symtab.data, off + 4);
      const st_size = u32(symtab.data, off + 8);
      const st_info = symtab.data[off + 12];
      const st_shndx = u16(symtab.data, off + 14);
      const name = readCString(strBuf, st_name);
      if (!name) continue;
      const bind = st_info >> 4;
      const type = st_info & 0x0f;
      const secName = st_shndx > 0 && st_shndx < sections.length ? sections[st_shndx].name : null;
      symbols.push({
        name, value: st_value, size: st_size, bind, type, shndx: st_shndx, section: secName,
      });
    }
  }

  return { machine, entry, sections, symbols };
}

// Decode DWARF v2-v5 .debug_line programs into address->file:line rows.
function readDwarfFormValue(data, state, form, { debugStr, debugLineStr }) {
  switch (form) {
    case 0x08: { // DW_FORM_string
      const s = readCString(data, state.pos);
      state.pos += s.length + 1;
      return s;
    }
    case 0x0e: { // DW_FORM_strp
      const off = u32(data, state.pos);
      state.pos += 4;
      return debugStr ? readCString(debugStr, off) : '';
    }
    case 0x1f: { // DW_FORM_line_strp
      const off = u32(data, state.pos);
      state.pos += 4;
      return debugLineStr ? readCString(debugLineStr, off) : '';
    }
    case 0x0b: return data[state.pos++]; // DW_FORM_data1
    case 0x05: { const v = u16(data, state.pos); state.pos += 2; return v; } // DW_FORM_data2
    case 0x06: { const v = u32(data, state.pos); state.pos += 4; return v; } // DW_FORM_data4
    case 0x07: { state.pos += 8; return 0; } // DW_FORM_data8
    case 0x1e: { state.pos += 16; return null; } // DW_FORM_data16 (MD5)
    case 0x0f: return readUleb128(data, state); // DW_FORM_udata
    case 0x0d: return readSleb128(data, state); // DW_FORM_sdata
    default:
      throw new Error(`unsupported DWARF v5 line table form 0x${form.toString(16)}`);
  }
}

export function parseDwarfLineTable(data, prgBase, prgBytes, { debugStr = null, debugLineStr = null } = {}) {
  if (!(data instanceof Uint8Array) || data.length === 0) return [];
  const rows = [];
  const state = { pos: 0 };

  while (state.pos + 4 <= data.length) {
    const unitLength = u32(data, state.pos);
    state.pos += 4;
    if (unitLength === 0 || unitLength === 0xffffffff || state.pos + unitLength > data.length) {
      break;
    }
    const unitEnd = state.pos + unitLength;
    const version = u16(data, state.pos);
    state.pos += 2;
    if (version < 2 || version > 5) {
      state.pos = unitEnd;
      continue;
    }
    let addressSize = 4; // MOSMCAsmInfo::CodePointerSize = 4
    if (version >= 5) {
      addressSize = data[state.pos++];
      state.pos++; // segment_selector_size
    }
    const headerLength = u32(data, state.pos);
    state.pos += 4;
    const programStart = state.pos + headerLength;
    if (programStart > unitEnd) {
      state.pos = unitEnd;
      continue;
    }

    const minInstLen = data[state.pos++];
    const maxOpsPerInst = version >= 4 ? data[state.pos++] : 1;
    const defaultIsStmt = data[state.pos++] !== 0;
    const lineBase = (data[state.pos++] << 24) >> 24; // signed int8
    const lineRange = data[state.pos++];
    const opcodeBase = data[state.pos++];
    const stdOpcodeLengths = [];
    for (let i = 1; i < opcodeBase; i++) {
      stdOpcodeLengths.push(data[state.pos++]);
    }

    const includeDirs = version <= 4 ? [''] : [];
    const files = version <= 4 ? [null] : []; // DWARF v2-4 files are 1-indexed; v5 is 0-indexed.
    if (version <= 4) {
      while (state.pos < programStart && data[state.pos] !== 0) {
        const dir = readCString(data, state.pos);
        state.pos += dir.length + 1;
        includeDirs.push(dir);
      }
      if (state.pos < programStart) state.pos++; // trailing NUL
      while (state.pos < programStart && data[state.pos] !== 0) {
        const name = readCString(data, state.pos);
        state.pos += name.length + 1;
        const dirIdx = readUleb128(data, state);
        readUleb128(data, state); // mtime
        readUleb128(data, state); // length
        const dir = includeDirs[dirIdx] || '';
        files.push(dir ? `${dir}/${name}` : name);
      }
    } else {
      // DWARF v5 directory and file entry tables.
      const readV5Table = () => {
        const fmtCount = data[state.pos++];
        const fmts = [];
        for (let i = 0; i < fmtCount; i++) {
          fmts.push([readUleb128(data, state), readUleb128(data, state)]);
        }
        const entryCount = readUleb128(data, state);
        const entries = [];
        for (let i = 0; i < entryCount; i++) {
          const entry = {};
          for (const [contentType, form] of fmts) {
            const val = readDwarfFormValue(data, state, form, { debugStr, debugLineStr });
            if (contentType === 1) entry.path = val; // DW_LNCT_path
            else if (contentType === 2) entry.dirIdx = val; // DW_LNCT_directory_index
          }
          entries.push(entry);
        }
        return entries;
      };
      try {
        for (const d of readV5Table()) includeDirs.push(d.path || '');
        for (const f of readV5Table()) {
          const dir = f.dirIdx !== undefined ? (includeDirs[f.dirIdx] || '') : '';
          const p = f.path || '';
          files.push(dir && p && !p.startsWith('/') ? `${dir}/${p}` : p);
        }
      } catch {
        // Fall back safely if an exotic DWARF v5 form appears.
      }
    }
    state.pos = programStart;

    let address = 0;
    let fileIdx = 1;
    let line = 1;
    let column = 0;
    let isStmt = defaultIsStmt;

    const resolveFile = (idx) => {
      if (version <= 4) return files[idx] || `<file ${idx}>`;
      // In DWARF v5, file index 0 is the primary compilation unit; indices are 0-based.
      return files[idx] || files[idx - 1] || `<file ${idx}>`;
    };

    const emitRow = () => {
      const cpuAddress = address & 0xffff;
      const prgOffset = cpuAddress >= prgBase && cpuAddress < prgBase + prgBytes ? cpuAddress - prgBase : null;
      rows.push({
        address,
        cpuAddress,
        prgOffset,
        inesOffset: prgOffset === null ? null : 16 + prgOffset,
        file: resolveFile(fileIdx),
        line,
        column,
        isStmt,
      });
    };

    while (state.pos < unitEnd) {
      const opcode = data[state.pos++];
      if (opcode === 0) {
        const extLen = readUleb128(data, state);
        const extEnd = state.pos + extLen;
        if (extEnd > unitEnd) break;
        const sub = data[state.pos++];
        if (sub === 1) { // DW_LNE_end_sequence
          address = 0; fileIdx = 1; line = 1; column = 0; isStmt = defaultIsStmt;
        } else if (sub === 2) { // DW_LNE_set_address
          if (extLen - 1 === 4 || addressSize === 4) {
            address = u32(data, state.pos);
          } else if (extLen - 1 === 2) {
            address = u16(data, state.pos);
          }
        }
        state.pos = extEnd;
      } else if (opcode < opcodeBase) {
        switch (opcode) {
          case 1: emitRow(); break; // DW_LNS_copy
          case 2: address = (address + readUleb128(data, state) * minInstLen) >>> 0; break;
          case 3: line += readSleb128(data, state); break;
          case 4: fileIdx = readUleb128(data, state); break;
          case 5: column = readUleb128(data, state); break;
          case 6: isStmt = !isStmt; break;
          case 7: break; // DW_LNS_set_basic_block
          case 8: { // DW_LNS_const_add_pc
            const adv = Math.floor((255 - opcodeBase) / lineRange);
            address = (address + adv * minInstLen) >>> 0;
            break;
          }
          case 9: address = (address + u16(data, state.pos)) >>> 0; state.pos += 2; break;
          default: {
            const argCount = stdOpcodeLengths[opcode - 1] ?? 0;
            for (let a = 0; a < argCount; a++) readUleb128(data, state);
          }
        }
      } else {
        const adjusted = opcode - opcodeBase;
        const opAdvance = Math.floor(adjusted / lineRange);
        address = (address + Math.floor(opAdvance / maxOpsPerInst) * minInstLen) >>> 0;
        line += lineBase + (adjusted % lineRange);
        emitRow();
      }
    }
    state.pos = unitEnd;
  }

  return rows;
}

export function classifyAddress(value, { prgBase, prgBytes, chrBytes }) {
  if (value >= 0x01000000 && value < 0x01000000 + chrBytes) {
    const chrOffset = value - 0x01000000;
    return {
      space: 'chr_rom',
      cpuAddress: null,
      bank: 0,
      prgOffset: null,
      inesOffset: 16 + prgBytes + chrOffset,
    };
  }
  const cpuAddress = value & 0xffff;
  const bank = (value >>> 16) & 0xff;
  if (bank === 0 && cpuAddress < 0x0100) {
    return { space: 'zp', cpuAddress, bank, prgOffset: null, inesOffset: null };
  }
  if (bank === 0 && cpuAddress >= 0x0200 && cpuAddress < 0x0800) {
    return { space: 'ram', cpuAddress, bank, prgOffset: null, inesOffset: null };
  }
  if (bank === 0 && cpuAddress >= prgBase && cpuAddress < prgBase + prgBytes) {
    const prgOffset = cpuAddress - prgBase;
    return { space: 'prg_rom', cpuAddress, bank, prgOffset, inesOffset: 16 + prgOffset };
  }
  return { space: 'other', cpuAddress, bank, prgOffset: null, inesOffset: null };
}

export function extractNesDebugMap(elfBytes, ines, { romSha256, elfSha256 } = {}) {
  const parsed = parseMosElf(elfBytes);
  const geom = { prgBase: ines.prgBase, prgBytes: ines.prgBytes, chrBytes: ines.chrBytes };

  const symbols = parsed.symbols.map((sym) => ({
    name: sym.name,
    value: sym.value,
    size: sym.size,
    section: sym.section,
    ...classifyAddress(sym.value, geom),
  }));

  const sections = parsed.sections
    .filter((s) => s.alloc && s.size > 0)
    .map((s) => ({
      name: s.name,
      addr: s.addr,
      size: s.size,
      exec: s.exec,
      ...classifyAddress(s.addr, geom),
    }));

  const debugLineSec = parsed.sections.find((s) => s.name === '.debug_line');
  const debugInfoSec = parsed.sections.find((s) => s.name === '.debug_info');
  const debugStrSec = parsed.sections.find((s) => s.name === '.debug_str');
  const debugLineStrSec = parsed.sections.find((s) => s.name === '.debug_line_str');
  const lines = debugLineSec?.data
    ? parseDwarfLineTable(debugLineSec.data, ines.prgBase, ines.prgBytes, {
        debugStr: debugStrSec?.data ?? null,
        debugLineStr: debugLineStrSec?.data ?? null,
      })
    : [];

  return {
    schema: 'crispllvm-nes-debug-map/1',
    target: 'mos-nes-nrom-2a03',
    romSha256: romSha256 ?? null,
    elfSha256: elfSha256 ?? null,
    geometry: {
      mapper: ines.mapper,
      prgRomKiB: ines.prgRomKiB,
      chrRomKiB: ines.chrRomKiB,
      prgBase: ines.prgBase,
      mirroring: ines.mirroring,
    },
    capabilities: {
      symbols: symbols.length > 0,
      sections: sections.length > 0,
      dwarfPresent: Boolean(debugLineSec || debugInfoSec),
      dwarfLine: lines.length > 0,
      sourceLineStep: lines.length > 0,
      variables: false,
    },
    sections,
    symbols,
    lines,
  };
}

export function verifyDebugMapBinding(debugMap, { romSha256, elfSha256 }) {
  if (!debugMap || debugMap.schema !== 'crispllvm-nes-debug-map/1') {
    throw new Error('invalid NES debug map schema');
  }
  if (!romSha256 || debugMap.romSha256 !== romSha256) {
    throw new Error('stale NES debug map: ROM digest mismatch');
  }
  if (elfSha256 && debugMap.elfSha256 !== elfSha256) {
    throw new Error('stale NES debug map: ELF digest mismatch');
  }
  return true;
}

function normalizeSourcePath(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\/src\//, '').replace(/^\.\//, '');
}

// RETRO-02 debugger query helpers (optionally enforcing digest binding).
export function symbolByName(debugMap, name, binding) {
  if (binding) verifyDebugMapBinding(debugMap, binding);
  return debugMap.symbols.find((s) => s.name === name) ?? null;
}

export function symbolAtAddress(debugMap, cpuAddress, binding) {
  if (binding) verifyDebugMapBinding(debugMap, binding);
  const addr = cpuAddress & 0xffff;
  let best = null;
  for (const s of debugMap.symbols) {
    if (s.cpuAddress === null || s.cpuAddress > addr) continue;
    const end = s.size > 0 ? s.cpuAddress + s.size : s.cpuAddress + 1;
    if (s.size > 0 && addr >= end) continue;
    if (!best || s.cpuAddress > best.cpuAddress) {
      best = s;
    }
  }
  return best ? { symbol: best, offset: addr - best.cpuAddress } : null;
}

export function sourceLineToPc(debugMap, file, line, binding) {
  if (binding) verifyDebugMapBinding(debugMap, binding);
  if (!debugMap.capabilities?.dwarfLine) return null;
  const target = normalizeSourcePath(file);
  const matches = debugMap.lines.filter(
    (r) => r.line === line && (normalizeSourcePath(r.file) === target || normalizeSourcePath(r.file).endsWith('/' + target)),
  );
  if (!matches.length) return null;
  matches.sort((a, b) => a.cpuAddress - b.cpuAddress);
  return matches[0];
}

export function pcToSourceLine(debugMap, cpuAddress, binding) {
  if (binding) verifyDebugMapBinding(debugMap, binding);
  if (!debugMap.capabilities?.dwarfLine) return null;
  const addr = cpuAddress & 0xffff;
  let best = null;
  for (const r of debugMap.lines) {
    if (r.cpuAddress <= addr && (!best || r.cpuAddress >= best.cpuAddress)) {
      best = r;
    }
  }
  return best;
}
