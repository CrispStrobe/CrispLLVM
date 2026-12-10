// Separate runner for freestanding wasm32-unknown-unknown modules.
// It is deliberately not part of the compiler: compiling never runs a program,
// and this runner refuses anything but a fresh artifact with no imports.

export async function runExport(bytes, exportName, args = []) {
  if (!bytes || bytes.byteLength === 0) throw new Error('no artifact: refusing to run');
  const module = await WebAssembly.compile(bytes);
  const imports = WebAssembly.Module.imports(module);
  if (imports.length) {
    throw new Error(`module requires undeclared imports: ${imports.map((i) => `${i.module}.${i.name}`).join(', ')}`);
  }
  const instance = await WebAssembly.instantiate(module, {});
  const fn = instance.exports[exportName];
  if (typeof fn !== 'function') throw new Error(`module does not export function ${exportName}`);
  return fn(...args);
}
