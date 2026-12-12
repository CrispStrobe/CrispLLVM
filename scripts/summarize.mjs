#!/usr/bin/env node
// Markdown summary of qualification reports, with LLVM-03 design budgets.
// Budgets are design targets from the roadmap, not promises; a miss is reported,
// not hidden, and needs a recorded decision before product admission.
//   node scripts/summarize.mjs <reportsDir>
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const MiB = 1024 * 1024;
const BUDGETS = [
  ['compressed pack', (r) => r.size?.brotliBytes, 40 * MiB, (v) => `${(v / MiB).toFixed(1)} MiB`],
  ['installed pack', (r) => r.size?.installedBytes, 128 * MiB, (v) => `${(v / MiB).toFixed(1)} MiB`],
  ['peak linear memory per tool instance', (r) => r.phases?.offline?.timing?.peakLinearMemoryBytes, 512 * MiB, (v) => `${(v / MiB).toFixed(0)} MiB`],
  ['cached cold start + build p95', (r) => r.phases?.offline?.timing?.cold?.totalMs?.p95, 10000, (v) => `${(v / 1000).toFixed(2)} s`],
  ['warm build p95', (r) => r.phases?.offline?.timing?.warm?.totalMs?.p95, 2000, (v) => `${(v / 1000).toFixed(2)} s`],
];

const lines = ['### CrispLLVM qualification', ''];
const reports = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
for (const f of reports) {
  const r = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const verdict = 'pass' in r ? (r.pass ? 'PASS' : 'FAIL') : (r.identical ? 'bit-identical' : `differs in ${r.differing.length} files`);
  lines.push(`- \`${f}\`: **${verdict}**${r.browser ? ` (${r.browser.name} ${r.browser.version})` : ''}`);
}
if (reports.includes('node.json')) {
  const r = JSON.parse(readFileSync(join(dir, 'node.json'), 'utf8'));
  if (r.navigation?.samples) {
    lines.push('', '#### Language service (Node)', '', '| Operation | Peak tool memory (bytes) | AST output (bytes) | Wall time (ms) |',
      '| --- | ---: | ---: | ---: |');
    for (const [op, s] of Object.entries(r.navigation.samples)) {
      lines.push(`| ${op} | ${s.peakBytes} | ${s.astBytes ?? '—'} | ${s.totalMs.toFixed(1)} |`);
    }
  }
  if (r.libcxx?.measurements) {
    lines.push('', '#### WASI libc++', '', '| Optimization | Program | Peak tool memory (bytes) | Wasm bytes |',
      '| --- | --- | ---: | ---: |');
    for (const [opt, samples] of Object.entries(r.libcxx.measurements)) {
      for (const [label, m] of Object.entries(samples)) {
        lines.push(`| ${opt} | ${label} | ${m.peakMemoryBytes} | ${m.artifactBytes} |`);
      }
    }
  }
}
// Per-engine support: an engine is supported for a suite only by its own report.
const engines = {};
for (const f of reports) {
  const m = /^(llvm01|lifecycle|offline-cache|offline|bundle)-(\w+)\.json$/.exec(f);
  if (!m) continue;
  const r = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  (engines[m[2]] ||= {})[m[1]] = r.pass ? 'pass' : 'FAIL';
}
if (Object.keys(engines).length) {
  const suites = ['llvm01', 'lifecycle', 'offline', 'offline-cache', 'bundle'];
  lines.push('', '#### Engine support (own reports only)', '', `| Engine | ${suites.join(' | ')} |`, `| --- |${' --- |'.repeat(suites.length)}`);
  for (const [engine, r] of Object.entries(engines)) {
    lines.push(`| ${engine} | ${suites.map((s) => r[s] || 'not run').join(' | ')} |`);
  }
}
for (const f of reports.filter((x) => x.startsWith('offline-') && !x.startsWith('offline-cache-'))) {
  const r = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  lines.push('', `#### Budgets — ${r.browser.name} ${r.browser.version}`, '', '| Measure | Value | Budget | |', '| --- | --- | --- | --- |');
  for (const [name, get, limit, fmt] of BUDGETS) {
    const v = get(r);
    lines.push(`| ${name} | ${v == null ? 'n/a' : fmt(v)} | ${fmt(limit)} | ${v == null ? '' : v <= limit ? 'within' : '**over**'} |`);
  }
  if (r.size?.libcxxBrotliBytes) lines.push('', `Additional libc++ members transferred at Brotli quality ${r.size.brotliQuality} total ${r.size.libcxxBrotliBytes} bytes.`);
  const t = r.phases?.offline?.timing;
  if (t) lines.push('', `Samples: ${t.cold.totalMs.n} cold, ${t.warm.totalMs.n} warm; ${t.fixture}; ${t.hardwareConcurrency} logical CPUs. Transfer: ${JSON.stringify(r.phases.install.install.transfer)}.`);
}
for (const f of reports.filter((x) => x.startsWith('lifecycle-'))) {
  const r = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const c = (r.checks || []).find((x) => /^Stop terminates/.test(x.name));
  if (c) lines.push('', `Stop settled in ${c.stopMs?.toFixed(1)} ms on ${r.browser.name} (budget 1000 ms).`);
}
console.log(lines.join('\n'));
