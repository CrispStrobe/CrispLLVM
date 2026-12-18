# CrispLLVM AArch64 & i386 Browser Pack

Optional browser WebAssembly C compiler and linker package built from LLVM 23.1.7 (`AArch64` and `X86` backends) for bare-metal 64-bit ARM and 32-bit x86 targets.

## Supported Targets

| Target | Hardware / Environment | Architecture | Output |
| --- | --- | --- | --- |
| `aarch64-console` | Raspberry Pi 3, 4, 5 (64-bit bare metal) | AArch64 (`cortex-a53`, `-mgeneral-regs-only`) | ELF64 (`EM_AARCH64`, entry `0x80000`) |
| `i386-console` | 32-bit x86 protected mode | i386 (`-march=i386`, `-mno-sse -mno-mmx`) | ELF32 (`EM_386`, entry `0x100000`) |

True 16-bit x86 real mode (`8086`, `80286`, `dos86`) and 8051 (`stc89`, `stc12`, `8051`) are explicitly refused with a diagnostic message.

## Usage in the Browser

```js
import { installPackage, createCompiler } from './host.mjs';

const installed = await installPackage('/pack/', { manifestSha256 });
const compiler = createCompiler({
  cacheName: installed.cacheName,
  manifestSha256,
});

const result = await compiler.compile({
  target: 'aarch64-console', // or 'i386-console'
  opt: '-Os',                // '-O0' or '-Os'
  files: { 'main.c': '#include "bw_console.h"\nint main(void){ bw_puts("OK\\n"); bw_exit(42); }\n' },
});
```

## Qualification

- **Byte-identical to native:** Every Wasm-compiled ELF is verified bit-for-bit against the native Linux LLVM 23.1.7 reference build.
- **Offline browser execution:** Verified in Chromium, Firefox, and WebKit by installing into IndexedDB, going strictly offline, reloading through a Service Worker, and compiling all targets with zero network requests.
