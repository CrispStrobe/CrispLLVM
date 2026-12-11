#!/usr/bin/env node
// Resolve, verify and lint the immutable build inputs declared in lock/inputs.json.
//
//   node scripts/inputs.mjs fetch    <cacheDir>   download missing inputs, verify all
//   node scripts/inputs.mjs verify   <cacheDir>   verify only; never downloads
//   node scripts/inputs.mjs selftest <cacheDir>   prove altered/truncated inputs are rejected
//   node scripts/inputs.mjs harness  <dir>        download + verify test-only harness files (e.g. labwired-wasm)
//   node scripts/inputs.mjs lint                  lock + workflow pinning rules
//
// Exit status is non-zero on any mismatch. Nothing outside the lock is fetched.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync,
  readdirSync, renameSync, rmSync, statSync, copyFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { execFileSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOCK_PATH = join(ROOT, 'lock', 'inputs.json');

export function loadLock(path = LOCK_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

// Every downloadable (archive) input, flattened: sources first, then tools.
export function downloadables(lock) {
  return [...Object.entries(lock.sources), ...Object.entries(lock.tools)]
    .filter(([, e]) => e.kind !== 'git')
    .map(([name, e]) => ({ name, ...e }));
}

// Test-only files (harness entries with a files map): fetched by `harness`, never
// part of a package or of the build cache key.
export function harnessFiles(lock) {
  return Object.entries(lock.harness || {}).filter(([, e]) => e && typeof e === 'object' && e.files)
    .flatMap(([name, e]) => Object.entries(e.files).map(([file, f]) => ({ name: `${name}/${file}`, dir: name, file, ...f })));
}

// Git inputs: one commit, fetched alone and checked by commit AND tree hash
// (both content addresses), with no local changes.
export function gitInputs(lock) {
  return Object.entries(lock.sources).filter(([, e]) => e.kind === 'git').map(([name, e]) => ({ name, ...e }));
}

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export function verifyGit(entry, dir) {
  if (!existsSync(join(dir, '.git'))) return { ok: false, why: 'missing' };
  try {
    const commit = git(['rev-parse', 'HEAD'], dir);
    const tree = git(['rev-parse', 'HEAD^{tree}'], dir);
    if (commit !== entry.commit) return { ok: false, why: `commit ${commit} != locked ${entry.commit}` };
    if (tree !== entry.tree) return { ok: false, why: `tree ${tree} != locked ${entry.tree}` };
    if (git(['status', '--porcelain', '--untracked-files=all'], dir)) return { ok: false, why: 'working tree differs from the commit' };
    return { ok: true, digest: `${commit} tree ${tree}` };
  } catch (e) {
    return { ok: false, why: e.message.split('\n')[0] };
  }
}

function fetchGit(entry, dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  git(['init', '-q'], dir);
  git(['fetch', '-q', '--depth', '1', entry.repository, entry.commit], dir);
  git(['-c', 'advice.detachedHead=false', 'checkout', '-q', '--detach', 'FETCH_HEAD'], dir);
}

export async function sha256File(path) {
  const h = createHash('sha256');
  await pipeline(createReadStream(path), h);
  return h.digest('hex');
}

export async function verifyFile(entry, path) {
  if (!existsSync(path)) return { ok: false, why: 'missing' };
  const bytes = statSync(path).size;
  if (entry.bytes !== undefined && bytes !== entry.bytes) {
    return { ok: false, why: `length ${bytes} != locked ${entry.bytes}` };
  }
  const digest = await sha256File(path);
  if (digest !== entry.sha256) return { ok: false, why: `sha256 ${digest} != locked ${entry.sha256}` };
  return { ok: true, digest, bytes };
}

async function download(entry, dest) {
  const tmp = `${dest}.part`;
  rmSync(tmp, { force: true });
  const res = await fetch(entry.url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${entry.url}: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  const v = await verifyFile(entry, tmp);
  if (!v.ok) {
    rmSync(tmp, { force: true });
    throw new Error(`${entry.name}: downloaded bytes rejected: ${v.why}`);
  }
  renameSync(tmp, dest);
}

async function cmdFetchOrVerify(cacheDir, allowDownload, libcxxOnly = false) {
  mkdirSync(cacheDir, { recursive: true });
  const lock = loadLock();
  let bad = 0;
  for (const e of downloadables(lock)) {
    if (libcxxOnly && !['llvm-project', 'ninja'].includes(e.name)) continue;
    const path = join(cacheDir, e.file);
    let v = await verifyFile(e, path);
    if (!v.ok && allowDownload) {
      if (existsSync(path)) {
        console.error(`REJECT ${e.name}: cached ${e.file}: ${v.why}; refetching`);
        rmSync(path);
      }
      await download(e, path);
      v = await verifyFile(e, path);
    }
    if (v.ok) console.log(`OK     ${e.name} ${e.file} sha256:${v.digest}`);
    else { console.error(`REJECT ${e.name} ${e.file}: ${v.why}`); bad++; }
  }
  for (const e of libcxxOnly ? [] : gitInputs(lock)) {
    const dir = join(cacheDir, e.dir);
    let v = verifyGit(e, dir);
    if (!v.ok && allowDownload) {
      if (v.why !== 'missing') console.error(`REJECT ${e.name}: cached ${e.dir}: ${v.why}; refetching`);
      fetchGit(e, dir);
      v = verifyGit(e, dir);
    }
    if (v.ok) console.log(`OK     ${e.name} ${e.dir} ${v.digest}`);
    else { console.error(`REJECT ${e.name} ${e.dir}: ${v.why}`); bad++; }
  }
  if (bad) process.exit(1);
}

// Proves the verifier rejects altered inputs rather than trusting that it would.
async function cmdSelftest(cacheDir) {
  const lock = loadLock();
  const e = downloadables(lock).find((x) => x.name === 'ninja');
  const good = join(cacheDir, e.file);
  const ok = await verifyFile(e, good);
  if (!ok.ok) throw new Error(`selftest needs a verified ${e.file} in ${cacheDir}: ${ok.why}`);
  const scratch = join(cacheDir, 'selftest');
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(scratch);
  const cases = [];

  const flipped = join(scratch, 'flipped');
  copyFileSync(good, flipped);
  const buf = readFileSync(flipped);
  buf[buf.length >> 1] ^= 0x01;
  writeFileSync(flipped, buf);
  cases.push(['one flipped bit', e, flipped]);

  const truncated = join(scratch, 'truncated');
  writeFileSync(truncated, readFileSync(good).subarray(0, -1));
  cases.push(['truncated by one byte', e, truncated]);

  cases.push(['altered lock digest', { ...e, sha256: '0'.repeat(64) }, good]);
  cases.push(['missing file', e, join(scratch, 'absent')]);

  let failed = 0;
  for (const [label, entry, path] of cases) {
    const v = await verifyFile(entry, path);
    if (v.ok) { console.error(`SELFTEST FAIL: ${label} was accepted`); failed++; }
    else console.log(`SELFTEST ok: ${label} rejected (${v.why})`);
  }
  rmSync(scratch, { recursive: true, force: true });
  if (failed) process.exit(1);
}

function cmdLint() {
  const problems = [];
  const lockText = readFileSync(LOCK_PATH, 'utf8');
  const lock = JSON.parse(lockText);
  for (const e of downloadables(lock)) {
    if (!/^[0-9a-f]{64}$/.test(e.sha256 || '')) problems.push(`${e.name}: sha256 missing or malformed`);
    if (!/^https:\/\//.test(e.url || '')) problems.push(`${e.name}: url must be https`);
  }
  for (const e of harnessFiles(lock)) {
    if (!/^[0-9a-f]{64}$/.test(e.sha256 || '')) problems.push(`${e.name}: sha256 missing or malformed`);
    if (!/^https:\/\//.test(e.url || '')) problems.push(`${e.name}: url must be https`);
  }
  for (const [name, s] of Object.entries(lock.sources)) {
    if (!/^[0-9a-f]{40}$/.test(s.commit || '')) problems.push(`${name}: full commit required`);
    if (s.kind === 'git') {
      if (!/^[0-9a-f]{40}$/.test(s.tree || '')) problems.push(`${name}: git input needs its tree hash`);
      if (!/^https:\/\//.test(s.repository || '')) problems.push(`${name}: git repository must be https`);
      if (!/^[A-Za-z0-9._-]+$/.test(s.dir || '')) problems.push(`${name}: git input needs a plain dir name`);
    }
  }
  for (const [name, c] of Object.entries(lock.containers)) {
    if (!/^sha256:[0-9a-f]{64}$/.test(c.digest || '')) problems.push(`container ${name}: digest required`);
  }
  for (const [name, sha] of Object.entries(lock.actions)) {
    if (!/^[0-9a-f]{40}$/.test(sha)) problems.push(`action ${name}: commit sha required`);
  }

  const wfDir = join(ROOT, '.github', 'workflows');
  const checked = [[LOCK_PATH, lockText]];
  for (const f of existsSync(wfDir) ? readdirSync(wfDir) : []) {
    const p = join(wfDir, f);
    const text = readFileSync(p, 'utf8');
    checked.push([p, text]);
    for (const m of text.matchAll(/uses:\s*([^\s#]+)/g)) {
      const [action, ref] = m[1].split('@');
      if (action.startsWith('./')) continue;
      // A sub-action (owner/repo/path) is pinned by its repository's commit.
      const repo = action.split('/').slice(0, 2).join('/');
      if (lock.actions[repo] !== ref) problems.push(`${f}: ${m[1]} is not the locked commit of ${repo}`);
    }
    for (const m of text.matchAll(/image:\s*([^\s#]+)/g)) {
      const ref = m[1];
      const ok = Object.values(lock.containers).some((c) => ref === `${c.image}@${c.digest}`);
      if (!ok) problems.push(`${f}: container ${ref} is not a locked image@digest`);
    }
  }
  for (const s of ['build-native.sh', 'build-wasm.sh', 'build-wasi-libcxx.sh']) {
    const p = join(ROOT, 'scripts', s);
    if (existsSync(p)) checked.push([p, readFileSync(p, 'utf8')]);
  }
  for (const [p, text] of checked) {
    // "latest" as a version/tag is forbidden; prose in comments is not a reference.
    for (const line of text.split('\n')) {
      if (/^\s*#/.test(line)) continue;
      if (/[:@"'\s]latest\b/.test(line) && !/"comment"/.test(line)) {
        problems.push(`${p}: moving reference: ${line.trim()}`);
      }
    }
    if (/emsdk\s+install|curl\s|wget\s|git\s+clone/.test(text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')) &&
        !p.endsWith('.json')) {
      problems.push(`${p}: undeclared download command; fetch through scripts/inputs.mjs`);
    }
  }
  if (problems.length) {
    for (const p of problems) console.error(`LINT ${p}`);
    process.exit(1);
  }
  console.log(`lint ok: ${checked.length} files`);
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'fetch') await cmdFetchOrVerify(arg || '.cache/inputs', true);
else if (cmd === 'fetch-libcxx' || cmd === 'verify-libcxx') await cmdFetchOrVerify(arg || '.cache/inputs', cmd === 'fetch-libcxx', true);
else if (cmd === 'verify') await cmdFetchOrVerify(arg || '.cache/inputs', false);
else if (cmd === 'selftest') await cmdSelftest(arg || '.cache/inputs');
else if (cmd === 'lint') cmdLint();
else if (cmd === 'harness') {
  let bad = 0;
  for (const e of harnessFiles(loadLock())) {
    const dir = join(arg || '.cache/harness', e.dir);
    mkdirSync(dir, { recursive: true });
    const path = join(dir, e.file);
    let v = await verifyFile(e, path);
    if (!v.ok) { rmSync(path, { force: true }); await download(e, path); v = await verifyFile(e, path); }
    if (v.ok) console.log(`OK     ${e.name} sha256:${v.digest}`);
    else { console.error(`REJECT ${e.name}: ${v.why}`); bad++; }
  }
  if (bad) process.exit(1);
}
else if (cmd) { console.error(`unknown command ${cmd}`); process.exit(2); }
