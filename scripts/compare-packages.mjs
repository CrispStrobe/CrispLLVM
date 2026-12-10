#!/usr/bin/env node
// Compare two packages built from the same inputs in different clean directories.
// Exits 0 either way; the report states whether the payloads are bit-identical.
//   node scripts/compare-packages.mjs <pkgA> <pkgB> [--report <file>]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [a, b] = process.argv.slice(2, 4);
const ri = process.argv.indexOf('--report');
const load = (d) => new Map(JSON.parse(readFileSync(join(d, 'manifest.json'), 'utf8')).files.map((f) => [f.path, f]));
const ma = load(a);
const mb = load(b);
const differing = [];
for (const [path, fa] of ma) {
  const fb = mb.get(path);
  if (!fb || fb.sha256 !== fa.sha256) differing.push({ path, a: fa.sha256, b: fb ? fb.sha256 : null, bytesA: fa.bytes, bytesB: fb ? fb.bytes : null });
}
for (const path of mb.keys()) if (!ma.has(path)) differing.push({ path, a: null, b: mb.get(path).sha256 });
const report = { identical: differing.length === 0, files: ma.size, differing };
if (ri > 0) writeFileSync(process.argv[ri + 1], `${JSON.stringify(report, null, 2)}\n`);
console.log(report.identical
  ? `reproducible: all ${ma.size} files identical across the two clean builds`
  : `NOT bit-reproducible: ${differing.length} of ${ma.size} files differ:\n${differing.map((d) => `  ${d.path}`).join('\n')}`);
