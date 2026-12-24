import type { Analysis } from '../core/analysis.js';

const COLORS = { bar: '#4f7a70', busy: '#ffad5c', sound: '#8ec5e8', empty: '#5d3a35' } as const;
const SOUND_HEIGHT = 5;

/**
 * The strip behind the scrubber: one column per frame, as high as the number of sprites drawn in it. Columns over
 * the budget are orange, frames that draw nothing are marked at the bottom, sounds are a line below.
 */
export function drawTimeline(canvas: HTMLCanvasElement, { movie, drawnPerFrame }: Analysis, maxDrawnSprites: number): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const width = (canvas.width = Math.round(canvas.clientWidth * devicePixelRatio));
  const height = (canvas.height = Math.round(canvas.clientHeight * devicePixelRatio));
  const frames = Math.max(1, movie.frames);
  const soundSpace = movie.audios.length > 0 ? (SOUND_HEIGHT + 3) * devicePixelRatio : 0;
  const space = height - soundSpace;
  const peak = drawnPerFrame.reduce((most, count) => Math.max(most, count), 1);
  const columns = Math.min(frames, width);
  const gap = width / columns > 4 * devicePixelRatio ? devicePixelRatio : 0;
  for (let column = 0; column < columns; column++) {
    const count = highestIn(drawnPerFrame, Math.floor((column * frames) / columns), Math.floor(((column + 1) * frames) / columns));
    const bar = count === 0 ? 3 * devicePixelRatio : Math.max(devicePixelRatio * 2, (count / peak) * (space - 4 * devicePixelRatio));
    context.fillStyle = count === 0 ? COLORS.empty : count > maxDrawnSprites ? COLORS.busy : COLORS.bar;
    const left = (column * width) / columns;
    context.fillRect(left, space - bar, width / columns - gap + (gap ? 0 : 0.5), bar);
  }
  context.fillStyle = COLORS.sound;
  for (const { startFrame, endFrame } of movie.audios) {
    const [left, right] = [startFrame, endFrame].map((frame) => (Math.min(frames, Math.max(0, frame)) / frames) * width);
    context.fillRect(left ?? 0, height - SOUND_HEIGHT * devicePixelRatio, Math.max(2, (right ?? 0) - (left ?? 0)), SOUND_HEIGHT * devicePixelRatio);
  }
}

function highestIn(counts: Uint32Array, from: number, to: number): number {
  let highest = 0;
  for (let i = from; i < Math.min(counts.length, Math.max(to, from + 1)); i++) highest = Math.max(highest, counts[i]!);
  return highest;
}
