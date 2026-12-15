# AMIGA-06 · M68k freestanding base-68000 pilot

This directory holds the **AMIGA-06** freestanding Motorola 68000 compiler
driver, big-endian `EM_68K` static ELF linker, base-68000 ISA entry validator,
audited `compiler-rt` integer builtins list, and original 42→48 fixture.

See [docs/M68K-AUDIT.md](../../docs/M68K-AUDIT.md) for the locked LLVM 23.1.7
(`6532c21545b74e8dbc62183785d397da73e2442e`) audit establishing that `M68k` is an
experimental LLVM target (`-DLLVM_EXPERIMENTAL_TARGETS_TO_BUILD=M68k`) and that
`lld/ELF/Arch/M68k.cpp` does not exist in LLVM 23.1.7.

## Target contract (proposed until RETRO-00 & ACK AMIGA-02 freeze)

- **Internal target key:** `m68k-bare-68000` (proposed roadmap profile: `amiga-ocs-bare`).
- **Compiler flags:** `--target=m68k-unknown-elf -mcpu=M68000 -fno-pic -fno-pie -ffreestanding -ffunction-sections -fdata-sections -I.`
- **ABI & ISA discipline:** Base MC68000 only, big-endian (`ELFDATA2MSB`),
  32-bit `int`/`long`/pointer, 16-bit natural alignment, no FPU (`68881`/`68882`),
  no 68020+ instructions (`MULS.L`, `DIVS.L`, `CAS`, `MOVEC`).
- **Static linker ([linker.mjs](linker.mjs)):** Links multi-unit `EM_68K`
  `ET_REL` objects at arbitrary even load addresses, resolves only the six
  non-PIC `RELA` relocations (`R_68K_{32,16,8}`, `R_68K_PC{32,16,8}`), rejects
  PIC/GOT/PLT/TLS relocations, odd addresses, duplicate/unresolved symbols, and
  chip-RAM budget overflows.
- **Builtins ([inputs.json](inputs.json), [build-runtime.sh](build-runtime.sh)):**
  Explicitly locks the 27 `compiler-rt/lib/builtins` integer helpers needed on
  base 68000 (32-bit/64-bit multiply/divide/modulo/shift, exact-width overflow
  `mulosi4`/`mulodi4`, bit-count and byte-swap helpers).

## Run local unit tests

```sh
node --test packs/m68k/*.test.mjs
```

## Remaining open gates

- Freeze bare-68000 memory/vector/termination contract with RETRO-00 and ACK AMIGA-02.
- Build an optional experimental `M68k` Clang native + WebAssembly pilot in CI.
- Execute relocated 42→48 and arithmetic/overflow fixtures on the ACK Musashi CPU
  oracle and vAmiga full-system machine (AMIGA-01/05).
- Any AmigaOS HUNK conversion will use ACK AMIGA-03 shared format fixtures.
