// Discover the same CrispLib programs for the released profile and the strict C89 probe.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const walk = (dir, base = '') => readdirSync(join(dir, base), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(dir, join(base, e.name)) : [join(base, e.name)]);

export function* crispLibProjects(lib) {
  // The library at its own paths (relative includes such as ../../vendor/inih/ini.c
  // resolve as in CrispLib's builds): headers, core sources and vendored sources.
  const library = {};
  for (const top of ['include', 'c/core', 'vendor']) {
    if (!existsSync(join(lib, top))) continue;
    for (const f of walk(join(lib, top))) if (/\.[ch]$/.test(f)) library[`${top}/${f}`] = readFileSync(join(lib, top, f), 'utf8');
  }
  const coreNames = new Set(Object.keys(library).filter((f) => /^c\/core\/[^/]+\.c$/.test(f)).map((f) => f.slice(7, -2)));

  // CrispLib's recipes link a check with its own core source and the cores it calls;
  // in effect: the directory's core plus every core whose <crisp/x.h> it includes.
  // Headers are followed transitively (hd44780.h includes pcf8574.h).
  const linkSet = (name, text) => {
    const set = new Set(coreNames.has(name) ? [name] : []);
    const seen = new Set();
    const visit = (source) => {
      for (const m of source.matchAll(/#\s*include\s*<crisp\/([A-Za-z0-9_]+)\.h>/g)) {
        if (seen.has(m[1])) continue;
        seen.add(m[1]);
        if (coreNames.has(m[1])) set.add(m[1]);
        const header = library[`include/crisp/${m[1]}.h`];
        if (header) visit(header);
      }
    };
    visit(text);
    return [...set].map((n) => `c/core/${n}.c`);
  };

  for (const dir of readdirSync(join(lib, 'tests')).filter((d) => d.endsWith('-c')).sort()) {
    const name = dir.slice(0, -2).replace(/-/g, '_');
    for (const check of readdirSync(join(lib, 'tests', dir)).filter((f) => f.endsWith('.c')).sort()) {
      const path = `tests/${dir}/${check}`;
      const text = readFileSync(join(lib, path), 'utf8');
      const units = [path, ...linkSet(name, text)];
      // Headers and vendored sources, plus only the core sources this program links
      // (the whole library exceeds the pack's default 64-file request limit).
      const files = Object.fromEntries(Object.entries(library).filter(([f]) => !f.startsWith('c/core/') || units.includes(f) ||
        f.endsWith('.h')));
      yield { target: 'wasm32-wasi-console', opt: '-O2', units, exports: [], files: { ...files, [path]: text },
        includeDirs: ['include'] };
    }
  }
}
