import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect, rules } from '../dist/core/index.js';
import { goodMovie, SOUND, square, still, svga, zip } from './helpers/synthetic.js';

const check = (movie, options) => inspect(svga(movie), options);
const find = (report, id) => report.findings.find(({ rule }) => rule === id);
const red = square(50);
const sprite = (changes = {}) => ({ imageKey: 'red', frames: still(4), ...changes });
const track = (changes = {}) => ({ key: 'audio_0', startFrame: 0, endFrame: 4, startTime: 0, totalTime: 130, ...changes });
const withSound = (audio, data = SOUND) => goodMovie({ images: { red, audio_0: data }, audios: [audio] });
const withShape = (shape) =>
  goodMovie({ sprites: [sprite(), { imageKey: 'shape.vector', frames: still(4, { shapes: [shape] }) }] });
const mask = { imageKey: 'red.matte', frames: still(4) };

/** One file per rule that breaks it, with the level it should get. */
const BROKEN = {
  'not-svga': [Buffer.from('<!DOCTYPE html><title>404</title>'), 'error'],
  'file-damaged': [svga(goodMovie()).subarray(0, -20), 'error'],
  'canvas-empty': [goodMovie({ width: 0 }), 'error'],
  'nothing-to-play': [goodMovie({ sprites: [] }), 'error'],
  'fps-missing': [goodMovie({ fps: 0 }), 'error'],
  'fps-range': [goodMovie({ fps: 5 }), 'warning'],
  'fps-uneven': [goodMovie({ fps: 24 }), 'warning'],
  'sprite-frames-short': [goodMovie({ sprites: [sprite(), sprite({ frames: still(3) })] }), 'error'],
  'sprite-frames-long': [goodMovie({ sprites: [sprite({ frames: still(5) })] }), 'info'],
  'first-frame-empty': [goodMovie({ sprites: [sprite({ frames: [...still(1, { alpha: 0 }), ...still(3)] })] }), 'info'],
  'last-frame-empty': [goodMovie({ sprites: [sprite({ frames: [...still(3), ...still(1, { alpha: 0 })] })] }), 'info'],
  'sprite-never-visible': [goodMovie({ sprites: [sprite(), sprite({ frames: still(4, { x: 500 }) })] }), 'info'],
  'file-size-budget': [goodMovie(), 'warning', { budgets: { maxFileSize: 100 } }],
  'drawn-sprites-budget': [goodMovie({ sprites: [sprite(), sprite(), sprite()] }), 'warning', { budgets: { maxDrawnSprites: 2 } }],
  'missing-picture': [goodMovie({ sprites: [sprite(), sprite({ imageKey: 'gone' })] }), 'error'],
  'picture-unreadable': [goodMovie({ images: { red: red.subarray(0, -30) } }), 'error'],
  'memory-budget': [goodMovie(), 'error', { budgets: { maxMemory: 9999 } }],
  'picture-oversized': [goodMovie({ images: { red: square(400) } }), 'warning'],
  'picture-duplicated': [goodMovie({ images: { red, copy: red }, sprites: [sprite(), sprite({ imageKey: 'copy' })] }), 'info'],
  'picture-unused': [goodMovie({ images: { red, other: square(300, 300, [0, 0, 255]) } }), 'warning'],
  'picture-side': [goodMovie({ images: { red, long: square(2049, 1) } }), 'warning'],
  'picture-format': [goodMovie({ images: { red: Buffer.from('GIF89a\u0032\0\u0032\0\0\0\0;', 'latin1') } }), 'warning'],
  'picture-key-dot': [goodMovie({ images: { 'red.1': red }, sprites: [sprite({ imageKey: 'red.1' })] }), 'error'],
  'audio-missing': [goodMovie({ audios: [track()] }), 'error'],
  'audio-length-zero': [withSound(track({ totalTime: 0 })), 'error'],
  'audio-range': [withSound(track({ startFrame: 4, endFrame: 9 })), 'warning'],
  'audio-format': [withSound(track(), Buffer.from([0xff, 0xf3, 0x40, 0, 0, 0])), 'warning'],
  'audio-unused': [goodMovie({ images: { red, audio_0: SOUND } }), 'warning'],
  'audio-web-lite': [withSound(track()), 'info'],
  'matte-missing': [goodMovie({ sprites: [sprite({ matteKey: 'gone.matte' })] }), 'error'],
  'matte-order': [goodMovie({ sprites: [sprite(), mask, sprite({ matteKey: 'red.matte' })] }), 'warning'],
  'matte-support': [goodMovie({ sprites: [mask, sprite({ matteKey: 'red.matte' })] }), 'warning'],
  'path-syntax': [withShape({ path: 'M0 0 A5 5 0 0 1 10 10 Z', style: { fill: [1, 0, 0, 1] } }), 'warning'],
  'layout-offset': [goodMovie({ sprites: [sprite({ frames: still(4, { layout: [9, 0, 50, 50] }) })] }), 'warning'],
  'picture-ratio': [goodMovie({ sprites: [sprite({ frames: still(4, { layout: [0, 0, 50, 30] }) })] }), 'warning'],
  'picture-scaled': [goodMovie({ sprites: [sprite({ frames: still(4, { size: 80 }) })] }), 'info'],
  'zero-scale': [goodMovie({ sprites: [sprite({ frames: still(4, { transform: [0, 1, -1, 0, 60, 10] }) })] }), 'warning'],
  'sprite-key-empty': [goodMovie({ sprites: [sprite(), { frames: still(4, { shapes: [{ rect: [0, 0, 9, 9] }] }) }] }), 'warning'],
};

test('a good file has nothing to report', () => {
  const report = check(goodMovie());
  assert.deepEqual(report.findings, []);
  assert.equal(report.verdict, 'ok');
});

for (const [id, [input, level, options]] of Object.entries(BROKEN)) {
  test(`rule ${id}`, () => {
    const report = inspect(Buffer.isBuffer(input) ? input : svga(input), options);
    const finding = find(report, id);
    assert.ok(finding, `not reported; found: ${report.findings.map(({ rule }) => rule).join(', ')}`);
    assert.equal(finding.level, level);
    assert.ok(finding.message && finding.why && finding.ask);
  });
}

test('rule format-1x', () => {
  const spec = { ver: '1.1.0', movie: { viewBox: { width: 9, height: 9 }, fps: 20, frames: 1 }, images: {}, sprites: [] };
  assert.equal(find(inspect(zip({ 'movie.spec': JSON.stringify(spec) })), 'format-1x')?.level, 'warning');
});

test('rule file-too-large', () => {
  const report = inspect(svga(goodMovie()), { limits: { maxInflatedBytes: 100 } });
  assert.equal(find(report, 'file-too-large')?.level, 'error');
});

test('every rule has a test, unique texts and, for a player, a source', () => {
  const tested = new Set([...Object.keys(BROKEN), 'format-1x', 'file-too-large']);
  assert.deepEqual(rules.map(({ id }) => id).filter((id) => !tested.has(id)), []);
  assert.equal(new Set(rules.map(({ id }) => id)).size, rules.length);
  for (const { id, players, sources } of rules) if (players) assert.ok(sources?.length, `${id} names players without a source`);
});

test('an empty first frame is a warning for something that repeats', () => {
  const movie = goodMovie({ sprites: [sprite({ frames: [...still(1, { alpha: 0 }), ...still(3)] })] });
  assert.equal(find(check(movie, { preset: 'avatar-frame' }), 'first-frame-empty')?.level, 'warning');
});

test('a vector layer and a hidden layer need no picture', () => {
  const shape = { imageKey: 'nothing', frames: still(4, { shapes: [{ rect: [0, 0, 9, 9], style: { fill: [1, 1, 1, 1] } }] }) };
  const hidden = sprite({ imageKey: 'gone', frames: still(4, { alpha: 0 }) });
  assert.equal(find(check(goodMovie({ sprites: [sprite(), shape, hidden] })), 'missing-picture'), undefined);
});

test('a path of plain commands is fine, capital H and repeated points are not', () => {
  const clip = (clipPath) => find(check(goodMovie({ sprites: [sprite({ frames: still(4, { clipPath }) })] })), 'path-syntax');
  assert.equal(clip('M0,0 L10,0 C1 2 3 4 5 6 q1 2 3 4 h5 v-1e-5 Z'), undefined);
  assert.match(clip('M0 0 H5 Z')?.items[0], /commands H/);
  assert.match(clip('M0 0 L1 2 3 4 Z')?.items[0], /several points/);
});

test('settings change the level of a rule or turn it off', () => {
  const movie = goodMovie({ fps: 24 });
  assert.equal(check(movie, { rules: { 'fps-uneven': 'off' } }).verdict, 'ok');
  assert.equal(check(movie, { rules: { 'fps-uneven': 'error' } }).verdict, 'error');
});

test('errors come first', () => {
  const report = check(goodMovie({ fps: 24, sprites: [sprite({ frames: still(5) }), sprite({ imageKey: 'gone' })] }));
  assert.deepEqual([...new Set(report.findings.map(({ level }) => level))], ['error', 'warning', 'info']);
});

test('names from the file cannot write control characters', () => {
  const report = check(goodMovie({ sprites: [sprite(), sprite({ imageKey: '\u001b[2Jgone\u202e' })] }));
  assert.equal(find(report, 'missing-picture')?.items[0], '"?[2Jgone?"');
});
