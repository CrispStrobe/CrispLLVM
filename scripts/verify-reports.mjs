// The tag job publishes only the expected set of passing reports. A missing
// artifact or stale report is an error even when the workflow job succeeded.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function verifyReports(dir, manifest, manifestSha256) {
  const load = (file) => JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const sameBuild = (report) => report.package?.manifestSha256 === manifestSha256 &&
    report.package.version === manifest.version;
  const repro = load('reproducibility.json');
  if (!repro.identical || repro.differing?.length !== 0 || repro.files !== manifest.files.length ||
      repro.manifestSha256 !== manifestSha256) throw new Error('reproducibility.json: missing or mismatched build evidence');
  const node = load('node.json');
  if (node.pass !== true || node.package !== manifest.version || node.manifestSha256 !== manifestSha256 ||
      !node.native?.checks?.length) throw new Error('node.json: need passing hosted and native checks for this pack');
  for (const engine of ['chromium', 'firefox', 'webkit']) {
    const suites = ['llvm01', 'bundle', 'lifecycle', 'offline'];
    if (engine !== 'webkit') suites.push('offline-cache');
    for (const suite of suites) {
      const file = `${suite}-${engine}.json`;
      const report = load(file);
      if (report.pass !== true || report.browser?.name !== engine || !sameBuild(report) ||
          report.suite !== (suite === 'offline-cache' ? 'offline' : suite) ||
          (suite.startsWith('offline') && report.storage !== (suite === 'offline-cache' ? 'cache' : 'indexeddb'))) {
        throw new Error(`${file}: need a passing report for this pack, browser and suite`);
      }
    }
  }
}
