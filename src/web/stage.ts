import { corners } from '../core/analysis.js';
import type { Movie } from '../core/movie.js';
import { drawFrame, drawOutline, forgetPaths, type Context, type Scene } from './render.js';
import { Sound } from './sound.js';

const OUTLINE_COLOR = '#ffe08a';

/** The canvas, the clock and the sound. */
export class Stage {
  readonly sound = new Sound();
  frame = 0;
  isPlaying = false;
  private scene: Scene | null = null;
  private outlined: readonly number[] = [];
  private startedAt = 0;
  private request = 0;
  private readonly context: Context;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    /** The area the canvas may fill. */
    private readonly area: HTMLElement,
    private readonly onChange: () => void,
  ) {
    this.context = contextOf(canvas);
    new ResizeObserver(() => this.fit()).observe(area);
  }

  get movie(): Movie | null {
    return this.scene?.movie ?? null;
  }

  get canPlay(): boolean {
    return this.scene !== null && this.scene.movie.fps > 0 && this.scene.movie.frames > 1;
  }

  show(movie: Movie, bitmaps: ReadonlyMap<string, ImageBitmap>): void {
    this.clear();
    this.scene = { movie, bitmaps, layers: [contextOf(document.createElement('canvas')), contextOf(document.createElement('canvas'))] };
    this.sound.load(movie);
    this.fit();
  }

  clear(): void {
    this.pause();
    this.frame = 0;
    this.outlined = [];
    for (const bitmap of this.scene?.bitmaps.values() ?? []) if (bitmap instanceof ImageBitmap) bitmap.close();
    this.scene = null;
    forgetPaths();
  }

  play(): void {
    if (!this.canPlay || this.isPlaying) return;
    this.isPlaying = true;
    this.restartClock();
    this.request = requestAnimationFrame(this.tick);
    this.onChange();
  }

  pause(): void {
    this.isPlaying = false;
    cancelAnimationFrame(this.request);
    this.sound.stop();
    this.onChange();
  }

  /** Goes to a frame. While playing it plays on from there. */
  seek(frame: number): void {
    const last = Math.max(0, (this.movie?.frames ?? 1) - 1);
    this.frame = Math.min(last, Math.max(0, frame));
    this.sound.stop();
    this.restartClock();
    this.draw();
  }

  step(by: number): void {
    this.pause();
    const frames = this.movie?.frames ?? 1;
    this.seek((this.frame + by + frames) % frames);
  }

  outline(sprites: readonly number[]): void {
    this.outlined = sprites;
    this.draw();
  }

  private readonly tick = (now: number): void => {
    const { movie } = this;
    if (!this.isPlaying || !movie) return;
    const elapsed = Math.max(0, Math.floor(((now - this.startedAt) / 1000) * movie.fps));
    const next = elapsed % movie.frames;
    if (next !== this.frame) {
      if (next < this.frame) this.sound.stop(); // starts again
      this.frame = next;
      this.draw();
    }
    this.sound.follow(this.frame, true);
    this.request = requestAnimationFrame(this.tick);
  };

  private restartClock(): void {
    if (this.movie && this.movie.fps > 0) this.startedAt = performance.now() - (this.frame / this.movie.fps) * 1000;
  }

  /** Gives the canvas the largest size that fits, with one canvas pixel per screen pixel. */
  private fit(): void {
    const { movie, area, canvas } = this;
    if (!movie || !(movie.width > 0) || !(movie.height > 0)) return;
    const ratio = Math.min(area.clientWidth / movie.width, area.clientHeight / movie.height);
    const [width, height] = [Math.max(1, movie.width * ratio), Math.max(1, movie.height * ratio)];
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    for (const target of [canvas, ...(this.scene?.layers.map((layer) => layer.canvas) ?? [])]) {
      target.width = Math.round(width * devicePixelRatio);
      target.height = Math.round(height * devicePixelRatio);
    }
    this.draw();
  }

  private draw(): void {
    const { scene, context } = this;
    if (!scene) return;
    const scale = this.canvas.width / scene.movie.width;
    drawFrame(context, scene, this.frame, scale);
    for (const index of this.outlined) {
      const frame = scene.movie.sprites[index]?.frames[this.frame];
      if (frame && frame.alpha > 0) drawOutline(context, corners(frame), scale, OUTLINE_COLOR);
    }
    this.onChange();
  }
}

function contextOf(canvas: HTMLCanvasElement): Context {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser has no 2D canvas.');
  return context;
}

export async function decodePictures(movie: Movie, keys: Iterable<string>): Promise<Map<string, ImageBitmap>> {
  const bitmaps = new Map<string, ImageBitmap>();
  await Promise.all(
    [...keys].map(async (key) => {
      const bytes = movie.assets.get(key);
      if (!bytes) return;
      try {
        bitmaps.set(key, await createImageBitmap(new Blob([bytes.slice()])));
      } catch {
        // The browser cannot decode it: the sprite stays empty, as in the players.
      }
    }),
  );
  return bitmaps;
}
