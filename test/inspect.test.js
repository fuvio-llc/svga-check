import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from '../dist/core/index.js';
import { inspectDetailed } from '../dist/core/inspect.js';
import { encodeMovie, goodMovie, SOUND, square, still, svga, zip } from './helpers/synthetic.js';

test('facts of a 2.x file', () => {
  const shape = { imageKey: 'line.vector', frames: still(60, { shapes: [{ path: 'M0 0L9 9' }], clipPath: 'M0 0L9 0L9 9Z' }) };
  const { facts } = inspect(
    svga({
      version: '2.0.0',
      width: 200,
      height: 120,
      fps: 20,
      frames: 60,
      images: { red: square(50), blue: square(30, 20, [0, 0, 255]), audio_0: SOUND },
      sprites: [
        { imageKey: 'red', frames: still(60) },
        { imageKey: 'red', frames: [...still(30, { alpha: 0 }), ...still(30, { transform: [2, 0, 0, 1, 0, 0] })] },
        { imageKey: 'blue', frames: still(60, { layout: [0, 0, 30, 20] }) },
        shape,
      ],
      audios: [{ key: 'audio_0', startFrame: 3, endFrame: 60, startTime: 0, totalTime: 2850 }],
    }),
  );
  assert.equal(facts.container, '2.x');
  assert.equal(facts.version, '2.0.0');
  assert.deepEqual([facts.width, facts.height, facts.fps, facts.frames, facts.seconds], [200, 120, 20, 60, 3]);
  assert.deepEqual([facts.sprites, facts.assets, facts.pictures.length], [4, 3, 2]);
  assert.equal(facts.decodedBytes, 50 * 50 * 4 + 30 * 20 * 4);
  assert.deepEqual(facts.busiestFrame, { frame: 30, sprites: 4 });
  assert.deepEqual([facts.spritesWithShapes, facts.spritesWithClipPath], [1, 1]);
  const [red] = facts.pictures;
  assert.deepEqual([red.key, red.width, red.height, red.usedBy, red.drawnWidth, red.drawnHeight], ['red', 50, 50, 2, 100, 50]);
  assert.deepEqual(facts.audio, [{ key: 'audio_0', startFrame: 3, endFrame: 60, startTime: 0, totalTime: 2850, bytes: SOUND.length }]);
});

test('1.x with movie.spec', () => {
  const frame = { alpha: 1, layout: { x: 0, y: 0, width: 50, height: 50 }, transform: { a: 1, b: 0, c: 0, d: 1, tx: 5, ty: 5 } };
  const spec = {
    ver: '1.1.0',
    movie: { viewBox: { width: 100, height: 80 }, fps: 20, frames: 2 },
    images: { red: 'red_file' },
    sprites: [
      { imageKey: 'red', frames: [frame, frame] },
      { imageKey: 'dot', frames: [{ ...frame, shapes: [{ type: 'ellipse', args: { x: 5, y: 5, radiusX: 5, radiusY: 5 } }] }, { ...frame, shapes: [{ type: 'keep' }] }] },
    ],
  };
  for (const stored of [true, false]) {
    const { report, analysis } = inspectDetailed(zip({ 'movie.spec': JSON.stringify(spec), 'red_file.png': square(50) }, { stored }));
    assert.deepEqual([report.facts.container, report.facts.width, report.facts.height, report.facts.frames], ['1.x', 100, 80, 2]);
    assert.equal(report.facts.decodedBytes, 10_000);
    assert.equal(report.verdict, 'warning');
    assert.equal(analysis.movie.sprites[1].frames[1].shapes[0].geometry.type, 'ellipse');
  }
});

test('1.x with movie.binary', () => {
  const movie = goodMovie({ images: { red: Buffer.from('red') } });
  const { facts, verdict } = inspect(zip({ 'movie.binary': encodeMovie(movie), 'red.png': square(50) }));
  assert.equal(facts.pictures[0].width, 50);
  assert.equal(verdict, 'warning');
});

test('KEEP repeats the shapes of the frame before', () => {
  const rect = { rect: [1, 2, 3, 4, 5], style: { fill: [1, 0, 0, 1], dash: [3, 2, 1] } };
  const [first, ...others] = still(4, { shapes: [{ keep: true }] });
  const { analysis } = inspectDetailed(svga(goodMovie({ sprites: [{ imageKey: 'a', frames: [{ ...first, shapes: [rect] }, ...others] }] })));
  const shapes = analysis.movie.sprites[0].frames.map((frame) => frame.shapes[0]);
  assert.ok(shapes.every((shape) => shape === shapes[0]));
  assert.deepEqual(shapes[0].geometry, { type: 'rect', x: 1, y: 2, width: 3, height: 4, cornerRadius: 5 });
  assert.deepEqual(shapes[0].style.dash, [3, 2, 1]);
});

test('a cut file still shows what could be read', () => {
  const noise = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7919) % 251));
  const file = svga(goodMovie({ images: { red: square(50), noise } }));
  const { facts, findings } = inspect(file.subarray(0, file.length >> 1));
  assert.equal(facts.width, 100);
  assert.equal(findings[0].rule, 'file-damaged');
});

test('wrong files are named', () => {
  const message = (text) => inspect(Buffer.from(text)).findings[0].message;
  assert.match(message(''), /empty/);
  assert.match(message('<svg xmlns="">'), /SVG drawing/);
  assert.match(message('\n<html>'), /web page/);
  assert.match(message('{"error":1}'), /JSON/);
  assert.match(inspect(zip({ 'a.txt': 'a' })).findings[0].message, /without movie/);
});

test('the report is plain data', () => {
  const report = inspect(svga(goodMovie({ fps: 24 })));
  assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
});
