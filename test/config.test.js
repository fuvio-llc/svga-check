import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PRESETS } from '../dist/core/budgets.js';
import { matchesGlob, parseConfig, settingsFor } from '../dist/core/config.js';
import { formatBytes, parseBytes } from '../dist/core/format.js';
import { rules } from '../dist/core/index.js';

test('reads settings and applies overrides in order', () => {
  const config = parseConfig(
    JSON.stringify({
      preset: 'gift',
      budgets: { maxMemory: '50mb' },
      rules: { 'fps-uneven': 'off' },
      overrides: [
        { files: 'frames/**', preset: 'avatar-frame', budgets: { maxMemory: '6mb', maxOversize: 1.5 } },
        { files: ['frames/vip/*.svga'], budgets: { maxMemory: 1000 }, rules: { 'zero-scale': 'info' } },
      ],
    }),
  );
  assert.deepEqual(settingsFor(config, 'gifts/a.svga'), { preset: 'gift', budgets: { maxMemory: 50 * 2 ** 20 }, rules: { 'fps-uneven': 'off' } });
  assert.deepEqual(settingsFor(config, 'frames/vip/a.svga'), {
    preset: 'avatar-frame',
    budgets: { maxMemory: 1000, maxOversize: 1.5 },
    rules: { 'fps-uneven': 'off', 'zero-scale': 'info' },
  });
  assert.equal(settingsFor(config, 'frames/a.svga', { preset: 'bubble' }).preset, 'bubble');
});

test('typing errors are refused, with the place', () => {
  const refuses = (config, message) => assert.throws(() => parseConfig(typeof config === 'string' ? config : JSON.stringify(config)), message);
  refuses('{', /not valid JSON/);
  refuses([], /must be an object/);
  refuses({ presets: 'gift' }, /"presets" is not a setting/);
  refuses({ preset: 'gifts' }, /"gifts" is not a preset/);
  refuses({ preset: 'toString' }, /is not a preset/);
  refuses({ budgets: { maxMem: 1 } }, /"budgets.maxMem" is not a budget/);
  refuses({ budgets: { maxMemory: 'much' } }, /must be a size/);
  refuses({ budgets: { maxDrawnSprites: '5' } }, /must be a number/);
  refuses({ rules: { 'fps-odd': 'off' } }, /"fps-odd" is not a rule/);
  refuses({ rules: { 'fps-uneven': 'never' } }, /must be "error"/);
  refuses({ overrides: [{ preset: 'gift' }] }, /overrides\[0\]\.files/);
  refuses({ overrides: [{ files: 'a', budgets: { x: 1 } }] }, /overrides\[0\]\.budgets\.x/);
});

test('file patterns', () => {
  const yes = [['a/b/c.svga', 'a/**'], ['c.svga', '**/*.svga'], ['a/b/c.svga', '**/*.svga'], ['a/b/c.svga', '*.svga'], ['a/c.svga', './a/?.svga']];
  const no = [['a/b/c.svga', 'a/*'], ['b/c.svga', 'a/**'], ['aXsvga', 'a.svga'], ['c.svga.txt', '*.svga']];
  for (const [path, glob] of yes) assert.ok(matchesGlob(path, glob), `${glob} matches ${path}`);
  for (const [path, glob] of no) assert.ok(!matchesGlob(path, glob), `${glob} does not match ${path}`);
});

test('sizes', () => {
  assert.equal(parseBytes('60mb'), 60 * 2 ** 20);
  assert.equal(parseBytes(' 1.5 KB '), 1536);
  assert.equal(parseBytes('2048'), 2048);
  for (const wrong of ['', '-1mb', '0', 'mb', '5 parsecs', '1e3', Number.NaN, 0]) assert.equal(parseBytes(wrong), undefined);
  assert.deepEqual([0, 1023, 1536, 20480, 3.25 * 2 ** 20].map(formatBytes), ['0 B', '1023 B', '1.5 KB', '20 KB', '3.3 MB']);
});

test('the schema file knows the same names as the code', () => {
  const schema = JSON.parse(readFileSync(new URL('../svga-check.schema.json', import.meta.url), 'utf8'));
  const { preset, budgets, rules: ruleList } = schema.$defs.settings.properties;
  assert.deepEqual(preset.enum, Object.keys(PRESETS));
  assert.deepEqual(Object.keys(budgets.properties).sort(), Object.keys(PRESETS.default).sort());
  assert.deepEqual(ruleList.propertyNames.enum, rules.map(({ id }) => id));
});
