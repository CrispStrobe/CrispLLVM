// Unit tests for src/templates.mjs and src/index.mjs (LLVM-TEMPLATES).
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRequest, TARGETS } from '../packages/core/llvm-core.mjs';
import {
  TEMPLATE_TARGETS,
  TEMPLATE_CATEGORIES,
  resolveTemplateTarget,
  listTargets,
  listTemplates,
  getTemplate,
  scaffoldTemplate,
  validateTemplate,
  UF2_FAMILY_IDS,
  emitFlashImage,
} from '../src/index.mjs';

const REQUIRED_TARGETS = [
  'avr-uno',
  'rp2040-pico',
  'esp32-c3',
  'esp32-xtensa',
  'stm32-f103',
  'w65c02',
  'z80',
];

const REQUIRED_CATEGORIES = ['led-blink', 'uart-hello', 'i2c-scan', 'nrf24-ping'];

test('TEMPLATE_TARGETS covers all 7 CrispWright targets with complete metadata', () => {
  const targets = listTargets();
  assert.deepEqual(
    targets.map((t) => t.id),
    REQUIRED_TARGETS,
  );
  for (const t of targets) {
    assert.equal(typeof t.name, 'string');
    assert.equal(typeof t.compilerTarget, 'string');
    assert.ok(['general', 'xtensa', 'mos', 'z80'].includes(t.pack));
    assert.ok(['ihex', 'uf2', 'srec'].includes(t.flashFormat));
    assert.ok(t.clockHz > 0);
    assert.ok(t.peripherals.led && t.peripherals.uart && t.peripherals.i2c && t.peripherals.spi);
  }
  assert.equal(TEMPLATE_TARGETS['rp2040-pico'].uf2FamilyId, UF2_FAMILY_IDS.rp2040);
  assert.equal(TEMPLATE_TARGETS['esp32-c3'].uf2FamilyId, UF2_FAMILY_IDS.esp32c3);
  assert.equal(TEMPLATE_TARGETS['esp32-xtensa'].uf2FamilyId, UF2_FAMILY_IDS.esp32);
  assert.equal(TEMPLATE_TARGETS['stm32-f103'].uf2FamilyId, UF2_FAMILY_IDS.stm32f1);
});

test('all target x category templates exist, pass schema validation, and have valid manifests', () => {
  assert.deepEqual([...TEMPLATE_CATEGORIES], REQUIRED_CATEGORIES);
  const all = listTemplates();
  assert.equal(all.length, REQUIRED_TARGETS.length * REQUIRED_CATEGORIES.length);

  for (const target of REQUIRED_TARGETS) {
    for (const category of REQUIRED_CATEGORIES) {
      const tpl = getTemplate(target, category);
      assert.equal(tpl.id, `${target}/${category}`);
      const check = validateTemplate(tpl);
      assert.equal(check.ok, true, `${tpl.id} validation errors: ${check.errors.join('; ')}`);

      // Verify embedded crispllvm.json manifest matches template metadata.
      const manifest = JSON.parse(tpl.files['crispllvm.json']);
      assert.equal(manifest.schema, 'crispllvm-template/v1');
      assert.equal(manifest.id, tpl.id);
      assert.equal(manifest.category, category);
      assert.equal(manifest.build.targetId, target);
      assert.equal(manifest.build.compilerTarget, tpl.build.compilerTarget);

      // Verify clean-room C entry point and header inclusion.
      assert.match(tpl.files['main.c'], /#include "board\.h"/);
      assert.match(tpl.files['main.c'], /int main\(void\)/);
      assert.match(tpl.files['board.h'], /#ifndef BOARD_H/);
    }
  }
});

test('general-pack scaffolded templates pass CrispLLVM validateRequest with 0 errors', () => {
  for (const targetId of REQUIRED_TARGETS) {
    const meta = TEMPLATE_TARGETS[targetId];
    if (meta.pack !== 'general') continue;
    assert.ok(TARGETS[meta.compilerTarget], `expected ${meta.compilerTarget} in llvm-core TARGETS`);
    for (const category of REQUIRED_CATEGORIES) {
      const scaffold = scaffoldTemplate(`${targetId}/${category}`);
      const errs = validateRequest(scaffold.compileRequest);
      assert.deepEqual(errs, [], `${scaffold.id} compileRequest failed validateRequest: ${errs.join('; ')}`);
    }
  }
});

test('target aliases, filtering, and scaffoldTemplate overrides work cleanly', () => {
  assert.equal(resolveTemplateTarget('uno'), 'avr-uno');
  assert.equal(resolveTemplateTarget('pico'), 'rp2040-pico');
  assert.equal(resolveTemplateTarget('esp32c3'), 'esp32-c3');
  assert.equal(resolveTemplateTarget('esp32'), 'esp32-xtensa');
  assert.equal(resolveTemplateTarget('stm32f103'), 'stm32-f103');
  assert.equal(resolveTemplateTarget('6502'), 'w65c02');
  assert.equal(resolveTemplateTarget('z80-bench'), 'z80');

  assert.equal(listTemplates({ target: 'pico' }).length, 4);
  assert.equal(listTemplates({ category: 'nrf24-ping' }).length, 7);
  assert.equal(listTemplates({ target: 'uno', category: 'i2c-scan' }).length, 1);

  const s1 = scaffoldTemplate('pico/led-blink', {
    projectName: 'my-pico-blink',
    opt: '-O2',
    extraDefines: { BLINK_COUNT: '16' },
  });
  assert.equal(s1.projectName, 'my-pico-blink');
  assert.equal(s1.build.opt, '-O2');
  assert.equal(s1.compileRequest.opt, '-O2');
  assert.equal(s1.build.defines.BLINK_COUNT, '16');
  const manifest = JSON.parse(s1.files['crispllvm.json']);
  assert.equal(manifest.projectName, 'my-pico-blink');
  assert.equal(manifest.build.opt, '-O2');

  // Mutating scaffolded files does not mutate the registry template.
  s1.files['main.c'] = '/* modified */';
  const fresh = getTemplate('rp2040-pico/led-blink');
  assert.notEqual(fresh.files['main.c'], '/* modified */');
});

test('unknown targets, unknown categories, and malformed template schemas are rejected', () => {
  assert.throws(() => resolveTemplateTarget('nonexistent-mcu'), /unknown template target/);
  assert.throws(() => getTemplate('avr-uno/does-not-exist'), /unknown template/);
  assert.throws(() => getTemplate('missing-slash'), /template id must be/);
  assert.throws(() => listTemplates({ category: 'bad-cat' }), /unknown template category/);

  const bad = validateTemplate({
    id: 'bad',
    target: 'unknown',
    category: 'nope',
    title: '',
    description: '',
    files: { '../escape.c': '' },
    build: { compilerTarget: '', units: ['missing.c'], flashFormat: 'bin', loadAddress: -1 },
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length >= 6);
});

test('src/index.mjs re-exports flash format emitters alongside templates', () => {
  const tpl = getTemplate('rp2040-pico/uart-hello');
  const uf2 = emitFlashImage(tpl.build.flashFormat, Uint8Array.of(1, 2, 3, 4), {
    baseAddress: tpl.build.loadAddress,
    familyId: tpl.build.uf2FamilyId,
  });
  assert.equal(uf2.byteLength, 512);
});
