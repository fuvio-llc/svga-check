/**
 * Draws one frame on a 2D canvas. Where the common players disagree this follows the majority (a picture fills its
 * layout box, the x and y of the layout are ignored); the report names the differences.
 */
import { isMatte, pictureKey, type Color, type Movie, type Shape, type Sprite, type Transform } from '../core/movie.js';

export type Context = CanvasRenderingContext2D;

export interface Scene {
  readonly movie: Movie;
  readonly bitmaps: ReadonlyMap<string, CanvasImageSource>;
  /** Two spare canvases of the same size as the target, needed for mattes. */
  readonly layers: readonly [Context, Context];
}

const paths = new Map<string, Path2D>();

/** `scale`: canvas pixels per unit of the movie. */
export function drawFrame(target: Context, scene: Scene, at: number, scale: number): void {
  const { sprites } = scene.movie;
  const mattes = new Map(sprites.filter(isMatte).map((sprite) => [sprite.imageKey, sprite]));
  prepare(target, scale);
  for (let i = 0; i < sprites.length; ) {
    const sprite = sprites[i]!;
    const matte = mattes.get(sprite.matteKey);
    if (isMatte(sprite)) i++;
    else if (!matte) {
      drawSprite(target, sprite, at, scene);
      i++;
    } else {
      const end = endOfGroup(sprites, i);
      drawThroughMatte(target, sprites.slice(i, end), matte, at, scene, scale);
      i = end;
    }
  }
}

/** Neighbours with the same matte are cut together. */
function endOfGroup(sprites: readonly Sprite[], start: number): number {
  let end = start + 1;
  while (end < sprites.length && sprites[end]!.matteKey === sprites[start]!.matteKey && !isMatte(sprites[end]!)) end++;
  return end;
}

function drawThroughMatte(target: Context, group: readonly Sprite[], matte: Sprite, at: number, scene: Scene, scale: number): void {
  const [content, mask] = scene.layers;
  prepare(content, scale);
  for (const sprite of group) drawSprite(content, sprite, at, scene);
  prepare(mask, scale);
  drawSprite(mask, matte, at, scene);
  stamp(content, mask, 'destination-in');
  stamp(target, content, 'source-over');
}

function prepare(context: Context, scale: number): void {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, context.canvas.width, context.canvas.height);
  context.setTransform(scale, 0, 0, scale, 0, 0);
}

function stamp(target: Context, source: Context, operation: GlobalCompositeOperation): void {
  target.save();
  target.setTransform(1, 0, 0, 1, 0, 0);
  target.globalCompositeOperation = operation;
  target.drawImage(source.canvas, 0, 0);
  target.restore();
}

function drawSprite(context: Context, sprite: Sprite, at: number, { bitmaps }: Scene): void {
  const frame = sprite.frames[at];
  if (!frame || frame.alpha <= 0) return;
  context.save();
  context.globalAlpha = Math.min(1, frame.alpha);
  applyTransform(context, frame.transform);
  if (frame.clipPath) context.clip(pathOf(frame.clipPath));
  const bitmap = bitmaps.get(pictureKey(sprite)) ?? bitmaps.get(sprite.imageKey);
  const { width, height } = frame.layout;
  if (bitmap && width > 0 && height > 0) context.drawImage(bitmap, 0, 0, width, height);
  for (const shape of frame.shapes) drawShape(context, shape);
  context.restore();
}

function applyTransform(context: Context, transform: Transform | null): void {
  if (transform) context.transform(transform.a, transform.b, transform.c, transform.d, transform.tx, transform.ty);
}

function pathOf(d: string): Path2D {
  let path = paths.get(d);
  if (!path) paths.set(d, (path = new Path2D(d)));
  return path;
}

export function forgetPaths(): void {
  paths.clear();
}

function outlineOf({ geometry }: Shape): Path2D | undefined {
  if (geometry.type === 'keep') return undefined;
  if (geometry.type === 'path') return pathOf(geometry.d);
  const path = new Path2D();
  if (geometry.type === 'ellipse') {
    path.ellipse(geometry.x, geometry.y, Math.abs(geometry.radiusX), Math.abs(geometry.radiusY), 0, 0, Math.PI * 2);
  } else {
    path.roundRect(geometry.x, geometry.y, geometry.width, geometry.height, Math.max(0, geometry.cornerRadius));
  }
  return path;
}

function drawShape(context: Context, shape: Shape): void {
  const { style } = shape;
  const outline = outlineOf(shape);
  if (!style || !outline) return;
  context.save();
  applyTransform(context, shape.transform);
  if (style.fill) {
    context.fillStyle = cssColor(style.fill);
    context.fill(outline);
  }
  if (style.stroke && style.strokeWidth > 0) {
    context.strokeStyle = cssColor(style.stroke);
    context.lineWidth = style.strokeWidth;
    context.lineCap = style.lineCap;
    context.lineJoin = style.lineJoin;
    if (style.miterLimit > 0) context.miterLimit = style.miterLimit;
    const [dash, gap, offset] = style.dash;
    if (dash > 0 || gap > 0) {
      context.setLineDash([Math.max(1, dash), Math.max(0.1, gap)]);
      context.lineDashOffset = offset;
    }
    context.stroke(outline);
  }
  context.restore();
}

/** Colours are 0 to 1; some exporters write 0 to 255, which the Android player accepts as well. */
export function cssColor([red, green, blue, alpha]: Color): string {
  const scale = Math.max(red, green, blue) > 1 ? 1 : 255;
  const [r, g, b] = [red, green, blue].map((value) => Math.round(value * scale));
  return `rgba(${r}, ${g}, ${b}, ${alpha > 1 ? alpha / 255 : alpha})`;
}

/** Marks the box of a sprite. The line keeps its thickness however large the canvas is. */
export function drawOutline(context: Context, points: readonly (readonly [number, number])[], scale: number, color: string): void {
  const trace = (width: number, style: string): void => {
    context.beginPath();
    for (const [x, y] of points) context.lineTo(x * scale, y * scale);
    context.closePath();
    context.lineWidth = width;
    context.strokeStyle = style;
    context.stroke();
  };
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.lineJoin = 'round';
  trace(5, 'rgba(0, 0, 0, 0.7)');
  trace(2, color);
  context.restore();
}
