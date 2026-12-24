/** The animation as this tool sees it, whichever container it came in. */

export interface Transform {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly tx: number;
  readonly ty: number;
  /** `a` or `d` is not written in the file. Protobuf leaves zeros out, and not every player reads that as zero. */
  readonly scaleOmitted: boolean;
}

export interface Layout {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type Color = readonly [red: number, green: number, blue: number, alpha: number];

export interface ShapeStyle {
  readonly fill: Color | null;
  readonly stroke: Color | null;
  readonly strokeWidth: number;
  readonly lineCap: 'butt' | 'round' | 'square';
  readonly lineJoin: 'miter' | 'round' | 'bevel';
  readonly miterLimit: number;
  /** Dash, gap, offset. */
  readonly dash: readonly [number, number, number];
}

export type ShapeGeometry =
  | { readonly type: 'path'; readonly d: string }
  | { readonly type: 'rect'; readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly cornerRadius: number }
  | { readonly type: 'ellipse'; readonly x: number; readonly y: number; readonly radiusX: number; readonly radiusY: number }
  | { readonly type: 'keep' };

export interface Shape {
  readonly geometry: ShapeGeometry;
  readonly style: ShapeStyle | null;
  readonly transform: Transform | null;
}

export interface Frame {
  readonly alpha: number;
  readonly layout: Layout;
  readonly transform: Transform | null;
  readonly clipPath: string;
  /** Vector shapes, with "same as the frame before" (KEEP) already resolved. */
  shapes: readonly Shape[];
}

export interface Sprite {
  readonly imageKey: string;
  readonly matteKey: string;
  readonly frames: readonly Frame[];
}

export interface AudioTrack {
  readonly key: string;
  readonly startFrame: number;
  readonly endFrame: number;
  /** Milliseconds into the sound where playback starts. */
  readonly startTime: number;
  /** Length of the sound in milliseconds. */
  readonly totalTime: number;
}

export interface Movie {
  readonly container: '2.x' | '1.x';
  /** The version text written in the file; may be empty. */
  version: string;
  width: number;
  height: number;
  fps: number;
  frames: number;
  /** Everything stored under `images`: pictures and also the sound files. */
  readonly assets: Map<string, Uint8Array>;
  readonly sprites: Sprite[];
  readonly audios: AudioTrack[];
}

export const MATTE_SUFFIX = '.matte';
export const VECTOR_SUFFIX = '.vector';
export const EMPTY_LAYOUT: Layout = { x: 0, y: 0, width: 0, height: 0 };

export function emptyMovie(container: Movie['container']): Movie {
  return { container, version: '', width: 0, height: 0, fps: 0, frames: 0, assets: new Map(), sprites: [], audios: [] };
}

export function isMatte(sprite: Sprite): boolean {
  return sprite.imageKey.endsWith(MATTE_SUFFIX);
}

/** The key under which the sprite's picture is stored: a matte layer `x.matte` uses picture `x`. */
export function pictureKey(sprite: Sprite): string {
  return isMatte(sprite) ? sprite.imageKey.slice(0, -MATTE_SUFFIX.length) : sprite.imageKey;
}

/** Finds the bytes a sprite draws. Files exist that store a matte picture under its full name. */
export function findAsset(movie: Movie, sprite: Sprite): Uint8Array | undefined {
  return movie.assets.get(pictureKey(sprite)) ?? movie.assets.get(sprite.imageKey);
}

/** Replaces a leading KEEP shape by the shapes of the frame before it. */
export function resolveKeptShapes(frames: Frame[]): void {
  let last: readonly Shape[] = [];
  for (const frame of frames) {
    if (frame.shapes[0]?.geometry.type === 'keep') frame.shapes = last;
    else last = frame.shapes;
  }
}
