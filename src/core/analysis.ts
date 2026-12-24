/** One pass over the movie that collects what the facts and the rules need. */
import { describeAsset, type AssetInfo, type PictureInfo } from './asset.js';
import { findAsset, isMatte, pictureKey, type Frame, type Movie, type Sprite } from './movie.js';

const BYTES_PER_PIXEL = 4;

export interface PictureUse {
  readonly key: string;
  readonly bytes: Uint8Array;
  readonly info: PictureInfo;
  /** width x height x 4. */
  readonly decodedBytes: number;
  /** Sprites that name this picture. */
  readonly sprites: number[];
  /** Largest size at which any visible frame draws it, in canvas units. */
  drawnWidth: number;
  drawnHeight: number;
}

export interface SpriteUse {
  readonly index: number;
  readonly sprite: Sprite;
  readonly picture: PictureUse | undefined;
  /** The file stores something under the key, readable or not. */
  readonly hasAsset: boolean;
  readonly hasShapes: boolean;
  /** Frames in which it draws something inside the canvas. */
  readonly visibleFrames: number;
  /** -1 when it is never visible. */
  readonly firstVisibleFrame: number;
  readonly lastVisibleFrame: number;
}

export interface Analysis {
  readonly movie: Movie;
  readonly pictures: ReadonlyMap<string, PictureUse>;
  readonly assets: ReadonlyMap<string, AssetInfo>;
  readonly sprites: readonly SpriteUse[];
  /** Sprites drawn per frame. Frames past the end of this list draw nothing. */
  readonly drawnPerFrame: Uint32Array;
  /** Memory of all decoded pictures. */
  readonly decodedBytes: number;
}

export function analyse(movie: Movie): Analysis {
  const assets = new Map<string, AssetInfo>();
  const pictures = new Map<string, PictureUse>();
  let decodedBytes = 0;
  for (const [key, bytes] of movie.assets) {
    const info = describeAsset(bytes);
    assets.set(key, info);
    if (info.kind !== 'picture') continue;
    const size = info.width * info.height * BYTES_PER_PIXEL;
    decodedBytes += size;
    pictures.set(key, { key, bytes, info, decodedBytes: size, sprites: [], drawnWidth: 0, drawnHeight: 0 });
  }
  const longest = movie.sprites.reduce((most, sprite) => Math.max(most, sprite.frames.length), 0);
  const drawnPerFrame = new Uint32Array(Math.max(0, Math.min(longest, movie.frames)));
  const sprites = movie.sprites.map((sprite, index) => measureSprite(movie, sprite, index, pictures, drawnPerFrame));
  return { movie, pictures, assets, sprites, drawnPerFrame, decodedBytes };
}

function measureSprite(
  movie: Movie,
  sprite: Sprite,
  index: number,
  pictures: ReadonlyMap<string, PictureUse>,
  drawnPerFrame: Uint32Array,
): SpriteUse {
  const picture = pictures.get(pictureKey(sprite)) ?? pictures.get(sprite.imageKey);
  picture?.sprites.push(index);
  let visibleFrames = 0;
  let firstVisibleFrame = -1;
  let lastVisibleFrame = -1;
  let hasShapes = false;
  sprite.frames.forEach((frame, at) => {
    if (frame.shapes.length > 0) hasShapes = true;
    if (at >= movie.frames || !isDrawn(frame, picture !== undefined, movie, isMatte(sprite))) return;
    visibleFrames++;
    if (firstVisibleFrame < 0) firstVisibleFrame = at;
    lastVisibleFrame = at;
    if (!isMatte(sprite)) drawnPerFrame[at]!++;
    if (picture) growDrawnSize(picture, frame);
  });
  const hasAsset = findAsset(movie, sprite) !== undefined;
  return { index, sprite, picture, hasAsset, hasShapes, visibleFrames, firstVisibleFrame, lastVisibleFrame };
}

function growDrawnSize(picture: PictureUse, frame: Frame): void {
  const { width, height } = drawnSize(frame);
  picture.drawnWidth = Math.max(picture.drawnWidth, width);
  picture.drawnHeight = Math.max(picture.drawnHeight, height);
}

/** Size of the sprite's box on the canvas, along its own axes. */
export function drawnSize(frame: Frame): { width: number; height: number } {
  const { layout, transform } = frame;
  if (!transform) return { width: layout.width, height: layout.height };
  return {
    width: layout.width * Math.hypot(transform.a, transform.b),
    height: layout.height * Math.hypot(transform.c, transform.d),
  };
}

function isDrawn(frame: Frame, hasPicture: boolean, movie: Movie, isMatteLayer: boolean): boolean {
  if (frame.alpha <= 0 && !isMatteLayer) return false;
  if (frame.shapes.length > 0) return true;
  return hasPicture && touchesCanvas(frame, movie);
}

/** The four corners of the sprite's box on the canvas, in drawing order. */
export function corners(frame: Frame): [x: number, y: number][] {
  const { width, height } = frame.layout;
  const { a, b, c, d, tx, ty } = frame.transform ?? { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
  return [
    [tx, ty],
    [a * width + tx, b * width + ty],
    [a * width + c * height + tx, b * width + d * height + ty],
    [c * height + tx, d * height + ty],
  ];
}

function touchesCanvas(frame: Frame, movie: Movie): boolean {
  const points = corners(frame);
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  return right > left && bottom > top && right > 0 && bottom > 0 && left < movie.width && top < movie.height;
}

export function drawnIn(analysis: Analysis, frame: number): number {
  return analysis.drawnPerFrame[frame] ?? 0;
}
