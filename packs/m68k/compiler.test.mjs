import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileM68k, flags, target } from './compiler.mjs';
import { EM_68K, R_68K_32 } from './linker.mjs';

function makeObj({ text, symbols, relas = [] }) {
  const enc = new TextEncoder();
  const strPool = [0];
  const shstrPool = [0];
  const addStr = (pool, s) => {
    const o = pool.length;
    for (const b of enc.encode(s)) pool.push(b);
    pool.push(0);
    return o;
  };
  const allSyms = [{ name: '', value: 0, size: 0, bind: 0, type: 0, shndx: 0 }, ...symbols];
  const symBuf = new Uint8Array(allSyms.length * 16);
  const symDv = new DataView(symBuf.buffer);
  for (let i = 0; i < allSyms.length; i++) {
    const s = allSyms[i];
    const o = i * 16;
    symDv.setUint32(o, s.name ? addStr(strPool, s.name) : 0, false);
    symDv.setUint32(o + 4, s.value >>> 0, false);
    symDv.setUint32(o + 8, s.size >>> 0, false);
    symBuf[o + 12] = ((s.bind & 0xf) << 4) | (s.type & 0xf);
    symDv.setUint16(o + 14, s.shndx, false);
  }
  const strBuf = new Uint8Array(strPool);
  const relaBuf = new Uint8Array(relas.length * 12);
  const relaDv = new DataView(relaBuf.buffer);
  for (let i = 0; i < relas.length; i++) {
    const r = relas[i];
    const o = i * 12;
    relaDv.setUint32(o, r.offset >>> 0, false);
    relaDv.setUint32(o + 4, (((r.sym & 0xffffff) << 8) | (r.type & 0xff)) >>> 0, false);
    relaDv.setInt32(o + 8, r.addend | 0, false);
  }
  const secDefs = [
    { name: '', type: 0, flags: 0, data: new Uint8Array(0), link: 0, info: 0, align: 0, entsize: 0 },
    { name: '.text', type: 1, flags: 0x6, data: text, link: 0, info: 0, align: 2, entsize: 0 },
    { name: '.rela.text', type: 4, flags: 0, data: relaBuf, link: 3, info: 1, align: 4, entsize: 12 },
    { name: '.symtab', type: 2, flags: 0, data: symBuf, link: 4, info: 1, align: 4, entsize: 16 },
    { name: '.strtab', type: 3, flags: 0, data: strBuf, link: 0, info: 0, align: 1, entsize: 0 },
    { name: '.shstrtab', type: 3, flags: 0, data: new Uint8Array(0), link: 0, info: 0, align: 1, entsize: 0 },
  ];
  const nameOffs = secDefs.map((s) => (s.name ? addStr(shstrPool, s.name) : 0));
  secDefs[5].data = new Uint8Array(shstrPool);

  let off = 52;
  const offs = secDefs.map((s) => { const cur = off; off += s.data.length; return cur; });
  const shoff = off;
  const elf = new Uint8Array(shoff + secDefs.length * 40);
  const dv = new DataView(elf.buffer);
  elf.set([0x7f, 0x45, 0x4c, 0x46, 1, 2, 1], 0);
  dv.setUint16(16, 1, false);
  dv.setUint16(18, EM_68K, false);
  dv.setUint32(20, 1, false);
  dv.setUint32(32, shoff, false);
  dv.setUint16(40, 52, false);
  dv.setUint16(46, 40, false);
  dv.setUint16(48, secDefs.length, false);
  dv.setUint16(50, 5, false);
  for (let i = 0; i < secDefs.length; i++) {
    const s = secDefs[i];
    elf.set(s.data, offs[i]);
    const h = shoff + i * 40;
    dv.setUint32(h, nameOffs[i], false);
    dv.setUint32(h + 4, s.type, false);
    dv.setUint32(h + 8, s.flags, false);
    dv.setUint32(h + 16, offs[i], false);
    dv.setUint32(h + 20, s.data.length, false);
    dv.setUint32(h + 24, s.link, false);
    dv.setUint32(h + 28, s.info, false);
    dv.setUint32(h + 32, s.align, false);
    dv.setUint32(h + 36, s.entsize, false);
  }
  return elf;
}

test('AMIGA-06 M68k compiler driver passes base-68000 non-PIC flags and links crt0 + user units', async () => {
  assert.ok(flags.includes('-mcpu=M68000'));
  assert.ok(flags.includes('-fno-pic'));
  assert.ok(flags.includes('-fno-pie'));

  const crt0 = makeObj({
    text: new Uint8Array([0x4e, 0xb9, 0x00, 0x00, 0x00, 0x00, 0x60, 0xfe]), // JSR main; BRA.S .
    symbols: [
      { name: '_start', value: 0, size: 8, bind: 1, type: 2, shndx: 1 },
      { name: 'main', value: 0, size: 0, bind: 1, type: 0, shndx: 0 },
    ],
    relas: [{ offset: 2, sym: 2, type: R_68K_32, addend: 0 }],
  });
  const mainObj = makeObj({
    text: new Uint8Array([0x70, 0x2a, 0x4e, 0x75]), // MOVEQ #42, D0; RTS
    symbols: [{ name: 'main', value: 0, size: 4, bind: 1, type: 2, shndx: 1 }],
  });

  const seenArgs = [];
  const tc = {
    runtimeFiles: { [`${target}/crt0.o`]: crt0 },
    async run(_tool, args, _inputs, outputs) {
      seenArgs.push(args);
      return { exitCode: 0, aborted: false, stderr: '', runMs: 5, memoryBytes: 512, files: { [outputs[0]]: mainObj } };
    },
  };

  const out = await compileM68k(tc, { 'main.c': 'int main(void) { return 42; }' }, {
    opt: '-Os',
    loadAddress: 0x00004000,
  });
  assert.equal(seenArgs.length, 1);
  assert.ok(seenArgs[0].includes('-mcpu=M68000'));
  assert.ok(seenArgs[0].includes('-Os'));
  assert.equal(out.entry, 0x00004000);
  const dv = new DataView(out.image.buffer);
  assert.equal(dv.getUint32(2, false), 0x00004008); // JSR target relocated to main at 0x4008
});

test('AMIGA-06 M68k compiler driver rejects missing crt0, bad optimization mode, odd loadAddress, C++ and HUNK/AmigaOS claims', async () => {
  const tc = { runtimeFiles: {}, async run() { throw new Error('should not invoke'); } };
  await assert.rejects(compileM68k(tc, { 'main.c': 'int main(void){return 0;}' }), /missing M68k runtime member crt0\.o/);
  await assert.rejects(compileM68k(tc, { 'main.c': 'int main(void){return 0;}' }, { opt: '-O3' }), /unsupported M68k optimization mode/);
  await assert.rejects(compileM68k(tc, { 'main.c': 'int main(void){return 0;}' }, { loadAddress: 0x1001 }), /even address/);
  await assert.rejects(compileM68k(tc, { 'main.cpp': 'int main(){return 0;}' }), /does not support C\+\+/);
  await assert.rejects(compileM68k(tc, { 'main.c': 'int main(void){return 0;}' }, { format: 'hunk' }), /ACK AMIGA-03/);
  await assert.rejects(compileM68k(tc, { 'main.c': 'int main(void){return 0;}' }, { osAbi: 'amigaos' }), /bare freestanding 68000 only/);
});

test('AMIGA-06 M68k compiler driver supports pure .S assembly projects with -Wa,-I.', async () => {
  const crt0 = makeObj({
    text: new Uint8Array([0x4e, 0xb9, 0x00, 0x00, 0x00, 0x00, 0x60, 0xfe]),
    symbols: [
      { name: '_start', value: 0, size: 8, bind: 1, type: 2, shndx: 1 },
      { name: 'main', value: 0, size: 0, bind: 1, type: 0, shndx: 0 },
    ],
    relas: [{ offset: 2, sym: 2, type: R_68K_32, addend: 0 }],
  });
  const asmObj = makeObj({
    text: new Uint8Array([0x70, 0x30, 0x4e, 0x75]), // MOVEQ #48, D0; RTS
    symbols: [{ name: 'main', value: 0, size: 4, bind: 1, type: 2, shndx: 1 }],
  });
  const seen = [];
  const tc = {
    runtimeFiles: { [`${target}/crt0.o`]: crt0 },
    async run(_tool, args, _inputs, outputs) {
      seen.push(args);
      if (args.includes('-E')) {
        return { exitCode: 0, aborted: false, stderr: '', runMs: 1, memoryBytes: 128, files: { [outputs[0]]: new TextEncoder().encode('.globl main\nmain:\n  moveq #48, %d0\n  rts\n') } };
      }
      return { exitCode: 0, aborted: false, stderr: '', runMs: 2, memoryBytes: 256, files: { [outputs[0]]: asmObj } };
    },
  };
  const out = await compileM68k(tc, { 'main.S': '.globl main\nmain:\n  moveq #48, %d0\n  rts\n' });
  assert.equal(seen.length, 2);
  assert.ok(seen[0].includes('-E'));
  assert.ok(seen[1].includes('-Wa,-I.'));
  assert.equal(out.entry, 0x00001000);
});
