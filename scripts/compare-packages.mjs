#!/usr/bin/env node
// Compare the actual files from two clean builds. Check each inventory too:
// equal manifests alone cannot prove a complete, reproducible payload.
//   node scripts/compare-packages.mjs <pkgA> <pkgB> [--report <file>]
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const [a, b] = process.argv.slice(2, 4);
const ri = process.argv.indexOf('--report');
function inspect(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json')));
  const inventory = new Map(manifest.files.map((f) => [f.path, f]));
  if (!inventory.size || inventory.size !== manifest.files.length || inventory.has('manifest.json')) {
    throw new Error(`${dir}: invalid package inventory`);
  }
  const actual = new Map();
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    if (!entry.isFile()) throw new Error(`${entry.name}: expected a regular file`);
    const path = join(entry.parentPath, entry.name);
    const bytes = readFileSync(path);
    actual.set(relative(dir, path).split(sep).join('/'), {
      bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  return { inventory, actual };
}

const left = inspect(a);
const right = inspect(b);
const paths = new Set([...left.inventory.keys(), ...right.inventory.keys(), ...left.actual.keys(), ...right.actual.keys()]);
const valid = (pkg, path, f) => path === 'manifest.json' || (f && f.sha256 === pkg.inventory.get(path)?.sha256 &&
  f.bytes === pkg.inventory.get(path)?.bytes);
const differing = [];
for (const path of [...paths].sort()) {
  const fa = left.actual.get(path), fb = right.actual.get(path);
  if (!valid(left, path, fa) || !valid(right, path, fb) || fa?.sha256 !== fb?.sha256) {
    differing.push({ path, a: fa?.sha256 ?? null, b: fb?.sha256 ?? null, bytesA: fa?.bytes ?? null, bytesB: fb?.bytes ?? null });
  }
}
const report = { identical: differing.length === 0, files: left.inventory.size,
  manifestSha256: left.actual.get('manifest.json').sha256, differing };
if (ri > 0) writeFileSync(process.argv[ri + 1], `${JSON.stringify(report, null, 2)}\n`);
console.log(report.identical
  ? `reproducible: manifest and all ${report.files} files identical across the two clean builds`
  : `NOT reproducible: ${differing.length} different or invalid files:\n${differing.map((d) => `  ${d.path}`).join('\n')}`);
if (!report.identical) process.exitCode = 1;
