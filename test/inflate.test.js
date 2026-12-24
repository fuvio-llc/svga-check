import assert from 'node:assert/strict';
import { test } from 'node:test';
import { constants, deflateRawSync, deflateSync, inflateSync } from 'node:zlib';
import { inflateRaw, inflateZlib, looksLikeZlib } from '../dist/core/inflate.js';
import { createRandom } from './helpers/random.js';

const PLENTY = 1 << 26;
const random = createRandom(1);

function samples() {
  const noise = Buffer.from(Array.from({ length: 70_000 }, () => random.below(256)));
  const text = Buffer.from('the quick brown fox jumps over the lazy dog. '.repeat(3000));
  const skewed = Buffer.from(Array.from({ length: 50_000 }, () => Math.floor(random.next() ** 6 * 256)));
  return { empty: Buffer.alloc(0), one: Buffer.from([7]), zeros: Buffer.alloc(300_000), noise, text, skewed };
}

test('unpacks what zlib packed, for every level and strategy', () => {
  const { Z_DEFAULT_STRATEGY, Z_FILTERED, Z_HUFFMAN_ONLY, Z_RLE, Z_FIXED } = constants;
  for (const [name, data] of Object.entries(samples())) {
    for (const level of [0, 1, 6, 9]) {
      for (const strategy of [Z_DEFAULT_STRATEGY, Z_FILTERED, Z_HUFFMAN_ONLY, Z_RLE, Z_FIXED]) {
        const packed = deflateSync(data, { level, strategy });
        const { bytes, status, consumed } = inflateZlib(packed, PLENTY);
        assert.equal(status, 'ok', `${name}, level ${level}, strategy ${strategy}`);
        assert.equal(consumed, packed.length);
        assert.ok(data.equals(bytes));
      }
    }
  }
});

test('keeps what came before a cut, and calls it truncated', () => {
  const data = samples().text;
  const packed = deflateSync(data);
  for (const length of [3, 20, packed.length >> 1, packed.length - 5, packed.length - 1]) {
    const { bytes, status } = inflateZlib(packed.subarray(0, length), PLENTY);
    assert.equal(status, 'truncated', `cut at ${length}`);
    assert.ok(data.subarray(0, bytes.length).equals(bytes));
  }
});

test('notices a wrong checksum', () => {
  const packed = Buffer.from(deflateSync(samples().text));
  packed[packed.length - 1] ^= 1;
  assert.equal(inflateZlib(packed, PLENTY).status, 'corrupt');
});

test('stops at the limit and never gives more', () => {
  const packed = deflateRawSync(Buffer.alloc(50_000_000));
  const { bytes, status } = inflateRaw(packed, 100_000);
  assert.equal(status, 'too-large');
  assert.ok(bytes.length <= 100_000);
  assert.equal(inflateRaw(deflateRawSync(Buffer.alloc(100_000)), 100_000).status, 'ok');
});

test('agrees with zlib on damaged data', () => {
  const packed = deflateSync(samples().skewed);
  for (let i = 0; i < 1500; i++) {
    const damaged = Buffer.from(packed);
    damaged[2 + random.below(packed.length - 2)] = random.below(256);
    let expected = null;
    try {
      expected = inflateSync(damaged);
    } catch {
      // zlib rejects it as well
    }
    const { bytes, status } = inflateZlib(damaged, PLENTY);
    assert.equal(status === 'ok', expected !== null);
    if (expected) assert.ok(expected.equals(bytes));
  }
});

test('knows a zlib header', () => {
  assert.ok(looksLikeZlib(deflateSync('x')));
  assert.ok(!looksLikeZlib(Buffer.from('PK')));
  assert.ok(!looksLikeZlib(Buffer.from([0x78])));
});
