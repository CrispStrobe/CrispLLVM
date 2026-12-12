// The tag job publishes only the expected set of passing reports. A missing
// artifact or stale report is an error even when the workflow job succeeded.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function verifyReports(dir, manifest, manifestSha256) {
  const hasNavigation = (r) => r?.pass === true && r.checks?.length >= 21 && r.checks.every((c) => c.pass === true) &&
    ['hover', 'definition', 'build'].every((op) => r.samples?.[op]?.peakBytes > 0 &&
      (op === 'build' || r.samples[op].astBytes > 0));
  const load = (file) => JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const sameBuild = (report) => report.package?.manifestSha256 === manifestSha256 &&
    report.package.version === manifest.version;
  const repro = load('reproducibility.json');
  if (!repro.identical || repro.differing?.length !== 0 || repro.files !== manifest.files.length ||
      repro.manifestSha256 !== manifestSha256) throw new Error('reproducibility.json: missing or mismatched build evidence');
  const node = load('node.json');
  const stdin = manifest.targets?.['wasm32-wasi-console']?.stdin;
  const hasStdin = (r) => r?.pass === true && /^[a-f0-9]{64}$/.test(r.sha256) && r.bytes > 0 &&
    r.checks?.length === 6 && ['utf8', 'binary', 'empty', 'default', 'type', 'limit'].every(
      name => r.checks.some(c => c.name === name && c.pass === true));
  if (stdin && (stdin.mode !== 'buffered' || stdin.maxBytes !== (1 << 20) || !hasStdin(node.stdin) ||
      node.native?.artifacts?.stdin !== node.stdin.sha256 || !node.native?.checks?.some(
        c => c.pass === true && c.native === node.stdin.sha256 && c.wasmHosted === node.stdin.sha256))) {
    throw new Error('node.json: missing or different native and hosted stdin evidence');
  }
  if (manifest.navigation && !hasNavigation(node.navigation)) throw new Error('node.json: missing navigation evidence');
  if (node.pass !== true || node.package !== manifest.version || node.manifestSha256 !== manifestSha256 ||
      !node.native?.checks?.length) throw new Error('node.json: need passing hosted and native checks for this pack');
  const libcxx = manifest.targets?.['wasm32-wasi-console']?.libcxx;
  if (libcxx) {
    const evidence = node.libcxx;
    const checks = evidence?.checks;
    if (!evidence?.pass || !evidence.hostCompiler || !checks?.length || checks.some((c) => !c.pass) ||
        !['-O0', '-O2'].every((opt) => ['original', 'header-edited'].every((label) => {
          const m = evidence.measurements?.[opt]?.[label];
          return m?.peakMemoryBytes > 0 && m.artifactBytes > 0 && /^[a-f0-9]{64}$/.test(m.sha256) &&
            checks.some((c) => c.host && c.name.includes(`${label} ${opt} stdout`)) &&
            checks.some((c) => c.native === m.sha256 && c.hosted === m.sha256);
        }))) throw new Error('node.json: missing libc++ cross-compiler or native execution evidence');
  }
  for (const engine of ['chromium', 'firefox', 'webkit']) {
    const suites = ['llvm01', 'bundle', 'lifecycle', 'offline'];
    if (engine !== 'webkit') suites.push('offline-cache');
    for (const suite of suites) {
      const file = `${suite}-${engine}.json`;
      const report = load(file);
      if (stdin && suite === 'bundle' && (!hasStdin(report.stdin) || report.stdin.offline !== true ||
          report.stdin.sha256 !== node.stdin.sha256 || report.stdin.bytes !== node.stdin.bytes)) {
        throw new Error(`${file}: missing or different offline stdin evidence`);
      }
      if (manifest.navigation && suite === 'bundle' &&
          (!hasNavigation(report.navigation) || !report.navigation.offline)) {
        throw new Error(`${file}: missing offline navigation evidence`);
      }
      if (libcxx && suite === 'bundle' && (!report.libcxx?.pass || !report.libcxx.offline ||
          report.libcxx.exitCode !== 42 || report.libcxx.sha256 !== node.libcxx.measurements['-O0'].original.sha256)) {
        throw new Error(`${file}: missing or different offline libc++ program`);
      }
      if (report.pass !== true || report.browser?.name !== engine || !sameBuild(report) ||
          report.suite !== (suite === 'offline-cache' ? 'offline' : suite) ||
          (suite.startsWith('offline') && report.storage !== (suite === 'offline-cache' ? 'cache' : 'indexeddb'))) {
        throw new Error(`${file}: need a passing report for this pack, browser and suite`);
      }
    }
  }
}
