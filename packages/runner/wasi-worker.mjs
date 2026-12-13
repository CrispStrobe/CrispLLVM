// Run a WASI console program in its own Worker: output streams to the page as it
// is written, Stop and a time limit terminate the Worker (so a program that
// never returns cannot hold the page), and the result names how it ended.
// The single-file adapter embeds the Worker source; no extra file is fetched.
//   const run = runWasiInWorker(bytes, { onOutput: (fd, text) => ..., timeoutMs });
//   const { exitCode, stdout, stderr, truncated } = await run.result;   // or run.stop()
// Rejections carry code 'stopped' | 'timeout' | 'failed'.
import { snapshotStdin } from './wasi-console.mjs';

export const WASI_WORKER_MAIN = `self.onmessage = async ({ data }) => {
  try {
    const r = await runWasiConsole(data.bytes, { args: data.args, env: data.env, stdin: data.stdin, stdoutEncoding: data.stdoutEncoding,
      maxOutputBytes: data.maxOutputBytes, onOutput: (fd, text) => self.postMessage({ type: 'output', fd, text }) });
    self.postMessage({ type: 'exit', result: r });
  } catch (e) {
    self.postMessage({ type: 'error', message: String(e && e.message || e) });
  }
};`;

export function runWasiInWorker(bytes, { onOutput, timeoutMs = 10000, args = ['program'], env = {}, stdin, stdoutEncoding = 'utf-8',
  maxOutputBytes = 1 << 20, workerSource } = {}) {
  if (!bytes || !bytes.byteLength) throw new Error('no artifact: refusing to run');
  const input = snapshotStdin(stdin);
  // eslint-disable-next-line no-undef
  const source = workerSource || (typeof EMBEDDED_WASI_WORKER_SOURCE === 'string' ? EMBEDDED_WASI_WORKER_SOURCE : null);
  if (!source) throw new Error('runWasiInWorker needs the single-file adapter (or workerSource)');
  // Transfer only private copies. Preserve byte offsets for subviews and
  // never detach an ArrayBuffer that the caller may want to run again.
  const view = ArrayBuffer.isView(bytes)
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes);
  const copy = view.slice();
  let url, worker, timer;
  let settle;
  let done = false;
  const result = new Promise((resolve, reject) => { settle = { resolve, reject }; });
  const finish = (fn, value) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    worker?.terminate();
    if (url) URL.revokeObjectURL(url);
    fn(value);
  };
  const fail = (code, message) => finish(settle.reject, Object.assign(new Error(message), { code }));
  const failureMessage = (error) => {
    try { return String(error?.message ?? error); }
    catch { return 'the run Worker failed'; }
  };
  try {
    url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    worker = new Worker(url, { type: 'module' });
    timer = setTimeout(() => fail('timeout', `the program did not finish within ${timeoutMs} ms`), timeoutMs);
    worker.onmessage = ({ data }) => {
      if (done) return;
      if (data.type === 'output') {
        try { onOutput?.(data.fd, data.text); }
        catch (e) { fail('failed', failureMessage(e)); }
      } else if (data.type === 'exit') finish(settle.resolve, data.result);
      else if (data.type === 'error') fail('failed', data.message);
    };
    worker.onerror = (e) => { e.preventDefault?.(); fail('failed', e.message || 'the run Worker failed'); };
    worker.onmessageerror = () => fail('failed', 'the run Worker message could not be decoded');
    worker.postMessage({ bytes: copy, args, env, stdin: input, stdoutEncoding, maxOutputBytes }, [copy.buffer, input.buffer]);
  } catch (e) {
    // Environmental startup and structured-clone failures use the public
    // result promise and release resources even before a Worker exists.
    fail('failed', failureMessage(e));
  }
  return { result, stop: () => fail('stopped', 'Stopped.') };
}
