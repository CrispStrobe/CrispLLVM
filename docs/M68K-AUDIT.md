# AMIGA-06 · LLVM 23.1.7 M68k target & LLD capability audit

Audit of the locked `llvm-project` source (`llvmorg-23.1.7`, commit
`6532c21545b74e8dbc62183785d397da73e2442e` in [lock/inputs.json](../lock/inputs.json))
for the **AMIGA-06** base-68000 freestanding pilot.

## 1. LLVM target registration

- Current CrispLLVM general builds ([scripts/build-native.sh](../scripts/build-native.sh),
  [scripts/build-wasm.sh](../scripts/build-wasm.sh)) build
  `-DLLVM_TARGETS_TO_BUILD="WebAssembly;RISCV;AVR;ARM"`.
- In `llvm/CMakeLists.txt` at `6532c21545b74e8dbc62183785d397da73e2442e`, `M68k`
  is listed under `LLVM_ALL_EXPERIMENTAL_TARGETS`, **not** `LLVM_ALL_TARGETS`.
- Enabling it requires `-DLLVM_EXPERIMENTAL_TARGETS_TO_BUILD="M68k"` and should
  live in a separate optional pack (matching MOS, Z80, and Xtensa) so the
  released general five-target pack is unaffected.

## 2. Base 68000 CPU model and Clang ABI

From `llvm/lib/Target/M68k/M68k.td` and `clang/lib/Basic/Targets/M68k.cpp`:

- **Base 68000 CPU:** `-mcpu=M68000` (or `generic`), enabling only `FeatureISA00`
  (`isa-68000`). No 68010/68020+ instructions, no `isa-68881`/`isa-68882` FPU,
  and no `__GCC_HAVE_SYNC_COMPARE_AND_SWAP_*` atomics.
- **Byte order and widths:** Big-endian (`ELFDATA2MSB`), 32-bit `int`, `long`,
  and pointers (`SizeType = UnsignedInt`, `PtrDiffType = SignedInt`,
  `IntPtrType = SignedInt`), 16-bit natural alignment (`IntAlign = LongAlign =
  PointerAlign = 16`).
- **Freestanding code generation:** `-fno-pic -fno-pie -ffreestanding` with
  `M68kELFObjectWriter` (`EM_68K = 4`, `RELA` relocations). Under non-PIC
  freestanding mode (`S_None`), LLVM emits only the six non-PIC relocations:
  `R_68K_32`, `R_68K_16`, `R_68K_8`, `R_68K_PC32`, `R_68K_PC16`, and `R_68K_PC8`.
  Any GOT/PLT/TLS relocation can be explicitly refused.

## 3. LLD capability gap (blocker for unmodified LLD)

Inspecting `lld/ELF/Arch/` at `6532c21545b74e8dbc62183785d397da73e2442e` shows:

> `AArch64.cpp`, `AMDGPU.cpp`, `ARM.cpp`, `AVR.cpp`, `Hexagon.cpp`,
> `LoongArch.cpp`, `MSP430.cpp`, `Mips.cpp`, `MipsArchTree.cpp`, `PPC.cpp`,
> `PPC64.cpp`, `RISCV.cpp`, `SPARCV9.cpp`, `SystemZ.cpp`, `X86.cpp`, `X86_64.cpp`

**`lld/ELF/Arch/M68k.cpp` does not exist in LLVM 23.1.7.** Unmodified `ld.lld`
cannot link `EM_68K` object files.

### Linker options for the pilot

1. **Minimal freestanding `EM_68K` static ELF linker in JS (or small audited
   LLD patch):** Because non-PIC base-68000 code only emits `R_68K_{32,16,8}`
   and `R_68K_PC{32,16,8}`, a bounded freestanding `EM_68K` static linker can
   link multi-unit ELF objects + `compiler-rt` builtins into a relocated bare
   68000 image and retained ELF/relocation map without patching upstream LLVM,
   and later emit Amiga HUNK once ACK **AMIGA-03** format fixtures are frozen.
2. **Wait for ACK AMIGA-02 bare-68000 contract & RETRO-00 profile freeze**
   before implementing startup, mailbox/termination, and builtins so the
   CrispLLVM M68k pilot shares exact load-address, stack, and vector contracts
   with ACK Musashi and vAmiga (AMIGA-01).

## 4. Next steps (blocked on RETRO-00 / AMIGA-02)

- Freeze the bare-68000 memory/vector/termination contract with ACK AMIGA-02.
- Build a separate experimental `M68k` Clang native/Wasm pilot with
  `-DLLVM_EXPERIMENTAL_TARGETS_TO_BUILD=M68k`, bounded `compiler-rt` integer
  helpers (including 32/64-bit mul/div/mod/overflow), and explicit refusal of
  unsupported FPU/PIC/TLS/68020+ operations.
- Qualify native vs Worker bytes on the ACK Musashi CPU oracle and vAmiga
  full-system machine when available.

## 5. Runtime codegen findings verified on Musashi MC68000

Executing Wasm-compiled M68k binaries from LLVM 23.1.7 on a real `M68K_CPU_TYPE_68000`
Musashi emulator exposed two upstream experimental M68k backend codegen bugs,
both fixed/worked around strictly within CrispLLVM's own runtime and fixtures:

1. **32-bit unsigned/signed division miscompiled at `-Os`/`-O2`:**
   `compiler-rt/lib/builtins/udivsi3.c` (and equivalent C bitwise division loops)
   compiled by LLVM 23.1.7 M68k at `-Os`/`-O2` returns wrong quotients on real
   MC68000 (`100 / 10 -> 1`, `20 / 5 -> 0`, `20978 / 17 -> 0xF9000001`), whereas
   the same C loop compiled at `-O0` returns exact `1234`.
   - **Fix:** Replaced `compiler-rt`'s `udivsi3.c`, `divsi3.c`, `umodsi3.c`, and
     `modsi3.c` with original base-MC68000 assembly in
     [packs/m68k/fixture/divmodsi3.S](../packs/m68k/fixture/divmodsi3.S)
     (32-iteration restoring binary division using only base-68000 `add.l` /
     `addx.l` / `cmp.l` / `sub.l`).
2. **`__builtin_mul_overflow(int32, int32)` emits 68020+ `muls.l` (`0x4C00`):**
   Even with `-mcpu=M68000`, LLVM 23.1.7 lowers non-constant 32-bit signed
   `__builtin_mul_overflow` to `4c00 1800` (`muls.l`), which traps with an
   Illegal Instruction exception on real MC68000.
   - **Fix:** Use 64-bit widened multiplication (`__muldi3`, pure base-68000) for
     32-bit multiply overflow checks in
     [packs/m68k/fixture/arith.c](../packs/m68k/fixture/arith.c) while keeping
     `__builtin_add_overflow`.

With both fixes in place, the full multi-unit Wasm M68k fixture (`main.c` +
`calc.c` + `arith.c`) passes **6/6** on Musashi MC68000 across `-O0`, `-Os`, and
`-O2` for both `42` and `48` (`STOP #$2700`, zero faults, `$A5`-poisoned RAM).
