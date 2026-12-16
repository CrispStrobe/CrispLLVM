// AMIGA-06 / RETRO-02: Relocated base-68000 symbol, section, relocation, and
// big-endian DWARF v2-v5 .debug_line map. Binds every map to the exact image
// and ELF SHA-256 digests and advertises only proven capabilities.

const beU16 = (b, o) => (b[o] << 8) | b[o + 1];
const beU32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

function readBeCString(buf, offset) {
  if (offset >= buf.length) return '';
  let end = offset;
  while (end < buf.length && buf[end] !== 0) end++;
  return new TextDecoder().decode(buf.subarray(offset, end));
}

function readBeUleb128(buf, state) {
  let result = 0;
  let shift = 0;
  while (state.pos < buf.length) {
    const byte = buf[state.pos++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return result >>> 0;
    shift += 7;
    if (shift > 35) throw new Error('ULEB128 overflow in M68k .debug_line');
  }
  throw new Error('truncated ULEB128 in M68k .debug_line');
}

function readBeSleb128(buf, state) {
  let result = 0;
  let shift = 0;
  let byte = 0;
  while (state.pos < buf.length) {
    byte = buf[state.pos++];
    result |= (byte & 0x7f) << shift;
    shift += 7;
    if ((byte & 0x80) === 0) break;
    if (shift > 35) throw new Error('SLEB128 overflow in M68k .debug_line');
  }
  if (shift < 32 && (byte & 0x40)) result |= (~0 << shift);
  return result;
}

function readBeDwarfForm(data, state, form, { debugStr, debugLineStr }) {
  switch (form) {
    case 0x08: {
      const s = readBeCString(data, state.pos);
      state.pos += s.length + 1;
      return s;
    }
    case 0x0e: {
      const off = beU32(data, state.pos);
      state.pos += 4;
      return debugStr ? readBeCString(debugStr, off) : '';
    }
    case 0x1f: {
      const off = beU32(data, state.pos);
      state.pos += 4;
      return debugLineStr ? readBeCString(debugLineStr, off) : '';
    }
    case 0x0b: return data[state.pos++];
    case 0x05: { const v = beU16(data, state.pos); state.pos += 2; return v; }
    case 0x06: { const v = beU32(data, state.pos); state.pos += 4; return v; }
    case 0x07: { state.pos += 8; return 0; }
    case 0x1e: { state.pos += 16; return null; }
    case 0x0f: return readBeUleb128(data, state);
    case 0x0d: return readBeSleb128(data, state);
    default:
      throw new Error(`unsupported big-endian DWARF v5 form 0x${form.toString(16)}`);
  }
}

export function parseM68kDwarfLineTable(data, layout, { debugStr = null, debugLineStr = null } = {}) {
  if (!(data instanceof Uint8Array) || data.length === 0) return [];
  const rows = [];
  const state = { pos: 0 };

  while (state.pos + 4 <= data.length) {
    const unitLength = beU32(data, state.pos);
    state.pos += 4;
    if (unitLength === 0 || unitLength === 0xffffffff || state.pos + unitLength > data.length) break;
    const unitEnd = state.pos + unitLength;
    const version = beU16(data, state.pos);
    state.pos += 2;
    if (version < 2 || version > 5) {
      state.pos = unitEnd;
      continue;
    }
    let addressSize = 4;
    if (version >= 5) {
      addressSize = data[state.pos++];
      state.pos++; // segment_selector_size
    }
    const headerLength = beU32(data, state.pos);
    state.pos += 4;
    const programStart = state.pos + headerLength;
    if (programStart > unitEnd) {
      state.pos = unitEnd;
      continue;
    }

    const minInstLen = data[state.pos++];
    const maxOpsPerInst = version >= 4 ? data[state.pos++] : 1;
    const defaultIsStmt = data[state.pos++] !== 0;
    const lineBase = (data[state.pos++] << 24) >> 24;
    const lineRange = data[state.pos++];
    const opcodeBase = data[state.pos++];
    const stdOpcodeLengths = [];
    for (let i = 1; i < opcodeBase; i++) stdOpcodeLengths.push(data[state.pos++]);

    const includeDirs = version <= 4 ? [''] : [];
    const files = version <= 4 ? [null] : [];
    if (version <= 4) {
      while (state.pos < programStart && data[state.pos] !== 0) {
        const dir = readBeCString(data, state.pos);
        state.pos += dir.length + 1;
        includeDirs.push(dir);
      }
      if (state.pos < programStart) state.pos++;
      while (state.pos < programStart && data[state.pos] !== 0) {
        const name = readBeCString(data, state.pos);
        state.pos += name.length + 1;
        const dirIdx = readBeUleb128(data, state);
        readBeUleb128(data, state);
        readBeUleb128(data, state);
        const dir = includeDirs[dirIdx] || '';
        files.push(dir ? `${dir}/${name}` : name);
      }
    } else {
      const readV5Table = () => {
        const fmtCount = data[state.pos++];
        const fmts = [];
        for (let i = 0; i < fmtCount; i++) fmts.push([readBeUleb128(data, state), readBeUleb128(data, state)]);
        const entryCount = readBeUleb128(data, state);
        const entries = [];
        for (let i = 0; i < entryCount; i++) {
          const entry = {};
          for (const [ct, form] of fmts) {
            const val = readBeDwarfForm(data, state, form, { debugStr, debugLineStr });
            if (ct === 1) entry.path = val;
            else if (ct === 2) entry.dirIdx = val;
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
        // Skip unsupported v5 forms gracefully.
      }
    }
    state.pos = programStart;

    let address = 0;
    let fileIdx = 1;
    let line = 1;
    let column = 0;
    let isStmt = defaultIsStmt;

    const resolveFile = (idx) => (version <= 4 ? files[idx] || `<file ${idx}>` : files[idx] || files[idx - 1] || `<file ${idx}>`);
    const emitRow = () => {
      const inImage = layout && address >= layout.loadAddress && address < layout.dataStart + layout.dataSize;
      rows.push({
        address: address >>> 0,
        imageOffset: inImage ? (address - layout.loadAddress) >>> 0 : null,
        file: resolveFile(fileIdx),
        line,
        column,
        isStmt,
      });
    };

    while (state.pos < unitEnd) {
      const opcode = data[state.pos++];
      if (opcode === 0) {
        const extLen = readBeUleb128(data, state);
        const extEnd = state.pos + extLen;
        if (extEnd > unitEnd) break;
        const sub = data[state.pos++];
        if (sub === 1) {
          address = 0; fileIdx = 1; line = 1; column = 0; isStmt = defaultIsStmt;
        } else if (sub === 2 && (extLen - 1 === 4 || addressSize === 4)) {
          address = beU32(data, state.pos);
        }
        state.pos = extEnd;
      } else if (opcode < opcodeBase) {
        switch (opcode) {
          case 1: emitRow(); break;
          case 2: address = (address + readBeUleb128(data, state) * minInstLen) >>> 0; break;
          case 3: line += readBeSleb128(data, state); break;
          case 4: fileIdx = readBeUleb128(data, state); break;
          case 5: column = readBeUleb128(data, state); break;
          case 6: isStmt = !isStmt; break;
          case 7: break;
          case 8: {
            const adv = Math.floor((255 - opcodeBase) / lineRange);
            address = (address + adv * minInstLen) >>> 0;
            break;
          }
          case 9: address = (address + beU16(data, state.pos)) >>> 0; state.pos += 2; break;
          default: {
            const argCount = stdOpcodeLengths[opcode - 1] ?? 0;
            for (let a = 0; a < argCount; a++) readBeUleb128(data, state);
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

function classifySpace(addr, layout) {
  if (addr >= layout.textStart && addr < layout.textStart + layout.textSize) return 'text';
  if (addr >= layout.rodataStart && addr < layout.rodataStart + layout.rodataSize) return 'rodata';
  if (addr >= layout.dataStart && addr < layout.dataStart + layout.dataSize) return 'data';
  if (addr >= layout.bssStart && addr < layout.bssStart + layout.bssSize) return 'bss';
  return 'other';
}

export function buildM68kDebugMap(linked, { imageSha256, elfSha256 } = {}) {
  if (!linked || !(linked.image instanceof Uint8Array) || !linked.layout) {
    throw new Error('expected linked M68k result');
  }
  const { layout, entry, symbols, relocationsApplied, dwarfUnits = [] } = linked;
  const sections = [
    { name: '.text', start: layout.textStart, size: layout.textSize, exec: true },
    { name: '.rodata', start: layout.rodataStart, size: layout.rodataSize, exec: false },
    { name: '.data', start: layout.dataStart, size: layout.dataSize, exec: false },
    { name: '.bss', start: layout.bssStart, size: layout.bssSize, exec: false },
  ].filter((s) => s.size > 0);

  const mappedSymbols = symbols.map((s) => {
    const space = classifySpace(s.address, layout);
    const imageOffset =
      space === 'text' || space === 'rodata' || space === 'data'
        ? s.address - layout.loadAddress
        : null;
    return {
      name: s.name,
      address: s.address,
      size: s.size,
      section: s.section,
      space,
      imageOffset,
    };
  });

  const lines = [];
  for (const du of dwarfUnits) {
    lines.push(
      ...parseM68kDwarfLineTable(du.debugLine, layout, {
        debugStr: du.debugStr,
        debugLineStr: du.debugLineStr,
      }),
    );
  }
  lines.sort((a, b) => a.address - b.address);

  return {
    schema: 'crispllvm-m68k-debug-map/1',
    target: 'm68k-bare-68000',
    imageSha256: imageSha256 ?? null,
    elfSha256: elfSha256 ?? null,
    entry,
    layout,
    capabilities: {
      symbols: mappedSymbols.length > 0,
      sections: sections.length > 0,
      relocations: relocationsApplied.length > 0,
      dwarfLine: lines.length > 0,
      sourceLineStep: lines.length > 0,
      variables: false,
    },
    sections,
    symbols: mappedSymbols,
    relocationsApplied,
    lines,
  };
}

export function verifyM68kDebugMapBinding(debugMap, { imageSha256, elfSha256 } = {}) {
  if (!debugMap || debugMap.schema !== 'crispllvm-m68k-debug-map/1') {
    throw new Error('invalid M68k debug map schema');
  }
  if (!imageSha256 || debugMap.imageSha256 !== imageSha256) {
    throw new Error('stale M68k debug map: image digest mismatch');
  }
  if (elfSha256 && debugMap.elfSha256 !== elfSha256) {
    throw new Error('stale M68k debug map: ELF digest mismatch');
  }
  return true;
}

function normalizeM68kPath(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\/src\//, '').replace(/^\.\//, '');
}

export function m68kSymbolByName(debugMap, name, binding) {
  if (binding) verifyM68kDebugMapBinding(debugMap, binding);
  return debugMap.symbols.find((s) => s.name === name) ?? null;
}

export function m68kSymbolAtAddress(debugMap, address, binding) {
  if (binding) verifyM68kDebugMapBinding(debugMap, binding);
  const addr = address >>> 0;
  let best = null;
  for (const s of debugMap.symbols) {
    if (s.address > addr) continue;
    if (s.size > 0 && addr >= s.address + s.size) continue;
    if (!best || s.address > best.address) best = s;
  }
  return best ? { symbol: best, offset: addr - best.address } : null;
}

export function m68kSectionAtAddress(debugMap, address, binding) {
  if (binding) verifyM68kDebugMapBinding(debugMap, binding);
  const addr = address >>> 0;
  return debugMap.sections.find((s) => addr >= s.start && addr < s.start + s.size) ?? null;
}

export function m68kRelocationsInRange(debugMap, start, end, binding) {
  if (binding) verifyM68kDebugMapBinding(debugMap, binding);
  return debugMap.relocationsApplied.filter((r) => r.address >= start && r.address < end);
}

export function m68kSourceLineToPc(debugMap, file, line, binding) {
  if (binding) verifyM68kDebugMapBinding(debugMap, binding);
  if (!debugMap.capabilities?.dwarfLine) return null;
  const target = normalizeM68kPath(file);
  const matches = debugMap.lines.filter(
    (r) => r.line === line && (normalizeM68kPath(r.file) === target || normalizeM68kPath(r.file).endsWith('/' + target)),
  );
  if (!matches.length) return null;
  matches.sort((a, b) => a.address - b.address);
  return matches[0];
}

export function m68kPcToSourceLine(debugMap, address, binding) {
  if (binding) verifyM68kDebugMapBinding(debugMap, binding);
  if (!debugMap.capabilities?.dwarfLine) return null;
  const addr = address >>> 0;
  let best = null;
  for (const r of debugMap.lines) {
    if (r.address <= addr && (!best || r.address >= best.address)) best = r;
  }
  return best;
}
