// Test files, made in memory: plain coloured squares and a sound that is only a header. For the tests only.
import { crc32 as zlibCrc32, deflateRawSync, deflateSync } from 'node:zlib';

// --- protobuf ---------------------------------------------------------------------------------------------------

function varint(value) {
  const bytes = [];
  let rest = BigInt.asUintN(64, BigInt(value));
  do {
    const low = Number(rest & 0x7fn);
    rest >>= 7n;
    bytes.push(rest > 0n ? low | 0x80 : low);
  } while (rest > 0n);
  return Buffer.from(bytes);
}

const field = {
  int: (number, value) => (value === undefined || value === 0 ? Buffer.alloc(0) : Buffer.concat([varint(number * 8), varint(value)])),
  /** Zero is left out, as proto3 writers do. */
  float(number, value) {
    if (value === undefined || value === 0) return Buffer.alloc(0);
    const data = Buffer.alloc(4);
    data.writeFloatLE(value);
    return Buffer.concat([varint(number * 8 + 5), data]);
  },
  bytes(number, value) {
    if (value === undefined) return Buffer.alloc(0);
    const data = Buffer.from(value);
    return Buffer.concat([varint(number * 8 + 2), varint(data.length), data]);
  },
};

const floats = (values) => Buffer.concat(values.map((value, i) => field.float(i + 1, value)));

function encodeStyle({ fill, stroke, strokeWidth, lineCap, lineJoin, miterLimit, dash = [] }) {
  return Buffer.concat([
    field.bytes(1, fill && floats(fill)),
    field.bytes(2, stroke && floats(stroke)),
    field.float(3, strokeWidth),
    field.int(4, lineCap),
    field.int(5, lineJoin),
    field.float(6, miterLimit),
    ...dash.map((value, i) => field.float(7 + i, value)),
  ]);
}

function encodeShape({ path, rect, ellipse, keep, style, transform }) {
  return Buffer.concat([
    field.int(1, keep ? 3 : ellipse ? 2 : rect ? 1 : 0),
    field.bytes(2, path === undefined ? undefined : field.bytes(1, path)),
    field.bytes(3, rect && floats(rect)),
    field.bytes(4, ellipse && floats(ellipse)),
    field.bytes(10, style && encodeStyle(style)),
    field.bytes(11, transform && floats(transform)),
  ]);
}

function encodeFrame({ alpha = 1, layout, transform, clipPath, shapes = [] }) {
  return Buffer.concat([
    field.float(1, alpha),
    field.bytes(2, layout && floats(layout)),
    field.bytes(3, transform && floats(transform)),
    field.bytes(4, clipPath),
    ...shapes.map((shape) => field.bytes(5, encodeShape(shape))),
  ]);
}

function encodeSprite({ imageKey, matteKey, frames }) {
  return Buffer.concat([field.bytes(1, imageKey), ...frames.map((frame) => field.bytes(2, encodeFrame(frame))), field.bytes(3, matteKey)]);
}

function encodeAudio({ key, startFrame, endFrame, startTime, totalTime }) {
  return Buffer.concat([
    field.bytes(1, key),
    field.int(2, startFrame),
    field.int(3, endFrame),
    field.int(4, startTime),
    field.int(5, totalTime),
  ]);
}

export function encodeMovie({ version = '2.0', width = 100, height = 100, fps = 30, frames = 4, images = {}, sprites = [], audios = [] }) {
  return Buffer.concat([
    field.bytes(1, version),
    field.bytes(2, Buffer.concat([field.float(1, width), field.float(2, height), field.int(3, fps), field.int(4, frames)])),
    ...Object.entries(images).map(([key, data]) => field.bytes(3, Buffer.concat([field.bytes(1, key), field.bytes(2, data)]))),
    ...sprites.map((sprite) => field.bytes(4, encodeSprite(sprite))),
    ...audios.map((audio) => field.bytes(5, encodeAudio(audio))),
  ]);
}

// --- pictures and sound -----------------------------------------------------------------------------------------

function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(data.length, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body), body.length + 4);
  return chunk;
}

/** zlib.crc32 only exists since Node 20.15. */
function crc32(data) {
  if (zlibCrc32) return zlibCrc32(data);
  let crc = ~0;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

/** A plain square of one colour. */
export function square(width, height = width, [red, green, blue, alpha = 255] = [255, 0, 0]) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8); // 8 bits, red green blue alpha
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 4, Buffer.from([red, green, blue, alpha]))]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.alloc(row.length * height, row))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Starts like an MP3 with an ID3 tag. Not playable. */
export const SOUND = Buffer.concat([Buffer.from('ID3\u0004\0\0\0\0\0\0', 'latin1'), Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(64)]);

// --- files ------------------------------------------------------------------------------------------------------

/** SVGA 2.x: a zlib stream. */
export const svga = (movie) => deflateSync(encodeMovie(movie));

/** SVGA 1.x: a zip archive. */
export function zip(entries, { stored = false } = {}) {
  const locals = [];
  const directory = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const data = Buffer.from(content);
    const packed = stored ? data : deflateRawSync(data);
    const nameBytes = Buffer.from(name);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(stored ? 0 : 8, 4);
    shared.writeUInt32LE(crc32(data), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(data.length, 18);
    shared.writeUInt16LE(nameBytes.length, 22);
    const local = Buffer.concat([Buffer.from('PK\u0003\u0004', 'latin1'), shared, nameBytes, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.concat([Buffer.from('PK\u0001\u0002\u0014\0', 'latin1'), shared, tail, nameBytes]));
    locals.push(local);
    offset += local.length;
  }
  const directoryBytes = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write('PK\u0005\u0006', 'latin1');
  end.writeUInt16LE(locals.length, 8);
  end.writeUInt16LE(locals.length, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directoryBytes, end]);
}

/** `count` equal frames of a picture `size` pixels wide and high at x, y. */
export function still(count, { size = 50, x = 10, y = 10, ...rest } = {}) {
  return Array.from({ length: count }, () => ({ layout: [0, 0, size, size], transform: [1, 0, 0, 1, x, y], ...rest }));
}

/** A file without any problem. Change single parts of it to make one. */
export function goodMovie(changes = {}) {
  return {
    width: 100,
    height: 100,
    fps: 30,
    frames: 4,
    images: { red: square(50) },
    sprites: [{ imageKey: 'red', frames: still(4) }],
    ...changes,
  };
}
