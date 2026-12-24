/**
 * Reads the protobuf message `MovieEntity` of SVGA 2.x into a Movie.
 * Field numbers follow the public schema: https://github.com/svga/SVGA-Format/blob/master/proto/svga.proto
 */
import type { Meter } from './limits.js';
import {
  EMPTY_LAYOUT,
  resolveKeptShapes,
  type AudioTrack,
  type Color,
  type Frame,
  type Layout,
  type Movie,
  type Shape,
  type ShapeGeometry,
  type ShapeStyle,
  type Sprite,
  type Transform,
} from './movie.js';
import type { ProtobufReader } from './protobuf.js';

const LINE_CAPS = ['butt', 'round', 'square'] as const;
const LINE_JOINS = ['miter', 'round', 'bevel'] as const;
const SHAPE_TYPES = ['path', 'rect', 'ellipse', 'keep'] as const;

/** Fills `movie` field by field, so that what was read before an error is kept. */
export function decodeMovie(reader: ProtobufReader, movie: Movie, meter: Meter): void {
  while (reader.next()) {
    if (reader.field === 1) movie.version = reader.string();
    else if (reader.field === 2) decodeParams(reader.message(), movie);
    else if (reader.field === 3) decodeAsset(reader.message(), movie, meter);
    else if (reader.field === 4) movie.sprites.push(decodeSprite(reader.message(), meter));
    else if (reader.field === 5) movie.audios.push(decodeAudio(reader.message(), meter));
    else reader.skip();
  }
}

function decodeParams(reader: ProtobufReader, movie: Movie): void {
  while (reader.next()) {
    if (reader.field === 1) movie.width = reader.float();
    else if (reader.field === 2) movie.height = reader.float();
    else if (reader.field === 3) movie.fps = reader.int32();
    else if (reader.field === 4) movie.frames = reader.int32();
    else reader.skip();
  }
}

function decodeAsset(reader: ProtobufReader, movie: Movie, meter: Meter): void {
  meter.item();
  let key = '';
  let bytes: Uint8Array = new Uint8Array(0);
  while (reader.next()) {
    if (reader.field === 1) key = reader.string();
    else if (reader.field === 2) bytes = reader.data();
    else reader.skip();
  }
  movie.assets.set(key, bytes);
}

function decodeSprite(reader: ProtobufReader, meter: Meter): Sprite {
  meter.item();
  const frames: Frame[] = [];
  let imageKey = '';
  let matteKey = '';
  while (reader.next()) {
    if (reader.field === 1) imageKey = reader.string();
    else if (reader.field === 2) frames.push(decodeFrame(reader.message(), meter));
    else if (reader.field === 3) matteKey = reader.string();
    else reader.skip();
  }
  resolveKeptShapes(frames);
  return { imageKey, matteKey, frames };
}

function decodeFrame(reader: ProtobufReader, meter: Meter): Frame {
  meter.frameEntry();
  const shapes: Shape[] = [];
  let alpha = 0;
  let layout: Layout = EMPTY_LAYOUT;
  let transform: Transform | null = null;
  let clipPath = '';
  while (reader.next()) {
    if (reader.field === 1) alpha = reader.float();
    else if (reader.field === 2) layout = decodeLayout(reader.message());
    else if (reader.field === 3) transform = decodeTransform(reader.message());
    else if (reader.field === 4) clipPath = reader.string();
    else if (reader.field === 5) shapes.push(decodeShape(reader.message(), meter));
    else reader.skip();
  }
  return { alpha, layout, transform, clipPath, shapes };
}

/** Reads a message that holds nothing but floats; index = field number, undefined = not written. */
function decodeFloats(reader: ProtobufReader, count: number): (number | undefined)[] {
  const values = new Array<number | undefined>(count + 1).fill(undefined);
  while (reader.next()) {
    if (reader.field <= count) values[reader.field] = reader.float();
    else reader.skip();
  }
  return values;
}

function decodeLayout(reader: ProtobufReader): Layout {
  const [, x = 0, y = 0, width = 0, height = 0] = decodeFloats(reader, 4);
  return { x, y, width, height };
}

function decodeTransform(reader: ProtobufReader): Transform {
  const [, a, b = 0, c = 0, d, tx = 0, ty = 0] = decodeFloats(reader, 6);
  return { a: a ?? 0, b, c, d: d ?? 0, tx, ty, scaleOmitted: a === undefined || d === undefined };
}

function decodeShape(reader: ProtobufReader, meter: Meter): Shape {
  meter.frameEntry();
  let type = 0;
  let style: ShapeStyle | null = null;
  let transform: Transform | null = null;
  let d = '';
  let args: (number | undefined)[] = [];
  while (reader.next()) {
    if (reader.field === 1) type = reader.int32();
    else if (reader.field === 2) d = decodePath(reader.message());
    else if (reader.field === 3) args = decodeFloats(reader.message(), 5);
    else if (reader.field === 4) args = decodeFloats(reader.message(), 4);
    else if (reader.field === 10) style = decodeStyle(reader.message());
    else if (reader.field === 11) transform = decodeTransform(reader.message());
    else reader.skip();
  }
  return { geometry: buildGeometry(SHAPE_TYPES[type] ?? 'path', d, args), style, transform };
}

function buildGeometry(type: ShapeGeometry['type'], d: string, args: readonly (number | undefined)[]): ShapeGeometry {
  const [, first = 0, second = 0, third = 0, fourth = 0, cornerRadius = 0] = args;
  if (type === 'path') return { type, d };
  if (type === 'rect') return { type, x: first, y: second, width: third, height: fourth, cornerRadius };
  if (type === 'ellipse') return { type, x: first, y: second, radiusX: third, radiusY: fourth };
  return { type };
}

function decodePath(reader: ProtobufReader): string {
  let d = '';
  while (reader.next()) {
    if (reader.field === 1) d = reader.string();
    else reader.skip();
  }
  return d;
}

function decodeStyle(reader: ProtobufReader): ShapeStyle {
  const dash: [number, number, number] = [0, 0, 0];
  let fill: Color | null = null;
  let stroke: Color | null = null;
  let strokeWidth = 0;
  let lineCap = 0;
  let lineJoin = 0;
  let miterLimit = 0;
  while (reader.next()) {
    if (reader.field === 1) fill = decodeColor(reader.message());
    else if (reader.field === 2) stroke = decodeColor(reader.message());
    else if (reader.field === 3) strokeWidth = reader.float();
    else if (reader.field === 4) lineCap = reader.int32();
    else if (reader.field === 5) lineJoin = reader.int32();
    else if (reader.field === 6) miterLimit = reader.float();
    else if (reader.field >= 7 && reader.field <= 9) dash[reader.field - 7] = reader.float();
    else reader.skip();
  }
  return {
    fill,
    stroke,
    strokeWidth,
    lineCap: LINE_CAPS[lineCap] ?? 'butt',
    lineJoin: LINE_JOINS[lineJoin] ?? 'miter',
    miterLimit,
    dash,
  };
}

function decodeColor(reader: ProtobufReader): Color {
  const [, red = 0, green = 0, blue = 0, alpha = 0] = decodeFloats(reader, 4);
  return [red, green, blue, alpha];
}

function decodeAudio(reader: ProtobufReader, meter: Meter): AudioTrack {
  meter.item();
  let key = '';
  const numbers = [0, 0, 0, 0];
  while (reader.next()) {
    if (reader.field === 1) key = reader.string();
    else if (reader.field >= 2 && reader.field <= 5) numbers[reader.field - 2] = reader.int32();
    else reader.skip();
  }
  const [startFrame = 0, endFrame = 0, startTime = 0, totalTime = 0] = numbers;
  return { key, startFrame, endFrame, startTime, totalTime };
}
