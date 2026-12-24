import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { goodMovie, square, svga } from './helpers/synthetic.js';

const program = fileURLToPath(new URL('../bin/svga-check.js', import.meta.url));
let folder;

before(() => {
  folder = mkdtempSync(join(tmpdir(), 'svga-check-'));
  mkdirSync(join(folder, 'gifts'));
  mkdirSync(join(folder, 'empty'));
  writeFileSync(join(folder, 'good.svga'), svga(goodMovie()));
  writeFileSync(join(folder, 'notes.txt'), 'not a file to check');
  writeFileSync(join(folder, 'gifts', 'uneven.SVGA'), svga(goodMovie({ fps: 24 })));
});
after(() => rmSync(folder, { recursive: true, force: true }));

function run(...args) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [program, ...args], { cwd: folder, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return { status, stdout, stderr };
}

test('a good file: exit code 0', () => {
  const { status, stdout } = run('good.svga');
  assert.equal(status, 0);
  assert.match(stdout, /good\.svga {2}ok/);
  assert.match(stdout, /1 file: 0 with errors, 0 with warnings, 1 ok/);
});

test('folders are searched, warnings only fail with --strict', () => {
  const { status, stdout } = run('.');
  assert.equal(status, 0);
  assert.match(stdout, /2 files: 0 with errors, 1 with warnings, 1 ok/);
  assert.equal(run('.', '--strict').status, 1);
});

test('budgets from the command line: exit code 1', () => {
  const { status, stdout } = run('good.svga', '--max-memory', '5kb');
  assert.equal(status, 1);
  assert.match(stdout, /9\.8 KB when decoded, the budget is 5 KB/);
});

test('--json prints one JSON document', () => {
  const { files } = JSON.parse(run('.', '--json').stdout);
  assert.deepEqual(files.map(({ verdict }) => verdict), ['warning', 'ok']);
  assert.equal(files[0].findings[0].rule, 'fps-uneven');
});

test('--quiet leaves out good files', () => {
  assert.doesNotMatch(run('.', '--quiet').stdout, /good\.svga/);
});

test('the config file in the folder is used, and checked', () => {
  const config = join(folder, 'svga-check.config.json');
  writeFileSync(config, JSON.stringify({ overrides: [{ files: 'gifts/**', rules: { 'fps-uneven': 'error' } }] }));
  assert.equal(run('gifts').status, 1);
  assert.equal(run('good.svga').status, 0);
  writeFileSync(config, '{"colour":1}');
  const { status, stderr } = run('good.svga');
  rmSync(config);
  assert.equal(status, 2);
  assert.match(stderr, /"colour" is not a setting/);
});

test('wrong usage: exit code 2 and a message without a stack trace', () => {
  for (const args of [[], ['missing.svga'], ['empty'], ['--nonsense'], ['.', '--preset', 'gfit'], ['.', '--max-memory', 'lots'], ['.', '--config', 'no.json']]) {
    const { status, stderr } = run(...args);
    assert.equal(status, 2, args.join(' '));
    assert.ok(stderr.length > 0);
    assert.doesNotMatch(stderr, /\n\s+at /);
  }
});

test('--rules, --version and --help', () => {
  assert.match(run('--rules').stdout, /memory-budget/);
  assert.match(run('--version').stdout, /^\d+\.\d+\.\d+/);
  assert.match(run('--help').stdout, /Exit code/);
});

test('a large file that is not SVGA is not a problem', () => {
  writeFileSync(join(folder, 'large.svga'), square(2000));
  assert.equal(run('large.svga').status, 1);
  rmSync(join(folder, 'large.svga'));
});
