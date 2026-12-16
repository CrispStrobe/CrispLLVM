// AMIGA-06 / RETRO-02: Relocated base-68000 symbol, section, and relocation map.
// Binds every map to the exact flat-image SHA-256 for stale-map rejection and
// advertises only proven capabilities (no DWARF line/variable claim yet).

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
  const { layout, entry, symbols, relocationsApplied } = linked;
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
      dwarfLine: false,
      sourceLineStep: false,
      variables: false,
    },
    sections,
    symbols: mappedSymbols,
    relocationsApplied,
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
