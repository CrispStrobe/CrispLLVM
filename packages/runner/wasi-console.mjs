// A minimal WASI preview1 console host for programs built with the
// wasm32-wasi-console profile (LLVM-12). It provides exactly what a console
// program needs: argv/environ, stdout/stderr via fd_write, proc_exit, clocks and
// random. There is no filesystem and no stdin: fd_read returns EOF on fd 0 and
// every path call returns ENOSYS/EBADF, so the program fails visibly instead of
// touching anything. Browser and Node compatible; no dependencies.

const ERRNO = { SUCCESS: 0, BADF: 8, INVAL: 28, NOSYS: 52 };

class ProcExit extends Error {
  constructor(code) { super(`exit ${code}`); this.code = code; }
}

// stdoutEncoding: 'utf-8' (default) or 'latin1' (one character per byte, for
// programs that write binary bytes).
// onOutput(fd, text): called for every write as it happens (fd 1 or 2).
export async function runWasiConsole(bytes, { args = ['program'], env = {}, maxOutputBytes = 1 << 20, stdoutEncoding = 'utf-8', onOutput,
  now = () => Date.now(), random = (buf) => crypto.getRandomValues(buf) } = {}) {
  if (!bytes || !bytes.byteLength) throw new Error('no artifact: refusing to run');
  const module = await WebAssembly.compile(bytes);
  let memory = null;
  let stdout = '';
  let stderr = '';
  let truncated = false;
  // 'latin1' is ISO-8859-1, one code point per byte. (The WHATWG 'latin1' label
  // means windows-1252, which would remap 0x80-0x9F.)
  const byteDecoder = { decode: (b = new Uint8Array(0)) => { let t = ''; for (const x of b) t += String.fromCharCode(x); return t; } };
  const decoders = stdoutEncoding === 'latin1' ? [byteDecoder, byteDecoder] : [new TextDecoder(stdoutEncoding), new TextDecoder(stdoutEncoding)];
  const view = () => new DataView(memory.buffer);
  const u8 = () => new Uint8Array(memory.buffer);
  const enc = new TextEncoder();
  const argBufs = args.map((a) => enc.encode(`${a}\0`));
  const envBufs = Object.entries(env).map(([k, v]) => enc.encode(`${k}=${v}\0`));
  const sizes = (list) => [list.length, list.reduce((n, b) => n + b.length, 0)];
  const writeList = (list, ptrs, buf) => {
    let p = buf;
    list.forEach((b, i) => { view().setUint32(ptrs + 4 * i, p, true); u8().set(b, p); p += b.length; });
    return ERRNO.SUCCESS;
  };
  const wasi = {
    args_sizes_get: (c, s) => { const [n, b] = sizes(argBufs); view().setUint32(c, n, true); view().setUint32(s, b, true); return 0; },
    args_get: (ptrs, buf) => writeList(argBufs, ptrs, buf),
    environ_sizes_get: (c, s) => { const [n, b] = sizes(envBufs); view().setUint32(c, n, true); view().setUint32(s, b, true); return 0; },
    environ_get: (ptrs, buf) => writeList(envBufs, ptrs, buf),
    fd_write: (fd, iovs, iovsLen, nwritten) => {
      if (fd !== 1 && fd !== 2) return ERRNO.BADF;
      let n = 0;
      for (let i = 0; i < iovsLen; i++) {
        const ptr = view().getUint32(iovs + 8 * i, true);
        const len = view().getUint32(iovs + 8 * i + 4, true);
        const text = decoders[fd - 1].decode(u8().subarray(ptr, ptr + len), { stream: true });
        if (stdout.length + stderr.length + text.length > maxOutputBytes) truncated = true;
        else {
          if (fd === 1) stdout += text; else stderr += text;
          if (text) onOutput?.(fd, text);
        }
        n += len;
      }
      view().setUint32(nwritten, n, true);
      return ERRNO.SUCCESS;
    },
    fd_read: (fd, iovs, iovsLen, nread) => {
      if (fd !== 0) return ERRNO.BADF;
      view().setUint32(nread, 0, true); // stdin is empty: EOF
      return ERRNO.SUCCESS;
    },
    fd_close: (fd) => (fd <= 2 ? ERRNO.SUCCESS : ERRNO.BADF),
    fd_seek: () => ERRNO.BADF,
    fd_fdstat_get: (fd, out) => {
      if (fd > 2) return ERRNO.BADF;
      u8().fill(0, out, out + 24);
      view().setUint8(out, 2); // character device
      return ERRNO.SUCCESS;
    },
    fd_fdstat_set_flags: () => ERRNO.NOSYS,
    fd_prestat_get: () => ERRNO.BADF,   // no preopened directories
    fd_prestat_dir_name: () => ERRNO.BADF,
    fd_filestat_get: () => ERRNO.BADF,
    path_open: () => ERRNO.NOSYS,
    path_filestat_get: () => ERRNO.NOSYS,
    clock_time_get: (_id, _precision, out) => {
      view().setBigUint64(out, BigInt(Math.round(now())) * 1000000n, true);
      return ERRNO.SUCCESS;
    },
    clock_res_get: (_id, out) => { view().setBigUint64(out, 1000000n, true); return ERRNO.SUCCESS; },
    random_get: (buf, len) => { random(u8().subarray(buf, buf + len)); return ERRNO.SUCCESS; },
    sched_yield: () => ERRNO.SUCCESS,
    poll_oneoff: () => ERRNO.NOSYS,
    proc_raise: () => ERRNO.NOSYS,
    proc_exit: (code) => { throw new ProcExit(code); },
  };
  const imports = WebAssembly.Module.imports(module);
  const foreign = imports.filter((i) => i.module !== 'wasi_snapshot_preview1' || !(i.name in wasi));
  if (foreign.length) {
    throw new Error(`module requires imports this console does not provide: ${foreign.map((i) => `${i.module}.${i.name}`).join(', ')}`);
  }
  const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasi });
  memory = instance.exports.memory;
  if (typeof instance.exports._start !== 'function') throw new Error('module has no _start (not a WASI command)');
  let exitCode = 0;
  try {
    instance.exports._start();
  } catch (e) {
    if (e instanceof ProcExit) exitCode = e.code;
    else throw e;
  }
  stdout += decoders[0].decode();
  stderr += decoders[1].decode();
  return { stdout, stderr, exitCode, truncated };
}
