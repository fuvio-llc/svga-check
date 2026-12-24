/**
 * Budgets by kind of animation. They are this tool's defaults, not a standard: the README shows how each number was
 * worked out and every one can be changed.
 */

export interface Budgets {
  /** All pictures decoded: width x height x 4 bytes, added up. */
  readonly maxMemory: number;
  readonly maxFileSize: number;
  /** Longest side of one picture, in pixels. */
  readonly maxPictureSide: number;
  /** Most sprites drawn in one frame. */
  readonly maxDrawnSprites: number;
  /** A picture may be this many times larger, per side, than it is ever drawn. */
  readonly maxOversize: number;
}

const KB = 1024;
const MB = 1024 * KB;

/** OpenGL ES 3.0 devices must accept textures of 2048 pixels; anything larger is up to the device. */
const GUARANTEED_TEXTURE_SIDE = 2048;

const SHARED = { maxPictureSide: GUARANTEED_TEXTURE_SIDE, maxOversize: 2 } as const;

export const PRESETS = {
  default: { ...SHARED, maxMemory: 100 * MB, maxFileSize: 10 * MB, maxDrawnSprites: 200 },
  gift: { ...SHARED, maxMemory: 60 * MB, maxFileSize: 5 * MB, maxDrawnSprites: 150 },
  entrance: { ...SHARED, maxMemory: 30 * MB, maxFileSize: 3 * MB, maxDrawnSprites: 100 },
  'avatar-frame': { ...SHARED, maxMemory: 10 * MB, maxFileSize: 1 * MB, maxDrawnSprites: 60 },
  bubble: { ...SHARED, maxMemory: 4 * MB, maxFileSize: 500 * KB, maxDrawnSprites: 40 },
} as const satisfies Record<string, Budgets>;

export type PresetName = keyof typeof PRESETS;

export const PRESET_NAMES = Object.keys(PRESETS) as PresetName[];

/** Animations of these kinds repeat without a pause, so an empty frame shows as a blink. */
export const LOOPING_PRESETS: ReadonlySet<PresetName> = new Set(['avatar-frame', 'bubble']);

export function isPresetName(value: string): value is PresetName {
  return Object.hasOwn(PRESETS, value);
}
