// Test-only DWARF 4 reader for the single-unit RV32 -O0 qualification. Parse
// the linked bytes, including any address changes from RISC-V relaxation.
// Only statement rows and signed 32-bit stack variables are needed here.
// Unsupported encodings fail the test rather than guessing frame offsets.
import { posix } from 'node:path';

// DW_AT and DW_TAG codes used by the fixture.
const AT = { location: 0x02, name: 0x03, byteSize: 0x0b, stmtList: 0x10, lowPc: 0x11, highPc: 0x12,
  compDir: 0x1b, encoding: 0x3e, frameBase: 0x40, type: 0x49 };
const TAG = { parameter: 0x05, block: 0x0b, typedef: 0x16, baseType: 0x24, subprogram: 0x2e, variable: 0x34 };

class Reader {
  constructor(bytes) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pos = 0;
  }
  u8() { return this.view.getUint8(this.pos++); }
  u16() { const v = this.view.getUint16(this.pos, true); this.pos += 2; return v; }
  u32() { const v = this.view.getUint32(this.pos, true); this.pos += 4; return v; }
  take(length) {
    const start = this.pos;
    if (start + length > this.bytes.length) throw new Error('truncated DWARF record');
    this.pos += length;
    return new Reader(this.bytes.subarray(start, this.pos));
  }
  string() {
    const end = this.bytes.indexOf(0, this.pos);
    if (end < 0) throw new Error('unterminated DWARF string');
    const value = new TextDecoder().decode(this.bytes.subarray(this.pos, end));
    this.pos = end + 1;
    return value;
  }
  leb(signed = false) {
    let n = 0;
    for (let shift = 0; shift < 32; shift += 7) {
      const b = this.u8();
      n += (b & 127) * 2 ** shift;
      if (!(b & 128)) return signed && (b & 64) ? n - 2 ** (shift + 7) : n;
    }
    throw new Error('oversized DWARF integer');
  }
}

function sections(elf) {
  const v = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
  if (v.getUint32(0) !== 0x7f454c46 || elf[4] !== 1 || elf[5] !== 1 || v.getUint16(18, true) !== 243) {
    throw new Error('expected a little-endian RV32 ELF');
  }
  const header = (i) => v.getUint32(32, true) + i * v.getUint16(46, true);
  const section = (i) => {
    const start = v.getUint32(header(i) + 16, true), length = v.getUint32(header(i) + 20, true);
    if (start + length > elf.length) throw new Error('truncated ELF section');
    return new Reader(elf.subarray(start, start + length));
  };
  const names = section(v.getUint16(50, true));
  const out = {};
  for (let i = 0; i < v.getUint16(48, true); i++) {
    names.pos = v.getUint32(header(i), true);
    const name = names.string();
    if (name.startsWith('.debug_')) out[name.slice(7)] = section(i);
  }
  return out;
}

// DW_FORMs emitted by Clang for these units. Addresses and references are 32-bit.
function attribute(info, str, form) {
  switch (form) {
    case 0x01: case 0x06: case 0x13: case 0x17: return info.u32();
    case 0x05: return info.u16();
    case 0x0b: return info.u8();
    case 0x0e: str.pos = info.u32(); return str.string();
    case 0x18: return info.take(info.leb());
    case 0x19: return true;
    default: throw new Error('unsupported DWARF form ' + form);
  }
}

function entries({ info, abbrev, str }) {
  if (info.u32() + 4 !== info.bytes.length || info.u16() !== 4) throw new Error('expected one DWARF 4 compilation unit');
  abbrev.pos = info.u32();
  if (info.u8() !== 4) throw new Error('expected four-byte addresses');
  const codes = new Map();
  for (let id; (id = abbrev.leb()); ) {
    const tag = abbrev.leb(), children = abbrev.u8(), attrs = [];
    for (;;) {
      const key = abbrev.leb(), form = abbrev.leb();
      if (!key && !form) break;
      if (key === AT.highPc && form !== 0x06) throw new Error('expected DW_AT_high_pc as a 32-bit offset');
      attrs.push([key, form]);
    }
    codes.set(id, { tag, children, attrs });
  }
  const dies = new Map(), parents = [];
  while (info.pos < info.bytes.length) {
    const offset = info.pos, code = info.leb();
    if (!code) { parents.pop(); continue; }
    if (!codes.has(code)) throw new Error('unknown DWARF abbreviation ' + code);
    const { tag, children, attrs } = codes.get(code);
    const fields = {};
    for (const [key, form] of attrs) fields[key] = attribute(info, str, form);
    const die = { tag, fields, name: fields[AT.name], parent: parents.at(-1),
      start: fields[AT.lowPc], end: fields[AT.lowPc] + fields[AT.highPc] };
    if (children) parents.push(die);
    dies.set(offset, die);
  }
  return dies;
}

// DWARF line state machine, DWARF 4 §6.2. Ignore columns, ISA and discriminators.
function statements(line, unit) {
  line.pos = unit.fields[AT.stmtList];
  const program = line.take(line.u32());
  if (program.u16() !== 4) throw new Error('expected a DWARF 4 line table');
  const header = program.take(program.u32()), scale = header.u8();
  if (header.u8() !== 1) throw new Error('expected one operation per instruction');
  const initial = !!header.u8(), base = (header.u8() << 24) >> 24, range = header.u8(), first = header.u8();
  const operands = header.take(first - 1).bytes;
  const dirs = [unit.fields[AT.compDir]], files = [null];
  for (let dir; (dir = header.string()); ) dirs.push(posix.resolve(dirs[0], dir));
  for (let file; (file = header.string()); ) {
    files.push(posix.resolve(dirs[header.leb()], file));
    header.leb(); header.leb(); // timestamp, size
  }
  const rows = new Map();
  let pc = 0, file = 1, number = 1, stmt = initial, prologueEnd = false;
  const emit = () => {
    if (stmt && number) rows.set(pc, { file: files[file], line: number, pc, prologueEnd });
    prologueEnd = false;
  };
  while (program.pos < program.bytes.length) {
    const op = program.u8();
    if (!op) {
      const ext = program.take(program.leb()), id = ext.u8();
      if (id === 1) { pc = 0; file = 1; number = 1; stmt = initial; prologueEnd = false; }
      else if (id === 2) pc = ext.u32();
      else if (id !== 4) throw new Error('unsupported extended line opcode ' + id);
    } else if (op >= first) {
      pc += Math.floor((op - first) / range) * scale;
      number += base + (op - first) % range;
      emit();
    } else {
      switch (op) {
        case 1: emit(); break;
        case 2: pc += program.leb() * scale; break;
        case 3: number += program.leb(true); break;
        case 4: file = program.leb(); break;
        case 6: stmt = !stmt; break;
        case 8: pc += Math.floor((255 - first) / range) * scale; break;
        case 9: pc += program.u16(); break;
        case 10: prologueEnd = true; break;
        default: for (let i = 0; i < operands[op - 1]; i++) program.leb();
      }
    }
  }
  return rows;
}

// DW_OP_bregN or DW_OP_fbreg with a DW_OP_regN frame base.
function slot(expr, base) {
  const op = expr.u8();
  const reg = op === 0x91 && base.bytes.length === 1 ? base.bytes[0] - 0x50 : op - 0x70;
  const offset = expr.leb(true);
  if (reg < 0 || reg > 31 || expr.pos !== expr.bytes.length) throw new Error('unsupported RV32 location expression');
  return { reg, offset };
}

export function rv32DebugInfo(elf) {
  const sectionsByName = sections(elf);
  if (!sectionsByName.info) return new Map();
  const dies = entries(sectionsByName), [unit] = dies.values();
  const rows = statements(sectionsByName.line, unit);
  const contains = (scope, pc) => scope.start <= pc && pc < scope.end;
  for (const die of dies.values()) {
    if (die.tag === TAG.subprogram) {
      // A function's entry row can precede register saves and spills. Stop
      // at the first statement after the prologue or later to read slots.
      const first = [...rows.values()].find((r) => contains(die, r.pc) && r.prologueEnd);
      if (!first) throw new Error('missing prologue_end for ' + die.name);
      for (const row of rows.values()) if (contains(die, row.pc)) {
        if (row.pc < first.pc) { rows.delete(row.pc); continue; }
        row.function = die.name;
        row.slots = [];
      }
    } else if (die.tag === TAG.variable || die.tag === TAG.parameter) {
      let fn = die.parent;
      while (fn?.tag === TAG.block) fn = fn.parent;
      if (fn?.tag !== TAG.subprogram) continue;
      let type = dies.get(die.fields[AT.type]);
      if (type?.tag === TAG.typedef) type = dies.get(type.fields[AT.type]);
      if (type?.tag !== TAG.baseType || type.fields[AT.encoding] !== 5 || type.fields[AT.byteSize] !== 4) {
        throw new Error('expected a signed 32-bit local');
      }
      const location = slot(die.fields[AT.location], fn.fields[AT.frameBase]);
      for (const row of rows.values()) if (contains(fn, row.pc) && contains(die.parent, row.pc)) {
        row.slots.push({ name: die.name, ...location });
      }
    }
  }
  return rows;
}
