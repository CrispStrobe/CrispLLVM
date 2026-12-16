// Environment-neutral driver for the WASM-hosted Clang and LLD.
// Runs in a browser Worker (packages/worker) and under Node for supplier tests.
//
// Every tool invocation gets a FRESH Emscripten instance created from a cached
// compiled WebAssembly.Module: the virtual filesystem, heap and exit state of
// one invocation can never leak into the next. Compiling an instance is the
// expensive part and happens once per Toolchain.

export const ADAPTER_VERSION = '0.8.0';

// Request bounds enforced before any tool runs. Wall-clock time is enforced by
// the host (packages/worker), which terminates the Worker; linear memory is
// bounded by the build's -sMAXIMUM_MEMORY and reported per invocation.
export const DEFAULT_LIMITS = Object.freeze({
  maxFiles: 64,
  maxFileBytes: 1 << 20,
  maxInputBytes: 4 << 20,
  maxOutputBytes: 16 << 20,
  maxLogBytes: 1 << 20,
  maxAstBytes: 4 << 20,
  maxNavigationUnits: 8,
  timeLimitMs: 60000,
  // Loading and compiling the compiler modules in a new Worker.
  initTimeLimitMs: 180000,
  // Re-run an invocation that died on an ENGINE trap (not a compiler error, not
  // an Emscripten abort) this many times in a fresh instance. Every retry is
  // reported in result.engineRetries. Measured need: Playwright WebKit 18.2 traps
  // in about 1 of 75 freshly started Workers (2026-12-10).
  engineTrapRetries: 1,
});

const SAFE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9_.\/-]+$/;

export async function sha256Hex(bytes) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const now = () => globalThis.performance.now();

export class Toolchain {
  // clangFactory/lldFactory: Emscripten MODULARIZE factories.
  // clangWasm/lldWasm: WebAssembly.Module or bytes.
  // resourceFiles: { 'include/stdint.h': Uint8Array|string, ... } placed under /resource.
  // runtimeFiles: { 'riscv32-console/crt0.o': bytes, ... } placed under /runtime.
  static async load({ clangFactory, lldFactory, clangWasm, lldWasm, resourceFiles, runtimeFiles = {} }) {
    const t0 = now();
    const toModule = (w) => (w instanceof WebAssembly.Module ? w : WebAssembly.compile(w));
    const [clangModule, lldModule] = await Promise.all([toModule(clangWasm), toModule(lldWasm)]);
    const tc = new Toolchain();
    tc.tools = {
      clang: { factory: clangFactory, module: clangModule, argv0: 'clang' },
      lld: { factory: lldFactory, module: lldModule, argv0: 'wasm-ld' },
    };
    tc.resourceFiles = resourceFiles;
    tc.runtimeFiles = runtimeFiles;
    tc.loadMs = now() - t0;
    return tc;
  }

  // Run one tool invocation in a new instance. Returns exit code, logs and the
  // requested output files (absent outputs are simply missing from the map).
  async run(toolName, args, inputs, outputs, { argv0, runtime = null, libcxx = false, onStage, stdoutLimit } = {}) {
    const tool = this.tools[toolName];
    let stdout = '';
    let stderr = '';
    let stdoutBytes = 0;
    const overflow = new Error('AST output limit');
    let memory = null;
    const t0 = now();
    onStage?.('instantiate');
    let mod;
    try {
      // Emscripten waits for done(). It does not observe a rejected promise
      // from an asynchronous instantiateWasm hook. Settle both paths here.
      mod = await new Promise((resolve, reject) => {
        const ready = tool.factory({
          thisProgram: argv0 || tool.argv0,
          noInitialRun: true,
          print: (s) => { stdout += `${s}\n`; },
          printErr: (s) => { stderr += `${s}\n`; },
          instantiateWasm(imports, done) {
            WebAssembly.instantiate(tool.module, imports).then((inst) => {
              memory = Object.values(inst.exports).find((x) => x instanceof WebAssembly.Memory) || null;
              done(inst, tool.module);
            }).catch(reject);
            return {};
          },
        });
        Promise.resolve(ready).then(resolve, reject);
      });
    } catch (error) {
      const reason = String(error?.message ?? error).slice(0, 1024);
      const initError = `${toolName} failed to instantiate: ${reason}`;
      const engineTrap = error instanceof WebAssembly.RuntimeError && !/^Aborted\(/.test(reason) ? reason : null;
      return { exitCode: 1, initError, engineTrap, stdout: '', stdoutBytes: 0, files: {},
        stderr: `${stderr}[crispllvm] ${initError}\n`, memoryBytes: memory?.buffer.byteLength ?? null,
        instantiateMs: now() - t0, runMs: 0 };
    }
    const t1 = now();
    // Count raw bytes on this fresh instance's stdout. The default TTY
    // buffers whole lines and converts exceptions from print() to EIO,
    // allowing Clang to keep dumping even after exceeding the limit.
    const decoder = stdoutLimit == null ? null : new TextDecoder();
    if (decoder) {
      const stream = mod.FS.getStream(1);
      stream.stream_ops = { ...stream.stream_ops, write(_stream, buffer, offset, length) {
        if (length > stdoutLimit - stdoutBytes) throw overflow;
        stdoutBytes += length;
        stdout += decoder.decode(buffer.subarray(offset, offset + length), { stream: true });
        return length;
      } };
    }
    const write = (path, data) => {
      const dir = path.split('/').slice(0, -1).join('/');
      if (dir) mod.FS.mkdirTree(dir);
      mod.FS.writeFile(path, data);
    };
    if (toolName === 'clang') {
      for (const [p, data] of Object.entries(this.resourceFiles)) write(`/resource/${p}`, data);
    }
    if (runtime) {
      for (const [p, data] of Object.entries(this.runtimeFiles)) {
        if (!p.startsWith(`${runtime}/`)) continue;
        // Archives only enter the opting-in linker. Headers are packed on disk
        // and never mounted in a C, default C++ or unrelated invocation.
        if (p.startsWith(`${runtime}/libcxx/`) && !(libcxx && toolName === 'lld' && p.endsWith('.a'))) continue;
        if (libcxx && p.endsWith('/libcxxrt-lite.a')) continue;
        write(`/runtime/${p}`, data);
      }
      if (libcxx && toolName === 'clang') {
        for (const [p, data] of await this.libcxxHeaders()) write(`/runtime/${runtime}/libcxx/include/c++/v1/${p}`, data);
      }
    }
    mod.FS.mkdirTree('/work');
    mod.FS.chdir('/work');
    for (const [p, data] of Object.entries(inputs)) write(`/work/${p}`, data);

    onStage?.('run');
    let exitCode;
    let aborted = false;
    let engineTrap = null;
    try {
      exitCode = mod.callMain(args);
    } catch (e) {
      if (e === overflow) {
        return { exitCode: 1, stdout: '', stdoutBytes, overflow: true, stderr, files: {},
          memoryBytes: memory?.buffer.byteLength ?? null, instantiateMs: t1 - t0, runMs: now() - t1 };
      } else if (e && typeof e.status === 'number') exitCode = e.status;
      else {
        aborted = true;
        const message = e && e.message ? e.message : String(e);
        // Emscripten's own abort() (OOM, assertion) is also a RuntimeError but says "Aborted(".
        if (e instanceof WebAssembly.RuntimeError && !/^Aborted\(/.test(message)) engineTrap = message;
        stderr += `[crispllvm] ${toolName} aborted: ${message}\n`;
        exitCode = 134;
      }
    }
    if (decoder) stdout += decoder.decode();
    const files = {};
    for (const p of outputs) {
      try {
        files[p] = mod.FS.readFile(`/work/${p}`);
      } catch { /* not produced */ }
    }
    // Linear memory never shrinks, so its final size is this invocation's peak.
    // The instance is dropped here; its heap and MEMFS go with it.
    const memoryBytes = memory ? memory.buffer.byteLength : null;
    return { exitCode, aborted, engineTrap, stdout, stdoutBytes, stderr, files, memoryBytes, instantiateMs: t1 - t0, runMs: now() - t1 };
  }
}

// --- diagnostics ----------------------------------------------------------

const CLANG_DIAG = /^(.*?):(\d+):(\d+): (fatal error|error|warning|note): (.*)$/;
const LLD_DIAG = /^(?:\S*?ld\S*|lld): (error|warning): (.*)$/;

export function parseDiagnostics(stage, text, objectToSource = {}) {
  const out = [];
  for (const line of text.split('\n')) {
    let m = CLANG_DIAG.exec(line);
    if (m) {
      const [, file, l, c, sev, message] = m;
      const severity = sev === 'fatal error' ? 'error' : sev;
      let code = severity === 'error' ? 'compile-error' : severity;
      if (/file not found/.test(message)) code = 'missing-include';
      out.push({ stage, severity, code, file, line: +l, column: +c, message });
      continue;
    }
    m = LLD_DIAG.exec(line);
    if (m) {
      const [, severity, message] = m;
      const d = { stage, severity, code: severity === 'error' ? 'link-error' : severity, message };
      const u = /^(?:(\S+?\.o): )?undefined symbol: (.+)$/.exec(message);
      if (u) {
        d.code = 'undefined-symbol';
        d.symbol = u[2].trim();
        if (u[1] && objectToSource[u[1]]) d.file = objectToSource[u[1]];
      }
      out.push(d);
      continue;
    }
    // ELF ld.lld names the referencing object on continuation lines:
    //   >>> referenced by main.c   or   >>>               main.o:(main)
    const ref = /^>>>\s+(?:referenced by\s+)?(\S+?\.(?:o|c))(?::|\s|$)/.exec(line);
    const last = out[out.length - 1];
    if (ref && last && last.code === 'undefined-symbol' && !last.file) {
      const name = ref[1];
      const source = name.endsWith('.o') ? objectToSource[name] : name;
      if (source && Object.values(objectToSource).includes(source)) last.file = source;
    }
  }
  return out;
}

// --- images -----------------------------------------------------------------

// Intel HEX of an ELF32's flash: every PT_LOAD whose physical (load) address is
// below 0x800000 — AVR's flash space; SRAM data is loaded from flash by crt0.
// 16-byte data records, extended linear address records above 64 KiB, EOF.
export function elfToIntelHex(elf, { flashLimit = 0x800000 } = {}) {
  const dv = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
  if (dv.getUint32(0, false) !== 0x7f454c46 || elf[4] !== 1) throw new Error('not an ELF32 file');
  const phoff = dv.getUint32(28, true);
  const phentsize = dv.getUint16(42, true);
  const phnum = dv.getUint16(44, true);
  const chunks = [];
  for (let i = 0; i < phnum; i++) {
    const p = phoff + i * phentsize;
    if (dv.getUint32(p, true) !== 1) continue;
    const off = dv.getUint32(p + 4, true);
    const paddr = dv.getUint32(p + 12, true);
    const filesz = dv.getUint32(p + 16, true);
    if (filesz && paddr < flashLimit) chunks.push({ addr: paddr, bytes: elf.subarray(off, off + filesz) });
  }
  chunks.sort((a, b) => a.addr - b.addr);
  const hex2 = (n) => n.toString(16).toUpperCase().padStart(2, '0');
  const record = (type, addr, data) => {
    const bytes = [data.length, (addr >> 8) & 0xff, addr & 0xff, type, ...data];
    const sum = (-bytes.reduce((s, b) => s + b, 0)) & 0xff;
    return `:${bytes.map(hex2).join('')}${hex2(sum)}`;
  };
  const lines = [];
  let upper = 0;
  for (const { addr, bytes } of chunks) {
    for (let o = 0; o < bytes.length; o += 16) {
      const a = addr + o;
      if ((a >>> 16) !== upper) { upper = a >>> 16; lines.push(record(4, 0, [(upper >> 8) & 0xff, upper & 0xff])); }
      lines.push(record(0, a & 0xffff, [...bytes.subarray(o, Math.min(o + 16, bytes.length))]));
    }
  }
  lines.push(':00000001FF');
  return `${lines.join('\n')}\n`;
}

// --- build ----------------------------------------------------------------

// A target profile: Clang arguments, the LLD flavor (argv0) and its arguments
// around the objects, the output file, and the runtime files it needs
// (package members under runtime/, mounted at /runtime for both tools).
const wasiCxxFlags = ['-std=c++20', '-fno-exceptions', '-fno-rtti', '-fno-threadsafe-statics'];
export const TARGETS = {
  'wasm32-unknown-unknown': {
    // Freestanding: no libc, no start file, explicitly declared exports only.
    clang: ['--target=wasm32-unknown-unknown', '-ffreestanding', '-nostdlib'],
    linker: 'wasm-ld',
    lld: ['--no-entry'],
    lldAfter: [],
    output: 'out.wasm',
    exports: true,
    runtime: null,
  },
  // LLVM-05: Brickwright's RV32 console (bw-board RiscV32Machine): RV32IMAC,
  // ilp32 soft-float, flat RAM, Linux-style ecall write/exit. The program
  // provides main(); crt0 calls it and exits with its return value.
  'riscv32-console': {
    clang: ['--target=riscv32-unknown-elf', '-march=rv32imac', '-mabi=ilp32', '-ffreestanding', '-nostdlib',
      '-fno-pic', '-fno-common', '-isystem', '/runtime/riscv32-console/include'],
    linker: 'ld.lld',
    lld: ['-T', '/runtime/riscv32-console/link.ld', '/runtime/riscv32-console/crt0.o'],
    lldAfter: ['/runtime/riscv32-console/libbwconsole.a', '/runtime/riscv32-console/libclang_rt.builtins.a'],
    output: 'out.elf',
    exports: false,
    runtime: 'riscv32-console',
    // LLVM-14: the console debugger qualification reads DWARF 4 frame slots.
    debugInfo: true,
    debugOptLevels: ['-O0'],
    debugFlags: ['-gdwarf-4', '-fno-omit-frame-pointer'],
  },
  // LLVM-12: hosted C on WASI preview1 (wasi-libc): stdio, malloc, string, math,
  // setjmp/longjmp. Linked as the Clang driver links wasm32-wasip1; run with
  // wasi-console.mjs. setjmp/longjmp use WebAssembly exception handling (the
  // engine must implement it); a program without setjmp emits no EH code.
  'wasm32-wasi-console': {
    clang: ['--target=wasm32-wasip1', '--sysroot=/runtime/wasm32-wasi-console/sysroot',
      '-mllvm', '-wasm-enable-sjlj', '-mexception-handling'],
    linker: 'wasm-ld',
    lld: ['-m', 'wasm32', '-L/runtime/wasm32-wasi-console/sysroot/lib/wasm32-wasip1',
      '/runtime/wasm32-wasi-console/sysroot/lib/wasm32-wasip1/crt1-command.o'],
    lldAfter: ['-lsetjmp', '-lc', '/runtime/wasm32-wasi-console/lib/libclang_rt.builtins-wasm32.a'],
    // LLVM-12 C++: the language without exceptions, RTTI or a C++ standard library;
    // CrispLLVM's cxxrt supplies allocation and the virtual-call traps.
    cxx: {
      flags: wasiCxxFlags,
      lldBefore: ['/runtime/wasm32-wasi-console/lib/libcxxrt-lite.a'],
    },
    libcxx: {
      flags: [...wasiCxxFlags, '-nostdinc++', '-isystem', '/runtime/wasm32-wasi-console/libcxx/include/c++/v1'],
      lldBefore: ['/runtime/wasm32-wasi-console/libcxx/lib/libc++.a', '/runtime/wasm32-wasi-console/libcxx/lib/libc++abi.a'],
    },
    output: 'out.wasm',
    exports: false,
    runtime: 'wasm32-wasi-console',
  },
  // LLVM-07: an ATmega328P (Arduino Uno) console on avr8js: integer freestanding
  // C, vectors at 0, USART0 output; the result also carries Intel HEX.
  'atmega328p-console': {
    clang: ['--target=avr', '-mmcu=atmega328p', '-ffreestanding', '-nostdlib', '-fno-common',
      '-isystem', '/runtime/atmega328p-console/include'],
    linker: 'ld.lld',
    lld: ['-T', '/runtime/atmega328p-console/link.ld', '/runtime/atmega328p-console/crt0.o'],
    lldAfter: ['/runtime/atmega328p-console/libbwconsole.a', '/runtime/atmega328p-console/libclang_rt.builtins.a'],
    output: 'out.elf',
    exports: false,
    runtime: 'atmega328p-console',
    image: 'ihex',
  },
  // LLVM-06: STM32F103C8 (Cortex-M3, soft float), USART1 console, run on LabWired.
  'stm32f103-console': {
    clang: ['--target=thumbv7m-none-eabi', '-mcpu=cortex-m3', '-mfloat-abi=soft', '-ffreestanding', '-nostdlib', '-fno-common',
      '-isystem', '/runtime/stm32f103-console/include'],
    linker: 'ld.lld',
    // 4-byte segment alignment: no 64 KiB file padding between flash and SRAM segments.
    lld: ['-z', 'max-page-size=4', '-T', '/runtime/stm32f103-console/link.ld', '/runtime/stm32f103-console/crt0.o'],
    lldAfter: ['/runtime/stm32f103-console/libbwconsole.a', '/runtime/stm32f103-console/libclang_rt.builtins.a'],
    output: 'out.elf',
    exports: false,
    runtime: 'stm32f103-console',
    // LLVM-14: DWARF for LabWired's source breakpoints, stepping and variables.
    debugInfo: true,
  },
  // Tier 1 Brickwright MCU profiles (reuse the same AVR/ARM/RISCV backends;
  // advertised by llvm-worker only when present in the installed manifest).
  'atmega2560-console': {
    clang: ['--target=avr', '-mmcu=atmega2560', '-ffreestanding', '-nostdlib', '-fno-common',
      '-isystem', '/runtime/atmega2560-console/include'],
    linker: 'ld.lld',
    lld: ['-T', '/runtime/atmega2560-console/link.ld', '/runtime/atmega2560-console/crt0.o'],
    lldAfter: ['/runtime/atmega2560-console/libbwconsole.a', '/runtime/atmega2560-console/libclang_rt.builtins.a'],
    output: 'out.elf',
    exports: false,
    runtime: 'atmega2560-console',
    image: 'ihex',
  },
  'attiny85-console': {
    clang: ['--target=avr', '-mmcu=attiny85', '-ffreestanding', '-nostdlib', '-fno-common',
      '-isystem', '/runtime/attiny85-console/include'],
    linker: 'ld.lld',
    lld: ['-T', '/runtime/attiny85-console/link.ld', '/runtime/attiny85-console/crt0.o'],
    lldAfter: ['/runtime/attiny85-console/libbwconsole.a', '/runtime/attiny85-console/libclang_rt.builtins.a'],
    output: 'out.elf',
    exports: false,
    runtime: 'attiny85-console',
    image: 'ihex',
  },
  'rp2040-console': {
    clang: ['--target=thumbv6m-none-eabi', '-mcpu=cortex-m0plus', '-mfloat-abi=soft', '-ffreestanding', '-nostdlib', '-fno-common',
      '-isystem', '/runtime/rp2040-console/include'],
    linker: 'ld.lld',
    lld: ['-z', 'max-page-size=4', '-T', '/runtime/rp2040-console/link.ld', '/runtime/rp2040-console/crt0.o'],
    lldAfter: ['/runtime/rp2040-console/libbwconsole.a', '/runtime/rp2040-console/libclang_rt.builtins.a'],
    output: 'out.elf',
    exports: false,
    runtime: 'rp2040-console',
    debugInfo: true,
  },
  'nrf51822-console': {
    clang: ['--target=thumbv6m-none-eabi', '-mcpu=cortex-m0', '-mfloat-abi=soft', '-ffreestanding', '-nostdlib', '-fno-common',
      '-isystem', '/runtime/nrf51822-console/include'],
    linker: 'ld.lld',
    lld: ['-z', 'max-page-size=4', '-T', '/runtime/nrf51822-console/link.ld', '/runtime/nrf51822-console/crt0.o'],
    lldAfter: ['/runtime/nrf51822-console/libbwconsole.a', '/runtime/nrf51822-console/libclang_rt.builtins.a'],
    output: 'out.elf',
    exports: false,
    runtime: 'nrf51822-console',
    debugInfo: true,
  },
  'nrf52833-console': {
    clang: ['--target=thumbv7em-none-eabi', '-mcpu=cortex-m4', '-mfloat-abi=soft', '-ffreestanding', '-nostdlib', '-fno-common',
      '-isystem', '/runtime/nrf52833-console/include'],
    linker: 'ld.lld',
    lld: ['-z', 'max-page-size=4', '-T', '/runtime/nrf52833-console/link.ld', '/runtime/nrf52833-console/crt0.o'],
    lldAfter: ['/runtime/nrf52833-console/libbwconsole.a', '/runtime/nrf52833-console/libclang_rt.builtins.a'],
    output: 'out.elf',
    exports: false,
    runtime: 'nrf52833-console',
    debugInfo: true,
  },
  'samd51-console': {
    clang: ['--target=thumbv7em-none-eabi', '-mcpu=cortex-m4', '-mfloat-abi=soft', '-ffreestanding', '-nostdlib', '-fno-common',
      '-isystem', '/runtime/samd51-console/include'],
    linker: 'ld.lld',
    lld: ['-z', 'max-page-size=4', '-T', '/runtime/samd51-console/link.ld', '/runtime/samd51-console/crt0.o'],
    lldAfter: ['/runtime/samd51-console/libbwconsole.a', '/runtime/samd51-console/libclang_rt.builtins.a'],
    output: 'out.elf',
    exports: false,
    runtime: 'samd51-console',
    debugInfo: true,
  },
  'stm32f413-console': {
    clang: ['--target=thumbv7em-none-eabi', '-mcpu=cortex-m4', '-mfloat-abi=soft', '-ffreestanding', '-nostdlib', '-fno-common',
      '-isystem', '/runtime/stm32f413-console/include'],
    linker: 'ld.lld',
    lld: ['-z', 'max-page-size=4', '-T', '/runtime/stm32f413-console/link.ld', '/runtime/stm32f413-console/crt0.o'],
    lldAfter: ['/runtime/stm32f413-console/libbwconsole.a', '/runtime/stm32f413-console/libclang_rt.builtins.a'],
    output: 'out.elf',
    exports: false,
    runtime: 'stm32f413-console',
    debugInfo: true,
  },
  'esp32c3-console': {
    clang: ['--target=riscv32-unknown-elf', '-march=rv32imc', '-mabi=ilp32', '-ffreestanding', '-nostdlib',
      '-fno-pic', '-fno-common', '-isystem', '/runtime/esp32c3-console/include'],
    linker: 'ld.lld',
    lld: ['-T', '/runtime/esp32c3-console/link.ld', '/runtime/esp32c3-console/crt0.o'],
    lldAfter: ['/runtime/esp32c3-console/libbwconsole.a', '/runtime/esp32c3-console/libclang_rt.builtins.a'],
    output: 'out.elf',
    exports: false,
    runtime: 'esp32c3-console',
    debugInfo: true,
    debugOptLevels: ['-O0'],
    debugFlags: ['-gdwarf-4', '-fno-omit-frame-pointer'],
  },
};

// Convenience Brickwright board aliases -> canonical TARGETS key.
export const TARGET_ALIASES = Object.freeze({
  uno: 'atmega328p-console',
  nano: 'atmega328p-console',
  mega: 'atmega2560-console',
  attiny85: 'attiny85-console',
  pico: 'rp2040-console',
  rp2040: 'rp2040-console',
  'microbit-v1': 'nrf51822-console',
  'microbit-v2': 'nrf52833-console',
  microbit: 'nrf52833-console',
  pybadge: 'samd51-console',
  spike: 'stm32f413-console',
  stm32f103: 'stm32f103-console',
  esp32c3: 'esp32c3-console',
});

export function resolveTarget(name) {
  return TARGET_ALIASES[name] ?? name;
}

export const OPT_LEVELS = ['-O0', '-O1', '-O2', '-Os', '-Oz'];
export const CXX_UNIT = /\.(cpp|cc)$/;
// LLVM-13: 'check' (syntax and semantic diagnostics, no output) and 'complete'
// (code completion at a position) use the build's own target flags and headers.
export const OPERATIONS = ['build', 'check', 'complete', 'hover', 'definition'];
const navigates = (op) => op === 'hover' || op === 'definition';
export const MAX_COMPLETION_ITEMS = 500;

// One "COMPLETION: name : [#ret#]name(<#a#>, <#b#>)" line from clang's
// -code-completion-at into {name, signature, returnType, params, kind}.
export function parseCompletion(line) {
  const m = /^COMPLETION: (\S+)(?: : (.*))?$/.exec(line);
  if (!m) return null;
  const text = m[2] || '';
  const returnType = /^\[#([^#]*)#\]/.exec(text)?.[1] ?? null;
  const params = [...text.matchAll(/<#([^#]*)#>/g)].map((p) => p[1]);
  const signature = text.replace(/\[#([^#]*)#\]/g, '$1 ').replace(/<#([^#]*)#>/g, '$1').replace(/\{#|#\}/g, '').trim() || m[1];
  const kind = m[1] === 'Pattern' ? 'pattern' : /\(/.test(text) ? 'function' : returnType ? 'variable' : 'macro';
  return { name: m[1] === 'Pattern' ? signature : m[1], signature, returnType, params, kind };
}

// Clang marks only the current parameter on an OVERLOAD line. Keep its span
// in the displayed signature: splitting on commas would break callback types,
// and searching for the parameter text would select the wrong repeated type.
export function parseOverload(line) {
  if (!line.startsWith('OVERLOAD: ')) return null;
  const text = line.slice('OVERLOAD: '.length).replace(/\[#([^#]*)#\]/g, '$1 ').trim();
  if (!text) return null;
  const active = /<#([^#]*)#>/.exec(text);
  if (!active) return { signature: text, activeParameter: null, activeRange: null };
  const [marker, activeParameter] = active;
  const start = active.index;
  return { signature: text.slice(0, start) + activeParameter + text.slice(start + marker.length),
    activeParameter, activeRange: [start, start + activeParameter.length] };
}

export const objectName = (unit) => unit.replace(/\.(c|cpp|cc)$/, '.o');
// A debug build names its sources relative to one fixed directory, so the DWARF
// is the same wherever it was compiled (and LabWired matches 'main.c' to it).
export const DEBUG_FLAGS = ['-g', '-fdebug-compilation-dir=/src'];
export const debugFlagsFor = (target) => [...DEBUG_FLAGS, ...(target.debugFlags || [])];
const OPT = new Set(OPT_LEVELS);

const byteLength = (v) => (typeof v === 'string' ? new TextEncoder().encode(v).byteLength : v && v.byteLength);

export function validateRequest(req, limits = DEFAULT_LIMITS) {
  const errs = [];
  if (!req || typeof req !== 'object') return ['request must be an object'];
  if (!TARGETS[req.target]) errs.push(`unknown target ${req.target}`);
  if (!OPT.has(req.opt)) errs.push(`unsupported optimization option ${req.opt}`);
  const names = Object.keys(req.files || {});
  if (names.length > limits.maxFiles) errs.push(`${names.length} files exceed the limit of ${limits.maxFiles}`);
  let total = 0;
  for (const n of names) {
    if (!SAFE_PATH.test(n)) errs.push(`unsafe file path ${n}`);
    const len = byteLength(req.files[n]);
    if (typeof len !== 'number') { errs.push(`file ${n} must be a string or bytes`); continue; }
    if (len > limits.maxFileBytes) errs.push(`file ${n} has ${len} bytes, limit ${limits.maxFileBytes}`);
    total += len;
  }
  if (total > limits.maxInputBytes) errs.push(`input totals ${total} bytes, limit ${limits.maxInputBytes}`);
  for (const [n, meta] of Object.entries(req.sources || {})) {
    if (!names.includes(n)) errs.push(`source metadata for ${n}, which is not in files`);
    if (!meta || typeof meta.documentId !== 'string') errs.push(`source ${n} needs a documentId`);
  }
  if (!Array.isArray(req.units) || req.units.length === 0) errs.push('units must name at least one source');
  for (const u of req.units || []) {
    if (!names.includes(u)) errs.push(`unit ${u} is not in files`);
    const cxx = TARGETS[req.target]?.cxx;
    if (!(/\.c$/.test(u) || (cxx && CXX_UNIT.test(u)))) errs.push(cxx ? `unit ${u} is not a .c, .cpp or .cc file` : `unit ${u} is not a .c file`);
  }
  for (const e of req.exports || []) if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(e)) errs.push(`bad export ${e}`);
  if (TARGETS[req.target] && !TARGETS[req.target].exports && (req.exports || []).length) {
    errs.push(`${req.target} runs main(); it takes no exports`);
  }
  if (req.cxxLibrary !== undefined) {
    if (req.cxxLibrary !== 'libc++') errs.push('cxxLibrary must be libc++ or omitted');
    if (!TARGETS[req.target]?.libcxx) errs.push(`${req.target} does not support libc++`);
    if (!req.units?.some?.((u) => CXX_UNIT.test(u))) errs.push('libc++ needs a C++ translation unit');
  }
  const objectNames = (req.units || []).map(objectName);
  if (new Set(objectNames).size !== objectNames.length) errs.push('two units would compile to the same object file');
  if (req.includeDirs !== undefined) {
    if (!Array.isArray(req.includeDirs) || req.includeDirs.length > 16) errs.push('includeDirs must be an array of at most 16 directories');
    else for (const d of req.includeDirs) if (typeof d !== 'string' || !SAFE_PATH.test(d)) errs.push(`unsafe include directory ${d}`);
  }
  if (req.operation !== undefined && !OPERATIONS.includes(req.operation)) errs.push(`unknown operation ${req.operation}`);
  if (req.operation === 'complete' || navigates(req.operation)) {
    const at = req.at || {};
    if (!names.includes(at.file) || !(/\.c$/.test(at.file) || CXX_UNIT.test(at.file))) errs.push(`${req.operation} needs at.file: a .c/.cpp/.cc file in files`);
    else if (CXX_UNIT.test(at.file) && !TARGETS[req.target]?.cxx) errs.push(`${req.target} does not support C++ completion`);
    if (!Number.isSafeInteger(at.line) || at.line < 1 || !Number.isSafeInteger(at.column) || at.column < 1) {
      errs.push(`${req.operation} needs at.line and at.column (1-based integers)`);
    }
    if (navigates(req.operation) && !req.units?.includes?.(at.file)) errs.push('navigation needs at.file in units');
  }
  if (req.debug !== undefined && typeof req.debug !== 'boolean') errs.push('debug must be true or false');
  if (req.debug && TARGETS[req.target] && !TARGETS[req.target].debugInfo) {
    errs.push(`${req.target} has no qualified debug information`);
  } else if (req.debug && TARGETS[req.target]?.debugOptLevels && !TARGETS[req.target].debugOptLevels.includes(req.opt)) {
    errs.push(`${req.target} debug information requires ${TARGETS[req.target].debugOptLevels.join(' or ')}`);
  }
  return errs;
}

// Digest of everything that determines the output, so a result can be checked
// against the request that produced it: options plus a hash per input file.
export async function requestDigest(req) {
  const enc = new TextEncoder();
  const files = await Promise.all(Object.keys(req.files).sort().map(async (p) => {
    const v = req.files[p];
    return [p, await sha256Hex(typeof v === 'string' ? enc.encode(v) : v)];
  }));
  // debug is recorded only when set, so digests of earlier requests are unchanged.
  const canonical = JSON.stringify({ target: req.target, opt: req.opt, units: req.units, exports: req.exports || [],
    ...(req.cxxLibrary ? { cxxLibrary: req.cxxLibrary } : {}),
    ...(req.debug ? { debug: true } : {}), ...(req.includeDirs?.length ? { includeDirs: req.includeDirs } : {}), files });
  return sha256Hex(enc.encode(canonical));
}

function capLog(text, max) {
  return text.length <= max ? text : `${text.slice(0, max)}\n[crispllvm] log truncated at ${max} characters\n`;
}

// Compile every unit, then link. A failed build NEVER carries an artifact.
// Every result echoes the request's digest and source revisions.
// options.onStage(stage): progress for a host's watchdog, e.g. 'clang main.c run'.
export async function buildProject(tc, req, limits = DEFAULT_LIMITS, { onStage } = {}) {
  const t0 = now();
  const errs = validateRequest(req, limits);
  const libcxx = req?.cxxLibrary === 'libc++';
  if (!errs.length && libcxx) {
    if (!tc?.libcxxHeaders) errs.push('this pack does not include libc++');
    else {
      try { await tc.libcxxHeaders(); }
      catch (e) { errs.push(`cannot load libc++ headers: ${e.message}`); }
    }
  }
  if (errs.length) {
    return { ok: false, stage: 'request', artifact: null, sha256: null, log: errs.join('\n'),
      diagnostics: errs.map((message) => ({ stage: 'request', severity: 'error', code: 'bad-request', message })),
      request: { digest: null, sources: (req && req.sources) || {} },
      timings: { totalMs: now() - t0 }, memory: { peakBytes: 0 }, adapter: ADAPTER_VERSION };
  }
  const request = { digest: await requestDigest(req), sources: req.sources || {} };
  let peakBytes = 0;
  const track = (r) => { if (r.memoryBytes > peakBytes) peakBytes = r.memoryBytes; return r; };
  const engineRetries = [];
  // One tool invocation, re-run in a fresh instance after an engine trap.
  const toolOptions = (tool, label) => ({ runtime: target.runtime,
    libcxx: libcxx && (tool === 'lld' || CXX_UNIT.test(label)), argv0: tool === 'lld' ? target.linker : undefined });
  const invoke = async (tool, args, inputs, outputs, label, stdoutLimit) => {
    const stage = (s) => onStage?.(`${tool} ${label} ${s}`);
    const options = { ...toolOptions(tool, label), onStage: stage, stdoutLimit };
    let r = track(await tc.run(tool, args, inputs, outputs, options));
    for (let attempt = 0; r.engineTrap && attempt < (limits.engineTrapRetries ?? 0); attempt++) {
      engineRetries.push({ tool, input: label, trap: r.engineTrap });
      r = track(await tc.run(tool, args, inputs, outputs, options));
    }
    if (r.initError) diagnostics.push({ stage: tool === 'lld' ? 'link' : 'compile', severity: 'error',
      code: 'tool-init', message: r.initError, ...(tool === 'clang' ? { file: label } : {}) });
    return r;
  };
  const target = TARGETS[req.target];
  const cxx = libcxx ? target.libcxx : target.cxx;
  const enc = new TextEncoder();
  const inputs = Object.fromEntries(Object.entries(req.files)
    .map(([k, v]) => [k, typeof v === 'string' ? enc.encode(v) : v]));
  const logs = [];
  const diagnostics = [];
  const timings = { compile: [], link: null };
  if (req.operation === 'check' || req.operation === 'complete' || navigates(req.operation)) {
    const complete = req.operation === 'complete';
    const navigate = navigates(req.operation);
    const astLimit = limits.maxAstBytes ?? DEFAULT_LIMITS.maxAstBytes;
    const unitLimit = limits.maxNavigationUnits ?? DEFAULT_LIMITS.maxNavigationUnits;
    let index, astBytes = 0;
    if (navigate) {
      try {
        const createIndex = typeof navigationIndex === 'function' ? navigationIndex :
          (await import('./llvm-navigation.mjs')).navigationIndex;
        index = createIndex(inputs, req.at);
      } catch (e) {
        const badCursor = e instanceof RangeError;
        const stage = badCursor ? 'request' : req.operation;
        return { ok: false, stage, operation: req.operation, at: req.at, artifact: null, sha256: null, request,
          diagnostics: [{ stage, severity: 'error', code: badCursor ? 'bad-request' : 'analysis-unavailable', message: e.message }],
          log: e.message, timings: { totalMs: now() - t0 }, memory: { peakBytes, astBytes }, adapter: ADAPTER_VERSION };
      }
    }
    const items = [];
    const signatures = [];
    let truncated = false;
    let signaturesTruncated = false;
    const units = navigate ? [req.at.file, ...req.units.filter((u) => u !== req.at.file)] : complete ? [req.at.file] : req.units;
    for (const unit of units) {
      const primary = unit === req.at?.file;
      if (navigate && !primary && (req.operation === 'hover' || !index.needsMore())) break;
      const analysisError = (code, message) => diagnostics.push({ stage: req.operation, severity: 'error', code, file: unit, message });
      if (navigate && (timings.compile.length >= unitLimit || !Number.isSafeInteger(unitLimit) || !Number.isSafeInteger(astLimit) || astBytes >= astLimit)) {
        analysisError('analysis-limit', 'navigation exceeds the translation unit or AST byte limit');
        break;
      }
      const args = [...target.clang, ...(CXX_UNIT.test(unit) ? cxx.flags : []), '-resource-dir', '/resource',
        '-fno-color-diagnostics', ...(req.includeDirs || []).map((d) => `-I${d}`), req.opt, '-fsyntax-only',
        ...(complete ? ['-Xclang', `-code-completion-at=${unit}:${req.at.line}:${req.at.column}`, '-Xclang', '-code-completion-macros'] : []),
        ...(navigate ? ['-Xclang', '-ast-dump=json'] : []),
        unit];
      const r = await invoke('clang', args, inputs, [], unit, navigate ? astLimit - astBytes : undefined);
      logs.push(`$ clang ${args.join(' ')}\n${r.stderr}[exit ${r.exitCode}]`);
      timings.compile.push({ unit, instantiateMs: r.instantiateMs, runMs: r.runMs, memoryBytes: r.memoryBytes });
      diagnostics.push(...parseDiagnostics('compile', r.stderr));
      if (r.aborted) diagnostics.push({ stage: 'compile', severity: 'error', code: 'tool-abort', file: unit, message: 'clang aborted' });
      if (navigate) {
        astBytes += r.stdoutBytes ?? enc.encode(r.stdout).length;
        if (r.overflow || astBytes > astLimit) analysisError('analysis-limit', 'Clang AST exceeds the byte limit');
        else if (r.exitCode !== 0 && !diagnostics.some((d) => d.severity === 'error')) analysisError('tool-failure', 'Clang analysis failed');
        if (diagnostics.some((d) => d.severity === 'error')) break;
        try { index.scan(r.stdout, primary); }
        catch { analysisError('invalid-ast', 'Cannot read the Clang JSON AST'); break; }
      }
      if (complete) for (const line of r.stdout.split('\n')) {
        const signature = parseOverload(line);
        if (signature) {
          if (signatures.length < MAX_COMPLETION_ITEMS) signatures.push(signature);
          else signaturesTruncated = true;
          continue;
        }
        const item = parseCompletion(line);
        if (!item) continue;
        if (items.length < MAX_COMPLETION_ITEMS) items.push(item);
        else truncated = true;
      }
    }
    const ok = !diagnostics.some((d) => d.severity === 'error');
    const result = ok && navigate ? index.result() : null;
    return { ok, stage: req.operation, operation: req.operation, artifact: null,
      sha256: null, ...(complete ? { items, truncated, signatures, signaturesTruncated, at: req.at } : {}),
      ...(navigate ? { at: req.at, symbol: result?.symbol ?? null } : {}),
      ...(req.operation === 'definition' ? { definition: result?.definition ?? null, ambiguous: result?.ambiguous ?? false } : {}),
      request, log: capLog(logs.join('\n'), limits.maxLogBytes), diagnostics, engineRetries,
      timings: { ...timings, totalMs: now() - t0 }, memory: { peakBytes, ...(navigate ? { astBytes } : {}) }, adapter: ADAPTER_VERSION };
  }
  const objects = {};
  const objectToSource = {};
  let compileFailed = false;

  for (const unit of req.units) {
    const obj = objectName(unit);
    const args = [...target.clang, ...(CXX_UNIT.test(unit) ? cxx.flags : []), '-resource-dir', '/resource', '-fno-color-diagnostics',
      ...(req.includeDirs || []).map((d) => `-I${d}`), req.opt, ...(req.debug ? debugFlagsFor(target) : []), '-c', unit, '-o', obj];
    const r = await invoke('clang', args, inputs, [obj], unit);
    logs.push(`$ clang ${args.join(' ')}\n${r.stderr}${r.stdout}[exit ${r.exitCode}]`);
    timings.compile.push({ unit, instantiateMs: r.instantiateMs, runMs: r.runMs, memoryBytes: r.memoryBytes });
    diagnostics.push(...parseDiagnostics('compile', r.stderr));
    if (r.exitCode !== 0 || !r.files[obj]) {
      compileFailed = true;
      if (r.aborted || !diagnostics.some((d) => d.stage === 'compile' && d.severity === 'error')) {
        diagnostics.push({ stage: 'compile', severity: 'error', code: r.aborted ? 'tool-abort' : 'tool-failure', file: unit,
          message: r.aborted ? 'clang aborted (out of memory or internal error)' : `clang exited ${r.exitCode} without a diagnostic` });
      }
      continue;
    }
    objects[obj] = r.files[obj];
    objectToSource[obj] = unit;
  }

  const finish = (fields) => ({ ...fields, request, log: capLog(logs.join('\n'), limits.maxLogBytes), diagnostics,
    engineRetries, timings: { ...timings, totalMs: now() - t0 }, memory: { peakBytes }, adapter: ADAPTER_VERSION });
  const fail = (stage) => finish({ ok: false, stage, artifact: null, sha256: null });
  if (compileFailed) return fail('compile');

  const lldArgs = [...target.lld, ...(req.exports || []).map((e) => `--export=${e}`),
    ...Object.keys(objects), ...(req.units.some((u) => CXX_UNIT.test(u)) ? cxx.lldBefore : []), ...target.lldAfter,
    '-o', target.output];
  const r = await invoke('lld', lldArgs, objects, [target.output], target.output);
  logs.push(`$ ${target.linker} ${lldArgs.join(' ')}\n${r.stderr}${r.stdout}[exit ${r.exitCode}]`);
  timings.link = { instantiateMs: r.instantiateMs, runMs: r.runMs, memoryBytes: r.memoryBytes };
  diagnostics.push(...parseDiagnostics('link', r.stderr, objectToSource));
  if (r.exitCode !== 0 || !r.files[target.output]) {
    if (r.aborted || !diagnostics.some((d) => d.stage === 'link' && d.severity === 'error')) {
      diagnostics.push({ stage: 'link', severity: 'error', code: r.aborted ? 'tool-abort' : 'tool-failure',
        message: r.aborted ? 'wasm-ld aborted (out of memory or internal error)' : `wasm-ld exited ${r.exitCode} without a diagnostic` });
    }
    return fail('link');
  }
  const artifact = r.files[target.output];
  if (artifact.byteLength > limits.maxOutputBytes) {
    diagnostics.push({ stage: 'link', severity: 'error', code: 'artifact-too-large',
      message: `artifact has ${artifact.byteLength} bytes, limit ${limits.maxOutputBytes}` });
    return fail('link');
  }
  return finish({ ok: true, stage: null, artifact, sha256: await sha256Hex(artifact),
    ...(target.image === 'ihex' ? { hex: elfToIntelHex(artifact) } : {}) });
}
