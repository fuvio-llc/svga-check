// Whatever the bytes are: a report comes back, no exception, no endless loop, no flood of memory.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { inspect } from '../dist/core/index.js';
import { createRandom } from './helpers/random.js';
import { encodeMovie, goodMovie, SOUND, square, still, svga, zip } from './helpers/synthetic.js';

const ROUNDS = Number(process.env.FUZZ_ROUNDS ?? 4000);
const random = createRandom(Number(process.env.FUZZ_SEED ?? 20));

const rich = goodMovie({
  images: { red: square(50), audio_0: SOUND },
  sprites: [
    { imageKey: 'red.matte', frames: still(4) },
    { imageKey: 'red', matteKey: 'red.matte', frames: still(4, { clipPath: 'M0 0 L5 5 Z' }) },
    { imageKey: 'v.vector', frames: still(4, { shapes: [{ path: 'M0 0', style: { stroke: [1, 1, 1, 1], strokeWidth: 2 }, transform: [1, 0, 0, 1] }] }) },
  ],
  audios: [{ key: 'audio_0', startFrame: 0, endFrame: 4, totalTime: 100 }],
});
const spec = {
  movie: { viewBox: { width: 9, height: 9 }, fps: 20, frames: 1 },
  images: { red: 'red' },
  sprites: [{ imageKey: 'red', frames: [{ alpha: 1, layout: { x: 0 }, shapes: [{ type: 'rect', args: { x: 1 }, styles: { fill: [1, 1, 1, 1] } }] }] }],
};

function damage(original) {
  const bytes = Buffer.from(original);
  for (let i = 0, count = 1 + random.below(8); i < count; i++) bytes[random.below(bytes.length)] = random.below(256);
  return random.below(4) === 0 ? bytes.subarray(0, random.below(bytes.length)) : bytes;
}

function checkMany(name, make) {
  test(`${name}, ${ROUNDS} rounds`, () => {
    for (let round = 0; round < ROUNDS; round++) {
      const bytes = make();
      try {
        const report = inspect(bytes);
        assert.ok(['ok', 'warning', 'error'].includes(report.verdict));
        JSON.stringify(report);
      } catch (error) {
        throw new Error(`round ${round}: ${bytes.toString('base64').slice(0, 4000)}`, { cause: error });
      }
    }
  });
}

const plain = encodeMovie(rich);
const packed = svga(rich);
const archive = zip({ 'movie.spec': JSON.stringify(spec), 'red.png': square(9) }, { stored: true });
const binaryArchive = zip({ 'movie.binary': plain, 'red.png': square(9) });

checkMany('random bytes', () => Buffer.from(Array.from({ length: random.below(300) }, () => random.below(256))));
checkMany('random bytes behind a zlib header', () => deflateSync(Buffer.from(Array.from({ length: random.below(300) }, () => random.below(256)))));
checkMany('damaged compressed data', () => damage(packed));
checkMany('damaged content', () => deflateSync(damage(plain), { level: 1 }));
checkMany('damaged 1.x archive', () => damage(archive));
checkMany('damaged 1.x archive with movie.binary', () => damage(binaryArchive));

test('a compression bomb is stopped', () => {
  const report = inspect(deflateSync(Buffer.alloc(300 * 1024 * 1024)));
  assert.equal(report.findings[0].rule, 'file-too-large');
});

test('millions of empty frames are stopped', () => {
  const frames = Buffer.alloc(8_000_000);
  for (let i = 0; i < frames.length; i += 2) frames[i] = 0x12; // field 2, length 0: an empty frame
  const size = Buffer.from([0x22, 0x80, 0xa4, 0xe8, 0x03]); // field 4, length 8,000,000
  assert.equal(inspect(deflateSync(Buffer.concat([size, frames]))).findings[0].rule, 'file-too-large');
});

test('absurd numbers do not reserve memory', () => {
  const huge = 2 ** 31 - 1;
  const report = inspect(svga(goodMovie({ frames: huge, fps: huge, width: 1e38, height: 1e38 })));
  assert.equal(report.facts.frames, huge);
  assert.equal(inspect(svga(goodMovie({ frames: -5, fps: -5, width: -1 }))).verdict, 'error');
  assert.equal(inspect(svga(goodMovie({ width: Number.NaN }))).verdict, 'error');
});

test('names such as __proto__ are only names', () => {
  const report = inspect(svga(goodMovie({ images: Object.fromEntries([['__proto__', square(50)]]), sprites: [{ imageKey: '__proto__', frames: still(4) }] })));
  assert.equal(report.verdict, 'ok');
  assert.equal({}.width, undefined);
});
