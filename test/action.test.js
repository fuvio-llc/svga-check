import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { goodMovie, still, svga } from './helpers/synthetic.js';

const program = fileURLToPath(new URL('../action/index.js', import.meta.url));
const changedFiles = [
  { filename: 'gifts/new.svga', status: 'added' },
  { filename: 'gifts/old.svga', status: 'removed' },
  { filename: 'readme.md', status: 'modified' },
];
let folder;
let server;
let requests;

before(async () => {
  folder = mkdtempSync(join(tmpdir(), 'svga-check-action-'));
  mkdirSync(join(folder, 'gifts'));
  writeFileSync(join(folder, 'gifts', 'new.svga'), svga(goodMovie({ sprites: [{ imageKey: '|<img>|\n::error::', frames: still(4) }] })));
  writeFileSync(join(folder, 'unchanged.svga'), svga(goodMovie()));
  writeFileSync(join(folder, 'pull.json'), JSON.stringify({ pull_request: { number: 7 } }));
  writeFileSync(join(folder, 'push.json'), '{}');
  server = createServer((request, response) => {
    requests.push({ url: request.url, authorization: request.headers.authorization });
    response.end(JSON.stringify(changedFiles));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});
after(() => {
  server.close();
  rmSync(folder, { recursive: true, force: true });
});

async function run(event, inputs = {}) {
  requests = [];
  const [summary, output] = ['summary.md', 'output.txt'].map((name) => join(folder, name));
  writeFileSync(summary, '');
  writeFileSync(output, '');
  const env = {
    ...process.env,
    GITHUB_WORKSPACE: folder,
    GITHUB_EVENT_PATH: join(folder, event),
    GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
    GITHUB_REPOSITORY: 'someone/something',
    GITHUB_STEP_SUMMARY: summary,
    GITHUB_OUTPUT: output,
    INPUT_TOKEN: 'secret',
    ...Object.fromEntries(Object.entries(inputs).map(([name, value]) => [`INPUT_${name.toUpperCase()}`, value])),
  };
  const child = spawn(process.execPath, [program], { env });
  let log = '';
  child.stdout.on('data', (data) => (log += data));
  child.stderr.on('data', (data) => (log += data));
  const status = await new Promise((resolve) => child.on('close', resolve));
  return { status, log, summary: readFileSync(summary, 'utf8'), output: readFileSync(output, 'utf8') };
}

test('a pull request: only the changed files, summary, notes and a failed job', async () => {
  const { status, log, summary, output } = await run('pull.json');
  assert.equal(status, 1);
  assert.deepEqual(requests, [{ url: '/repos/someone/something/pulls/7/files?per_page=100&page=1', authorization: 'Bearer secret' }]);
  assert.match(output, /files=1\nerrors=1\nwarnings=0/);
  assert.match(summary, /gifts\/new\.svga/);
  assert.doesNotMatch(summary, /unchanged|<img>/);
  assert.match(log, /::error file=gifts\/new\.svga,title=A sprite uses a picture/);
  assert.equal(log.split('\n').filter((line) => line.startsWith('::')).length, 2);
});

test('a push: every file', async () => {
  const { status, output } = await run('push.json', { files: '*.svga', strict: 'true' });
  assert.equal(requests.length, 0);
  assert.match(output, /files=2/);
  assert.equal(status, 1);
  assert.equal((await run('push.json', { files: 'un*' })).status, 0);
});

test('wrong settings fail the job with a message', async () => {
  const { status, log } = await run('push.json', { preset: 'gfit' });
  assert.equal(status, 1);
  assert.match(log, /::error title=svga-check::"gfit" is not a preset/);
});

test('without a checkout the message says what is missing', async () => {
  const file = join(folder, 'gifts', 'new.svga');
  const content = readFileSync(file);
  rmSync(file);
  const { status, log } = await run('pull.json');
  writeFileSync(file, content);
  assert.equal(status, 1);
  assert.match(log, /Does the job run actions\/checkout first/);
});
