// LLVM-12 slice 3. Node and the browser's bundled Worker use the same program.
// The reference Clang targets Wasm for a byte comparison. A separate host
// clang++/libc++ build runs the sources directly for the console comparison.
export const LIBCXX_FILES = ['main.cpp', 'words.cc', 'words.h'];
export const libcxxRequest = (files, opt = '-O0', units = ['main.cpp', 'words.cc']) => ({
  target: 'wasm32-wasi-console', cxxLibrary: 'libc++', opt, units, exports: [], files,
});

export function matchesWords(run, repeats) {
  const stdout = 'algorithm\ncompiler\neditor\nlanguage\nstandard-library-container\nvector\n' + 'acelsv'.repeat(repeats) + '\n';
  return run?.stdout === stdout && run.stderr === 'unique=6\n' && run.exitCode === 6 * repeats && !run.truncated;
}

const measure = (r) => ({ peakMemoryBytes: r.memory.peakBytes, artifactBytes: r.artifact?.byteLength ?? 0 });
const failure = (r) => r.ok ? {} : { log: r.log?.slice(0, 3000) };

export async function qualifyWasiLibcxx({ fixture, compile, run, nativeBuild, hostReference }) {
  const checks = [];
  const check = (name, pass, detail = {}) => checks.push({ name: 'libc++ ' + name, pass: !!pass, ...detail });
  const edited = { ...fixture, 'words.h': fixture['words.h'].replace('repeats = 7', 'repeats = 8') };
  const measurements = {};
  for (const opt of ['-O0', '-O2']) {
    // Baselines isolate the cost of opting in from that of parsing STL headers.
    const tiny = { target: 'wasm32-wasi-console', opt, units: ['tiny.cpp'], exports: [],
      files: { 'tiny.cpp': 'int main() { return 0; }\n' } };
    const lite = await compile(tiny);
    const library = await compile({ ...tiny, cxxLibrary: 'libc++' });
    measurements[opt] = { lite: measure(lite), library: measure(library) };
    check(`opt-in changes the digest for the same trivial source ${opt}`,
      lite.ok && library.ok && lite.request.digest !== library.request.digest && lite.memory.peakBytes > 0 && library.memory.peakBytes > 0,
      { ...failure(lite), ...failure(library) });
    for (const [label, files, repeats] of [['original', fixture, 7], ['header-edited', edited, 8]]) {
      const req = libcxxRequest(files, opt);
      const built = await compile(req);
      const result = built.ok ? await run(built.artifact).catch((e) => ({ error: e.message })) : null;
      const imports = built.ok ? WebAssembly.Module.imports(await WebAssembly.compile(built.artifact))
        .map((x) => `${x.module}.${x.name}`).sort() : [];
      measurements[opt][label] = { ...measure(built), sha256: built.sha256, imports };
      check(`${label} ${opt} sorts, deduplicates and exits ${6 * repeats}`,
        built.ok && matchesWords(result, repeats) && built.memory.peakBytes > 0 &&
        imports.includes('wasi_snapshot_preview1.fd_write') && imports.includes('wasi_snapshot_preview1.proc_exit'),
        { result, sha256: built.sha256, ...failure(built) });
      if (nativeBuild) {
        const native = await nativeBuild(req);
        check(`${label} ${opt} native and hosted Clang emit identical Wasm`,
          built.ok && native.ok && native.sha256 === built.sha256, { native: native.sha256, hosted: built.sha256, ...failure(native) });
        const host = hostReference(req);
        check(`${label} ${opt} stdout, stderr and exit match native libc++`,
          matchesWords(result, repeats) && host.stdout === result.stdout && host.stderr === result.stderr && host.exitCode === result.exitCode,
          { host });
      }
    }
  }

  const single = (source) => libcxxRequest({ 'test.cpp': source }, '-O0', ['test.cpp']);
  const clean = await compile({ ...libcxxRequest(fixture), operation: 'check' });
  check('both translation units pass check without linking', clean.ok && !clean.artifact && clean.timings.compile.length === 2 &&
    !clean.timings.link, failure(clean));
  const line = '  values.pu';
  const complete = await compile({ ...single(`#include <vector>\nvoid f(std::vector<int>& values) {\n${line}\n}\n`),
    operation: 'complete', at: { file: 'test.cpp', line: 3, column: line.length + 1 } });
  check('vector member completion offers push_back', complete.ok && !complete.artifact &&
    complete.items.some((item) => item.name === 'push_back'), { names: complete.items?.map((item) => item.name), ...failure(complete) });

  const located = (r, re) => !r.ok && !r.artifact && r.diagnostics.some((d) => d.file === 'test.cpp' &&
    d.severity === 'error' && d.line === 2 && re.test(d.message));
  const malformed = single('#include <vector>\nint main() { std::vector<int> v; v.no_such_method(); }\n');
  for (const operation of ['check', 'build']) {
    const bad = await compile({ ...malformed, operation });
    check(`${operation} locates a malformed vector call on the user line`, located(bad, /no_such_method/), failure(bad));
  }
  const thrown = await compile(single('#include <string>\nint main() { throw std::string("error"); }\n'));
  check('exceptions remain disabled', located(thrown, /exceptions disabled/), failure(thrown));
  const rtti = await compile(single('#include <string>\nstruct B { virtual ~B() {} }; struct D : B {}; D *cast(B *b) { return dynamic_cast<D *>(b); }\n'));
  check('RTTI remains disabled', located(rtti, /rtti|RTTI/), failure(rtti));
  const unresolved = await compile(single('#include <string>\nextern "C" int missing_count(const char *);\n' +
    'int main() { return missing_count(std::string("text").c_str()); }\n'));
  check('undefined symbol maps back to the referring C++ source', !unresolved.ok && !unresolved.artifact &&
    unresolved.stage === 'link' && unresolved.diagnostics.some((d) => d.file === 'test.cpp' &&
      d.code === 'undefined-symbol' && d.symbol === 'missing_count'), failure(unresolved));
  return { pass: checks.every((c) => c.pass), checks, measurements };
}
