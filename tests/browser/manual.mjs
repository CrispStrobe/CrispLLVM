// Local T7 operator session. All navigation and network transitions are
// controlled here. Never treat an operator's label as a browser identity.
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function manualSession({ appOrigin, pkgUrl, pack, timeoutMs, label, dir, samples,
  startPackageServer, stopPackageServer, setFailPath, packSize }) {
  if (!label || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(label) || !dir || dir.startsWith('--')) {
    throw new Error('Use --manual <short-host-label> --report-dir <new-dir>');
  }
  if (!Number.isInteger(samples) || samples < 1 || samples > 200 || !Number.isInteger(timeoutMs) ||
      timeoutMs < 1000 || timeoutMs > 2147483647) throw new Error('Invalid samples or timeout');
  mkdirSync(dir); // A fresh directory prevents accidental receipt replacement.
  const path = '/run/' + randomUUID();
  const cacheName = 'crispllvm-t7-' + randomUUID();
  const phases = ['llvm01', 'install', 'offline', 'recover'];
  const startedAt = new Date().toISOString();
  const offline = { suite: 'offline', storage: 'indexeddb', phases: {}, pass: false };
  let step = 0, timer, busy = false, agent, original;
  let finish;
  const done = new Promise((resolve) => { finish = resolve; });
  const save = (report) => {
    const file = join(dir, report.suite + '-' + label + '.json');
    const receipt = { ...report, package: pack, browser: { name: 'external', version: 'see userAgent', ...agent },
      operator: { label, samples, startedAt, finishedAt: new Date().toISOString(), shortRun: samples < 20 } };
    writeFileSync(file, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
    console.log(report.pass ? 'PASS' : 'FAIL', file);
  };
  function arm() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      console.error('Timed out waiting for', phases[step]);
      finish(false);
    }, timeoutMs);
  }
  async function handle(req, res) {
    const reject = (code) => { res.writeHead(code).end(); return true; };
    if (req.headers.host !== new URL(appOrigin).host) return reject(403);
    if (req.url !== path + '/' + step) return req.method === 'GET' && !req.url.startsWith('/run/') ? false : reject(404);
    const phase = phases[step];
    if (!phase || busy) return reject(409);
    if (req.method === 'GET') {
      const cfg = { phase, pkgUrl, pin: pack.manifestSha256, cacheName, samples };
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
        'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' });
      res.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>CrispLLVM test</title>
        <h1>CrispLLVM · ${label}</h1><p>Keep this page open until both reports finish.</p>
        <p id="status">Running ${phase} (${step + 1}/4)…</p>
        <script type="module">import { run } from '/tests/browser/manual-client.mjs'; run(${JSON.stringify(cfg)})</script>`);
      return true;
    }
    if (req.method !== 'POST' || req.headers.origin !== appOrigin ||
        req.headers['content-type'] !== 'application/json') return reject(403);
    busy = true;
    const reply = (value, callback) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value), callback);
    try {
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 512 * 1024) return reject(413);
      }
      const { cmd, arg, result, userAgent, webdriver } = JSON.parse(body);
      if (phase === 'install' && cmd === 'failPath' && (arg === 'lld.wasm' || arg === null)) {
        setFailPath(arg);
        reply(true);
        return true;
      }
      if (cmd !== 'report' || !result || typeof userAgent !== 'string' || !userAgent ||
          (agent && (agent.userAgent !== userAgent || agent.webdriver !== (webdriver ?? null)))) return reject(400);
      agent = { userAgent, webdriver: webdriver ?? null };
      const counts = { llvm01: 10, install: 4, offline: 8, recover: 3 };
      let pass = result.pass === true && Array.isArray(result.checks) &&
        result.checks.length === counts[phase] && result.checks.every((c) => c.pass === true);
      if (phase === 'llvm01') {
        original = result.artifacts?.['original-O0'];
        pass &&= result.package?.manifestSha256 === pack.manifestSha256 && /^[\da-f]{64}$/.test(original);
        save({ ...result, suite: 'llvm01', pass });
      } else {
        pass &&= result.phase === phase && result.storage === 'indexeddb';
        if (phase === 'install') pass &&= result.install?.manifestSha256 === pack.manifestSha256;
        if (phase === 'offline') pass &&= result.timing?.cold?.totalMs?.n === samples &&
          result.timing?.warm?.totalMs?.n === samples && result.checks.some((c) => c.artifacts?.[original] === 2 * samples);
        offline.phases[phase] = result;
        if (!pass || phase === 'recover') {
          offline.pass = pass;
          if (pass) offline.size = await packSize();
          save(offline);
        }
      }
      console.log(phase, pass ? 'passed' : result.error || 'failed');
      clearTimeout(timer);
      if (!pass || phase === 'recover') {
        step = phases.length;
        reply({ pass }, () => finish(pass));
      } else {
        if (phase === 'install') await stopPackageServer();
        if (phase === 'offline') await startPackageServer();
        arm();
        reply({ next: path + '/' + (++step) });
      }
    } catch (error) {
      console.error(error.message);
      clearTimeout(timer);
      reject(400);
      finish(false);
    } finally { busy = false; }
    return true;
  }
  arm();
  console.log('Package port', new URL(pkgUrl).port);
  console.log('Open', appOrigin + path + '/0');
  return { handle, done };
}
