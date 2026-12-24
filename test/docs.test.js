import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PRESETS } from '../dist/core/budgets.js';
import { formatBytes } from '../dist/core/format.js';
import { rules } from '../dist/core/index.js';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

test('the README lists every rule and every preset as they are', () => {
  const listed = [...readme.matchAll(/^\| `([a-z0-9-]+)` \| (error|warning|info) \| (.+?) \|/gm)].map(([, id, level, title]) => ({ id, level, title }));
  assert.deepEqual(listed, rules.map(({ id, level, title }) => ({ id, level, title })));
  for (const [name, { maxMemory, maxFileSize, maxDrawnSprites }] of Object.entries(PRESETS)) {
    assert.ok(readme.includes(`| \`${name}\` | ${formatBytes(maxMemory)} | ${formatBytes(maxFileSize)} | ${maxDrawnSprites} |`), name);
  }
});

test('no animation file is in the repository', () => {
  const files = execFileSync('git', ['ls-files'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.doesNotMatch(files, /\.svga$/im);
});
