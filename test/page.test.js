import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { inspectDetailed } from '../dist/core/inspect.js';
import { goodMovie, square, still, svga } from './helpers/synthetic.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('the page can neither send nor load anything from elsewhere', () => {
  const html = read('docs/index.html');
  const [, policy] = /Content-Security-Policy"\s+content="([^"]+)"/.exec(html);
  for (const rule of ["default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'", "connect-src 'none'", "form-action 'none'"]) {
    assert.ok(policy.includes(rule), rule);
  }
  for (const [, address] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    assert.ok(!/^https?:/.test(address) || html.includes(`<a class="source" href="${address}"`) || html.includes(`<a href="${address}"`), address);
  }
  assert.doesNotMatch(read('docs/style.css'), /@import|url\(/);
  assert.doesNotMatch(read('docs/app.js'), /XMLHttpRequest|sendBeacon|WebSocket|localStorage|\bfetch\(/);
});

test('the page has no way to save anything from a file', () => {
  assert.doesNotMatch(read('docs/app.js'), /createObjectURL|toDataURL|toBlob|convertToBlob|\.download\b/);
});

// --- drawing, on a canvas that writes down what it is told ------------------------------------------------------

class Path2D {
  constructor(d) {
    this.d = d;
  }
  roundRect(...args) {
    this.d = `rect ${args}`;
  }
  ellipse(...args) {
    this.d = `ellipse ${args.slice(0, 4)}`;
  }
}
globalThis.Path2D = Path2D;

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: ['src/web/render.ts'],
  bundle: true,
  format: 'esm',
  write: false,
});
const { cssColor, drawFrame } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

function recorder(name) {
  const log = [];
  const write = (text) => () => log.push(text);
  const context = {
    log,
    canvas: { name, width: 200, height: 200 },
    globalAlpha: 1,
    save: write('save'),
    restore: write('restore'),
    setTransform: () => {},
    clearRect: () => {},
    transform: (...values) => log.push(`transform ${values}`),
    clip: ({ d }) => log.push(`clip ${d}`),
    fill: ({ d }) => log.push(`fill ${d} ${context.fillStyle}`),
    stroke: ({ d }) => log.push(`stroke ${d} ${context.strokeStyle} ${context.lineWidth}`),
    setLineDash: (dash) => log.push(`dash ${dash}`),
    drawImage: (image, ...box) => log.push(`draw ${image.name} ${box} alpha ${context.globalAlpha} ${context.globalCompositeOperation ?? ''}`.trimEnd()),
  };
  return context;
}

function draw(movie, at = 0) {
  const { analysis } = inspectDetailed(svga(movie));
  const target = recorder('target');
  const layers = [recorder('content'), recorder('mask')];
  const bitmaps = new Map([...analysis.pictures.keys()].map((key) => [key, { name: key }]));
  drawFrame(target, { movie: analysis.movie, bitmaps, layers }, at, 2);
  const important = ({ log }) => log.filter((line) => line !== 'save' && line !== 'restore');
  return { target: important(target), content: important(layers[0]), mask: important(layers[1]) };
}

test('a picture fills its layout box, with transform, clip path and alpha', () => {
  const frames = still(4, { size: 30, alpha: 0.5, clipPath: 'M0 0 L9 9 Z' });
  assert.deepEqual(draw(goodMovie({ sprites: [{ imageKey: 'red', frames }] })).target, [
    'transform 1,0,0,1,10,10',
    'clip M0 0 L9 9 Z',
    'draw red 0,0,30,30 alpha 0.5',
  ]);
});

test('hidden sprites and frames past the end draw nothing', () => {
  const sprites = [{ imageKey: 'red', frames: still(4, { alpha: 0 }) }, { imageKey: 'red', frames: still(1) }];
  assert.deepEqual(draw(goodMovie({ sprites }), 2).target, []);
});

test('shapes with fill, line and dash', () => {
  const style = { fill: [1, 0, 0, 0.5], stroke: [0, 0, 255, 1], strokeWidth: 3, dash: [4, 0, 1] };
  const shapes = [{ rect: [1, 2, 30, 40, 5], style }, { ellipse: [9, 9, 4, 3], style: { fill: [1, 1, 1, 1] } }, { path: 'M0 0' }];
  assert.deepEqual(draw(goodMovie({ sprites: [{ imageKey: 'x', frames: still(4, { shapes }) }] })).target, [
    'transform 1,0,0,1,10,10',
    'fill rect 1,2,30,40,5 rgba(255, 0, 0, 0.5)',
    'dash 4,0.1',
    'stroke rect 1,2,30,40,5 rgba(0, 0, 255, 1) 3',
    'fill ellipse 9,9,4,3 rgba(255, 255, 255, 1)',
  ]);
});

test('a matte cuts its own sprites and nothing else', () => {
  const images = { red: square(50), blue: square(50, 50, [0, 0, 255]) };
  const frames = still(4, { transform: undefined });
  const cut = { imageKey: 'red', matteKey: 'blue.matte', frames };
  const { target, content, mask } = draw(goodMovie({ images, sprites: [{ imageKey: 'blue.matte', frames }, { imageKey: 'blue', frames }, cut, cut] }));
  assert.deepEqual(content, ['draw red 0,0,50,50 alpha 1', 'draw red 0,0,50,50 alpha 1', 'draw mask 0,0 alpha 1 destination-in']);
  assert.deepEqual(mask, ['draw blue 0,0,50,50 alpha 1']);
  assert.deepEqual(target, ['draw blue 0,0,50,50 alpha 1', 'draw content 0,0 alpha 1 source-over']);
});

test('colours from 0 to 1 and from 0 to 255', () => {
  assert.equal(cssColor([1, 0.5, 0, 1]), 'rgba(255, 128, 0, 1)');
  assert.equal(cssColor([200, 100, 0, 255]), 'rgba(200, 100, 0, 1)');
});
