/**
 * Reads SVGA 1.x: a zip archive with `movie.binary` (the same protobuf message as 2.x, but with file names in place
 * of the picture data) or with `movie.spec` (JSON). Field names follow what the official Android and iOS players read.
 */
import type { Meter } from './limits.js';
import {
  EMPTY_LAYOUT,
  resolveKeptShapes,
  type Color,
  type Frame,
  type Movie,
  type Shape,
  type ShapeGeometry,
  type ShapeStyle,
  type Sprite,
  type Transform,
} from './movie.js';

type Json = Record<string, unknown>;

const text = new TextDecoder();

/** Fills `movie` from the JSON text of `movie.spec`. Throws SyntaxError when it is not JSON. */
export function decodeSpec(json: Uint8Array, entries: ReadonlyMap<string, Uint8Array>, movie: Movie, meter: Meter): void {
  const spec = asObject(JSON.parse(text.decode(json)));
  const params = asObject(spec['movie']);
  const viewBox = asObject(params['viewBox']);
  movie.version = asString(spec['ver']);
  movie.width = asNumber(viewBox['width']);
  movie.height = asNumber(viewBox['height']);
  movie.fps = Math.trunc(asNumber(params['fps']));
  movie.frames = Math.trunc(asNumber(params['frames']));
  for (const [key, fileName] of Object.entries(asObject(spec['images']))) {
    meter.item();
    movie.assets.set(key.replace(/\.matte$/, ''), findPicture(asString(fileName), key, entries) ?? new Uint8Array(0));
  }
  for (const sprite of asList(spec['sprites'])) movie.sprites.push(decodeSprite(asObject(sprite), meter));
}

/** `movie.binary` keeps file names where 2.x keeps picture data: swap them for the archive entries. */
export function linkArchivePictures(movie: Movie, entries: ReadonlyMap<string, Uint8Array>): void {
  const longestFileName = 512;
  for (const [key, bytes] of movie.assets) {
    if (bytes.length > longestFileName) continue;
    const picture = findPicture(text.decode(bytes), key, entries);
    if (picture) movie.assets.set(key, picture);
  }
}

function findPicture(fileName: string, key: string, entries: ReadonlyMap<string, Uint8Array>): Uint8Array | undefined {
  return entries.get(fileName) ?? entries.get(`${fileName}.png`) ?? entries.get(`${key}.png`);
}

function decodeSprite(json: Json, meter: Meter): Sprite {
  meter.item();
  const frames = asList(json['frames']).map((frame) => decodeFrame(asObject(frame), meter));
  resolveKeptShapes(frames);
  return { imageKey: asString(json['imageKey']), matteKey: asString(json['matteKey']), frames };
}

function decodeFrame(json: Json, meter: Meter): Frame {
  meter.frameEntry();
  const layout = asObject(json['layout']);
  return {
    alpha: asNumber(json['alpha']),
    layout: json['layout']
      ? { x: asNumber(layout['x']), y: asNumber(layout['y']), width: asNumber(layout['width']), height: asNumber(layout['height']) }
      : EMPTY_LAYOUT,
    transform: decodeTransform(json['transform']),
    clipPath: asString(json['clipPath']),
    shapes: asList(json['shapes']).map((shape) => decodeShape(asObject(shape), meter)),
  };
}

function decodeTransform(value: unknown): Transform | null {
  if (!value) return null;
  const json = asObject(value);
  const number = (key: string, otherwise: number): number => (json[key] === undefined ? otherwise : asNumber(json[key]));
  return {
    a: number('a', 1),
    b: number('b', 0),
    c: number('c', 0),
    d: number('d', 1),
    tx: number('tx', 0),
    ty: number('ty', 0),
    scaleOmitted: false,
  };
}

function decodeShape(json: Json, meter: Meter): Shape {
  meter.frameEntry();
  return {
    geometry: decodeGeometry(asString(json['type']), asObject(json['args'])),
    style: json['styles'] ? decodeStyle(asObject(json['styles'])) : null,
    transform: decodeTransform(json['transform']),
  };
}

function decodeGeometry(type: string, args: Json): ShapeGeometry {
  const x = asNumber(args['x']);
  const y = asNumber(args['y']);
  if (type === 'keep') return { type };
  if (type === 'ellipse') return { type, x, y, radiusX: asNumber(args['radiusX']), radiusY: asNumber(args['radiusY']) };
  if (type !== 'rect') return { type: 'path', d: asString(args['d']) };
  const [width, height, cornerRadius] = [asNumber(args['width']), asNumber(args['height']), asNumber(args['cornerRadius'])];
  return { type, x, y, width, height, cornerRadius };
}

function decodeStyle(json: Json): ShapeStyle {
  const lineCap = asString(json['lineCap']);
  const lineJoin = asString(json['lineJoin']);
  const [dash, gap, offset] = asList(json['lineDash']).map(asNumber);
  return {
    fill: decodeColor(json['fill']),
    stroke: decodeColor(json['stroke']),
    strokeWidth: asNumber(json['strokeWidth']),
    lineCap: lineCap === 'round' || lineCap === 'square' ? lineCap : 'butt',
    lineJoin: lineJoin === 'round' || lineJoin === 'bevel' ? lineJoin : 'miter',
    miterLimit: asNumber(json['miterLimit']),
    dash: [dash ?? 0, gap ?? 0, offset ?? 0],
  };
}

function decodeColor(value: unknown): Color | null {
  const parts = asList(value);
  if (parts.length !== 4) return null;
  return [asNumber(parts[0]), asNumber(parts[1]), asNumber(parts[2]), asNumber(parts[3])];
}

function asObject(value: unknown): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {};
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
