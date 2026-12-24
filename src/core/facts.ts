import type { Analysis } from './analysis.js';
import type { PictureFormat } from './asset.js';
import { isMatte } from './movie.js';

export interface PictureFacts {
  readonly key: string;
  readonly format: PictureFormat;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly decodedBytes: number;
  /** How many sprites use it. */
  readonly usedBy: number;
  /** Largest size at which it is drawn, in canvas units. */
  readonly drawnWidth: number;
  readonly drawnHeight: number;
}

export interface AudioFacts {
  readonly key: string;
  readonly bytes: number;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly startTime: number;
  readonly totalTime: number;
}

export interface Facts {
  readonly container: '2.x' | '1.x';
  /** The version text inside the file. */
  readonly version: string;
  readonly fileBytes: number;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly frames: number;
  readonly seconds: number;
  readonly sprites: number;
  /** The frame in which most sprites are drawn. */
  readonly busiestFrame: { readonly frame: number; readonly sprites: number };
  /** Everything stored under `images`: pictures, sounds and data that is neither. */
  readonly assets: number;
  readonly pictures: readonly PictureFacts[];
  readonly pictureBytes: number;
  /** Memory of all pictures once decoded: width x height x 4 bytes. */
  readonly decodedBytes: number;
  readonly audio: readonly AudioFacts[];
  /** Mask layers, and sprites that are cut by one. */
  readonly mattes: { readonly layers: number; readonly cutSprites: number };
  readonly spritesWithShapes: number;
  readonly spritesWithClipPath: number;
}

export function collectFacts({ movie, pictures, sprites, drawnPerFrame, decodedBytes }: Analysis, fileBytes: number): Facts {
  const peak = drawnPerFrame.reduce((most, count) => Math.max(most, count), 0);
  const count = (test: (index: number) => boolean): number => sprites.filter(({ index }) => test(index)).length;
  return {
    container: movie.container,
    version: movie.version,
    fileBytes,
    width: movie.width,
    height: movie.height,
    fps: movie.fps,
    frames: movie.frames,
    seconds: movie.fps > 0 ? movie.frames / movie.fps : 0,
    sprites: sprites.length,
    busiestFrame: { frame: Math.max(0, drawnPerFrame.indexOf(peak)), sprites: peak },
    assets: movie.assets.size,
    pictures: [...pictures.values()].map(({ key, info, bytes, sprites: users, decodedBytes: memory, drawnWidth, drawnHeight }) => ({
      key,
      format: info.format,
      width: info.width,
      height: info.height,
      bytes: bytes.length,
      decodedBytes: memory,
      usedBy: users.length,
      drawnWidth,
      drawnHeight,
    })),
    pictureBytes: [...pictures.values()].reduce((sum, { bytes }) => sum + bytes.length, 0),
    decodedBytes,
    audio: movie.audios.map((track) => ({ ...track, bytes: movie.assets.get(track.key)?.length ?? 0 })),
    mattes: {
      layers: movie.sprites.filter(isMatte).length,
      cutSprites: movie.sprites.filter(({ matteKey }) => matteKey !== '').length,
    },
    spritesWithShapes: count((index) => sprites[index]?.hasShapes === true),
    spritesWithClipPath: movie.sprites.filter(({ frames }) => frames.some(({ clipPath }) => clipPath !== '')).length,
  };
}

/** One full screen of 1080 x 2400 pixels: a scale that people can picture. */
const PHONE_SCREEN_BYTES = 1080 * 2400 * 4;

export function phoneScreens(decodedBytes: number): number {
  return decodedBytes / PHONE_SCREEN_BYTES;
}
