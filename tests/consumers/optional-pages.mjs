// The separate release trains each start at 0.1.0. Their manifest pins,
// installed sizes and reference outputs must never be interchangeable.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sha256 } from './pack.mjs';

const releases = {
  mos: {
    '0.1.0': {
      name: 'crispllvm-mos-eater', files: 48, bytes: 70966457,
      commit: '0a0f1671dad13e56e588946a54e6943853e2845a', run: 48935429115,
      pin: 'f8842385e87fbf3ed7e65cd7c33cf53e58a7a6b2cc2ce824bb704c912679d93c',
      // mos-reference.json at -Os with full LTO, factors 7 and 8.
      images: {
        eater: ['453ea03dfdcc3c24e3d872e07278f6c5509d6894e880723202f29a3e8ca9eb21',
          '417e4578db594d1f0b0afe018d88df856903de46db2a4c434ef8c4281fa63ebd'],
      },
    },
    '0.1.1': {
      name: 'crispllvm-mos-eater', files: 48, bytes: 70981450,
      commit: '20746e6c6d2f776a5c64c6debe146b160961b7a1', run: 49818550510,
      pin: 'c6f08f592ccad7195e88c31baf5f7583ca4c22f3887e7773520a6af02c927bae',
      images: {
        eater: ['453ea03dfdcc3c24e3d872e07278f6c5509d6894e880723202f29a3e8ca9eb21',
          '417e4578db594d1f0b0afe018d88df856903de46db2a4c434ef8c4281fa63ebd'],
      },
    },
  },
  z80: {
    '0.1.0': {
      name: 'crispllvm-z80', files: 18, bytes: 69620433,
      commit: 'c05add21775c26c0e800cdce02c52b82086c824f', run: 48969927323,
      pin: '02857d28a596c517e6e66002db1cb8cf6504e15ec009b39ae2db1effb3c53408',
      // z80-reference.json at -Os, factors 7 and 8.
      images: {
        bench: ['fea335bc0886c6f449490826ff597f062025fadb47f2d8c7d7f915e4ccc84918',
          '1cc7dfbe7814f71149ce34326dcd90eca0a1ddbce4641871b376c8df52b30115'],
        cpm: ['ab41057e58403fe43ee57cc03c30c068cb923710d5d3311815e253109184895e',
          '1fa6a0c0cfc39cf5c4ce0105cfa8cd4aa1f8c13a594b81f577a54432f96cc884'],
      },
    },
    '0.1.1': {
      name: 'crispllvm-z80', files: 18, bytes: 69635426,
      commit: '20746e6c6d2f776a5c64c6debe146b160961b7a1', run: 49818557073,
      pin: 'bba616b256ed51331108f0fc88f2e4aec15fb88acaf02c8f66d62e67ddfa03c4',
      images: {
        bench: ['fea335bc0886c6f449490826ff597f062025fadb47f2d8c7d7f915e4ccc84918',
          '1cc7dfbe7814f71149ce34326dcd90eca0a1ddbce4641871b376c8df52b30115'],
        cpm: ['ab41057e58403fe43ee57cc03c30c068cb923710d5d3311815e253109184895e',
          '1fa6a0c0cfc39cf5c4ce0105cfa8cd4aa1f8c13a594b81f577a54432f96cc884'],
      },
    },
  },
  xtensa: {
    '0.1.0': {
      // Reviewed stable candidate; publication and hosted stable qualification
      // are separate. The run below supplies the unchanged native oracle only.
      name: 'crispllvm-xtensa-esp32', files: 15, bytes: 69820875,
      commit: '8bdfcfffef83f67e02c6f4186f31f0e0bdb02a82', run: 49008516394,
      pin: 'fb1e4d6aef30ab5901f531fc08f7f1c281e7807d44b9acbe9ac7c7ec167196ec',
      reference: { path: './xtensa-0.1.0-native.json',
        sha256: '06e4f42e33c6f6961cdf939ef4d994d2aef1b67b6b10ebf7b58bf84bcba1788b' },
      // Full hosted ELF digests matched in the local three-engine stable replay.
      // compareEsp32 separately verifies native loaded bytes and CPU execution.
      images: { esp32: [
        { opt: '-O0', factor: 7, bytes: 9516,
          sha256: '0ec408e24bd66dcc34eff3daa64b33a5cc9a803895ebbb35e991b1768b566bcf' },
        { opt: '-O0', factor: 8, bytes: 9516,
          sha256: '9b5c17f61bddd781e8b33951775cb83ed8b8fc8555f667c25421ee53d2a7f441' },
        { opt: '-Os', factor: 7, bytes: 9492,
          sha256: '111e81e563e358b2fe447abc24873b5bf3ba8fd068ac9d86dc7578190934839f' },
        { opt: '-Os', factor: 8, bytes: 9492,
          sha256: '40c871892abe90f68d6a81407b44c620ca9f5c9b6ac0fafe6a39b7c2a6d0b659' },
        { opt: '-O2', factor: 7, bytes: 9604,
          sha256: '1842b21109d2317e5847ff6839dd57a6466046e3bd9165d6bbb8af991dba9fcc' },
        { opt: '-O2', factor: 8, bytes: 9604,
          sha256: 'ba5a05396fb96b87ff15831cb2701a50c1044d1c00d1ed80ea471ba0a09b0d12' },
      ] },
    },
    '0.1.1': {
      name: 'crispllvm-xtensa-esp32', files: 15, bytes: 69833160,
      commit: '20746e6c6d2f776a5c64c6debe146b160961b7a1', run: 49818563880,
      pin: 'b9a71ed635438d2fb0966c0f3462d26844090e30a62ddd19d2f3ae90720eec35',
      reference: { path: './xtensa-0.1.0-native.json',
        sha256: '06e4f42e33c6f6961cdf939ef4d994d2aef1b67b6b10ebf7b58bf84bcba1788b' },
      images: { esp32: [
        { opt: '-O0', factor: 7, bytes: 9516,
          sha256: '0ec408e24bd66dcc34eff3daa64b33a5cc9a803895ebbb35e991b1768b566bcf' },
        { opt: '-O0', factor: 8, bytes: 9516,
          sha256: '9b5c17f61bddd781e8b33951775cb83ed8b8fc8555f667c25421ee53d2a7f441' },
        { opt: '-Os', factor: 7, bytes: 9492,
          sha256: '111e81e563e358b2fe447abc24873b5bf3ba8fd068ac9d86dc7578190934839f' },
        { opt: '-Os', factor: 8, bytes: 9492,
          sha256: '40c871892abe90f68d6a81407b44c620ca9f5c9b6ac0fafe6a39b7c2a6d0b659' },
        { opt: '-O2', factor: 7, bytes: 9604,
          sha256: '1842b21109d2317e5847ff6839dd57a6466046e3bd9165d6bbb8af991dba9fcc' },
        { opt: '-O2', factor: 8, bytes: 9604,
          sha256: 'ba5a05396fb96b87ff15831cb2701a50c1044d1c00d1ed80ea471ba0a09b0d12' },
      ] },
    },
  },
};

export function optionalRelease(family, version = '0.1.0') {
  assert.ok(Object.hasOwn(releases, family), 'unknown optional compiler');
  assert.ok(Object.hasOwn(releases[family], version), 'no reviewed ' + family + ' release for ' + version);
  return { family, version, ...releases[family][version] };
}

export function optionalDeployment(family, text, indexSha256) {
  assert.equal(sha256(text), indexSha256, 'live index differs from deployment');
  const { schema, packs } = JSON.parse(text);
  assert.equal(schema, 'crispllvm-pack-index/1');
  assert.ok(Array.isArray(packs) && packs.length, 'empty optional index');
  const seen = new Set();
  for (const entry of packs) {
    const { version } = entry;
    assert.equal(entry.family, family);
    assert.match(version, /^\d+\.\d+\.\d+$/);
    assert.ok(!seen.has(version), 'duplicate release');
    seen.add(version);
    assert.equal(entry.tag, family + '-v' + version);
    assert.equal(entry.url, 'packs/' + family + '/' + version + '/');
    const release = optionalRelease(family, version);
    assert.equal(entry.manifestSha256, release.pin, 'unreviewed mirror digest');
    assert.equal(entry.files, release.files);
    assert.equal(entry.bytes, release.bytes);
  }
  const [published] = [...seen].sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  return { family, indexSha256, published };
}

// Exercise the installed single-file adapter. The simulated machines stay
// on the host, outside the offline page and the compiler distribution.
export async function checkOptional(page, installation, release) {
  const { family, images } = release;
  assert.equal(installation.name, release.name);
  assert.equal(installation.files, release.files);
  assert.equal(installation.installedBytes, release.bytes);
  if (family === 'xtensa') {
    const { checkXtensa } = await import('./xtensa-pages.mjs');
    return checkXtensa(page, installation, release);
  }
  const fixtures = Object.keys(images).map(profile => {
    const paths = ['calc.c', 'calc.h', profile === 'cpm' ? 'cpm.c' : 'main.c'];
    const sources = Object.fromEntries(paths.map(path => [path, readFileSync(
      new URL('../../packs/' + family + '/fixture/' + path, import.meta.url), 'utf8')]));
    return { profile, sources };
  });
  const { compiled, diagnostics } = await page.evaluate(async ({ installation, fixtures }) => {
    const { cacheName, manifestSha256 } = installation;
    const compiler = window.adapter.createCompiler({ cacheName, manifestSha256 });
    const compiled = [], diagnostics = [];
    try {
      for (const { profile, sources } of fixtures) {
        const options = profile === 'eater' ? { opt: '-Os', lto: true } : { opt: '-Os', profile };
        for (const factor of [7, 8]) {
          // A failed edit must leave this same Worker usable for the next build.
          if (factor === 8) {
            const message = await compiler.compile({ 'bad.c': 'int main(void) { return missing; }' }, options)
              .then(() => '', error => error.message);
            if (!/bad\.c:1:\d+:.*missing/.test(message)) throw new Error('missing C diagnostic: ' + message);
            diagnostics.push({ profile, message: message.split('\n')[0] });
          }
          const project = { ...sources, 'calc.h': sources['calc.h'].replace('FACTOR 7', 'FACTOR ' + factor) };
          const result = await compiler.compile(project, options);
          if (profile !== 'eater' && result.profile !== profile) throw new Error('wrong Z80 profile');
          compiled.push({ profile, factor, bytes: Array.from(result.rom ?? result.bytes), symbols: result.symbols });
        }
      }
    } finally { compiler.dispose(); }
    return { compiled, diagnostics };
  }, { installation, fixtures });
  const cases = [];
  for (const [i, { profile, factor, bytes, symbols }] of compiled.entries()) {
    assert.equal(profile, fixtures[Math.floor(i / 2)].profile);
    assert.equal(factor, 7 + i % 2);
    const image = Uint8Array.from(bytes);
    const digest = sha256(image);
    assert.equal(digest, images[profile][i % 2], profile + ' differs from the native image');
    const expected = factor * 6;
    let observation;
    if (profile === 'eater') {
      const { bootEater } = await import('../../packs/mos/eater.mjs');
      observation = bootEater(image);
      assert.equal(observation.result, expected);
      assert.equal(observation.serial, expected + '\n');
    } else if (profile === 'bench') {
      const { bootBench } = await import('../../packs/z80/bench.mjs');
      assert.equal(symbols._start, 0);
      const { result, latch, cycles } = bootBench(image);
      assert.equal(result, expected);
      assert.equal(latch, expected);
      observation = { result, latch, cycles };
    } else {
      const { bootCpm } = await import('../../packs/z80/cpm.mjs');
      assert.equal(symbols._start, 0x100);
      const runs = bootCpm(image, ['6', '7', '0'], { bss: symbols._result, calc: symbols._calc });
      assert.deepEqual(runs.map(r => [r.output, r.result, r.calls, r.warmBoot]), [
        [expected + '\r\n', expected, 1, true], [5 * factor + '\r\n', 5 * factor, 1, true], ['?', 65535, 0, true],
      ]);
      observation = { runs };
    }
    cases.push({ profile, factor, bytes: image.length, sha256: digest, ...observation });
  }
  assert.equal(cases.length, fixtures.length * 2);
  assert.deepEqual(diagnostics.map(d => d.profile), Object.keys(images));
  const board = JSON.parse(readFileSync(new URL('../../lock/inputs.json', import.meta.url))).harness['bw-board'].commit;
  return { referenceRun: release.run, board, diagnostics, cases };
}
