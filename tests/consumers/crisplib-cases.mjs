// LLVM-08a supplier probe on the extracted pack's default WASI profile.
//   node tests/consumers/crisplib-cases.mjs <CrispLib checkout> <pkgDir> [--report <file>] [--manifest-sha256 <pin>]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { crispLibProjects } from './crisplib-projects.mjs';
import { option, openConsumerPack } from './pack.mjs';

const argv = process.argv.slice(2);
const LIB = resolve(argv[0]);
const PKG = resolve(argv[1]);
const reportPath = option(argv, '--report');
const { manifest, manifestSha256, tc, buildProject, runWasiConsole } = await openConsumerPack(PKG,
  option(argv, '--manifest-sha256'));

const results = [];
for (const req of crispLibProjects(LIB)) {
  const { units } = req;
  const [path] = units;
  const r = await buildProject(tc, req);
  let run = null;
  let error = null;
  if (r.ok) {
    try { run = await runWasiConsole(r.artifact); } catch (e) { error = String(e.message || e); }
  }
  // CrispLib's own runners treat exit status 0 as success.
  const pass = r.ok && run?.exitCode === 0;
  results.push({ case: path, units, pass, exitCode: run?.exitCode ?? null, stdout: run?.stdout?.slice(0, 200), error,
    log: r.ok ? undefined : r.log.slice(-1500) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${path}${pass ? '' : `  ${error || (r.ok ? `exit ${run?.exitCode}: ${run?.stdout.slice(0, 120)}` :
    r.log.split('\n').find((l) => /error/.test(l)))}`}`);
}
const passed = results.filter((r) => r.pass).length;
console.log(`crisplib (${manifest.version}): ${passed}/${results.length} checks pass`);
if (reportPath) writeFileSync(reportPath, `${JSON.stringify({ package: manifest.version, manifestSha256,
  adapter: manifest.adapter, passed, pass: passed > 0 && passed === results.length, results }, null, 2)}\n`);
process.exit(passed > 0 && passed === results.length ? 0 : 1);
