import { drawnIn, type PictureUse } from '../analysis.js';
import { LOOPING_PRESETS } from '../budgets.js';
import { formatBytes, formatNumber, label, plural } from '../format.js';
import { SOURCES } from '../sources.js';
import { levelOfWaste } from './pictures.js';
import type { Hit, Rule, RuleContext } from './rule.js';

const DISPLAY_RATE = 60;
const SLOWEST_FPS = 10;

const noCanvas: Rule = {
  id: 'canvas-empty',
  level: 'error',
  title: 'The canvas has no size',
  why: 'Players scale the animation by the canvas size. With zero they draw nothing.',
  ask: 'Export again with the size of the composition set.',
  check: ({ analysis: { movie } }) =>
    movie.width > 0 && movie.height > 0 && Number.isFinite(movie.width * movie.height)
      ? null
      : { message: `canvas ${formatNumber(movie.width)} x ${formatNumber(movie.height)}` },
};

const nothingToPlay: Rule = {
  id: 'nothing-to-play',
  level: 'error',
  title: 'There is nothing to play',
  why: 'The file has no frames, no sprites, or no sprite ever draws anything inside the canvas.',
  ask: 'Export again and open the result before sending it.',
  check: ({ analysis: { movie, sprites } }) => {
    if (movie.frames <= 0) return { message: 'the file says it has no frames' };
    if (sprites.length === 0) return { message: 'the file has no sprites' };
    return sprites.some(({ visibleFrames }) => visibleFrames > 0) ? null : { message: 'no sprite is visible in any frame' };
  },
};

const noFps: Rule = {
  id: 'fps-missing',
  level: 'error',
  title: 'The frame rate is zero',
  why: 'The iOS player refuses to start, and the Android player divides by it.',
  ask: 'Export again with a frame rate, usually 30.',
  players: ['iOS', 'Android'],
  sources: [SOURCES.iosFps, SOURCES.androidFps],
  check: ({ analysis: { movie } }) => (movie.fps > 0 ? null : { message: `${movie.fps} frames per second` }),
};

const fpsRange: Rule = {
  id: 'fps-range',
  level: 'warning',
  title: 'Unusual frame rate',
  why: 'Below 10 frames per second motion looks broken. Above 60 most screens cannot show it, and the iOS timer gets an interval of zero.',
  ask: 'Export at a rate between 10 and 60, usually 30.',
  sources: [SOURCES.formatFps, SOURCES.iosFps],
  check: ({ analysis: { movie } }) =>
    movie.fps > 0 && (movie.fps < SLOWEST_FPS || movie.fps > DISPLAY_RATE) ? { message: `${movie.fps} frames per second` } : null,
};

const fpsDivisor: Rule = {
  id: 'fps-uneven',
  level: 'warning',
  title: 'iOS plays this frame rate at another speed',
  why: 'The iOS player shows each frame for a whole number of screen refreshes (60 divided by the rate, rounded down). The format description only allows rates that divide 60.',
  ask: 'Export at 10, 12, 15, 20, 30 or 60 frames per second.',
  players: ['iOS'],
  sources: [SOURCES.formatFps, SOURCES.iosFps],
  check: ({ analysis: { movie } }) => {
    if (movie.fps <= 0 || movie.fps > DISPLAY_RATE || DISPLAY_RATE % movie.fps === 0) return null;
    const iosRate = DISPLAY_RATE / Math.floor(DISPLAY_RATE / movie.fps);
    return { message: `${movie.fps} frames per second run at ${formatNumber(iosRate)} on iOS` };
  },
};

const framesShort: Rule = {
  id: 'sprite-frames-short',
  level: 'error',
  title: 'A sprite has fewer frames than the animation',
  why: 'Both web players read past the end and stop with an error. Android hides the sprite, iOS leaves it standing.',
  ask: 'Export again; every layer must cover the whole length.',
  players: ['SVGAPlayer-Web', 'SVGAPlayer-Web-Lite', 'iOS'],
  sources: [SOURCES.webFrames, SOURCES.webLiteFrames],
  check: (context) => compareFrames(context, (frames, expected) => frames < expected),
};

const framesLong: Rule = {
  id: 'sprite-frames-long',
  level: 'info',
  title: 'A sprite has more frames than the animation',
  why: 'The extra frames are never shown. Often the length was changed by hand and the end is missing.',
  ask: 'Check that the animation is not cut off at the end.',
  check: (context) => compareFrames(context, (frames, expected) => frames > expected),
};

function compareFrames({ analysis }: RuleContext, isWrong: (frames: number, expected: number) => boolean): Hit | null {
  const expected = analysis.movie.frames;
  const found = analysis.sprites.filter(({ sprite }) => isWrong(sprite.frames.length, expected));
  if (found.length === 0) return null;
  return {
    message: `${plural(found.length, 'sprite')}, the animation has ${plural(expected, 'frame')}`,
    items: found.map(({ index, sprite }) => `sprite ${index} "${label(sprite.imageKey)}" has ${sprite.frames.length}`),
    sprites: found.map(({ index }) => index),
  };
}

function checkEmptyFrame(context: RuleContext, frame: number, loopHint: string): Hit | null {
  const { analysis, preset } = context;
  if (analysis.movie.frames < 2 || analysis.sprites.length === 0 || drawnIn(analysis, frame) > 0) return null;
  const loops = LOOPING_PRESETS.has(preset);
  return { message: loops ? `nothing is drawn, ${loopHint}` : 'nothing is drawn', level: loops ? 'warning' : 'info' };
}

const emptyFirstFrame: Rule = {
  id: 'first-frame-empty',
  level: 'info',
  title: 'The first frame is empty',
  why: 'Fine for something that flies in. Not fine for something that repeats, or where the first frame is used as a still picture.',
  ask: 'If it repeats: start with the picture already there.',
  check: (context) => checkEmptyFrame(context, 0, 'so it blinks each time it starts again'),
};

const emptyLastFrame: Rule = {
  id: 'last-frame-empty',
  level: 'info',
  title: 'The last frame is empty',
  why: 'Fine for something that fades out. If it repeats it blinks, and a player that stops on the last frame shows nothing.',
  ask: 'If it repeats: make the last frame lead into the first one.',
  check: (context) => checkEmptyFrame(context, context.analysis.movie.frames - 1, 'so it blinks each time it ends'),
};

const hiddenSprite: Rule = {
  id: 'sprite-never-visible',
  level: 'warning',
  title: 'A sprite is never visible',
  why: 'It is transparent, has no size or stays outside the canvas in every frame, but it is still loaded and checked for each frame.',
  ask: 'Remove these layers.',
  check: ({ analysis }) => {
    const found = analysis.sprites.filter(
      ({ visibleFrames, picture, hasShapes, sprite }) =>
        visibleFrames === 0 && (picture !== undefined || hasShapes || sprite.imageKey === ''),
    );
    if (found.length === 0 || found.length === analysis.sprites.length) return null;
    const isOnlyHidden = (picture: PictureUse): boolean => picture.sprites.every((i) => analysis.sprites[i]?.visibleFrames === 0);
    const wasted = new Set(found.flatMap(({ picture }) => (picture && isOnlyHidden(picture) ? [picture] : [])));
    const bytes = [...wasted].reduce((sum, { decodedBytes }) => sum + decodedBytes, 0);
    return {
      message: `${plural(found.length, 'sprite')} never visible${bytes > 0 ? `, ${formatBytes(bytes)} of memory only for them` : ''}`,
      items: found.map(({ index, sprite }) => `sprite ${index} "${label(sprite.imageKey)}"`),
      sprites: found.map(({ index }) => index),
      level: levelOfWaste(bytes),
    };
  },
};

const fileSizeBudget: Rule = {
  id: 'file-size-budget',
  level: 'warning',
  title: 'The file is too large',
  why: 'It has to be downloaded before the first frame can be shown.',
  ask: 'Fewer or smaller pictures, a shorter sound, or sound at a lower bit rate.',
  check: ({ fileBytes, budgets }) =>
    fileBytes > budgets.maxFileSize ? { message: `${formatBytes(fileBytes)}, the budget is ${formatBytes(budgets.maxFileSize)}` } : null,
};

const drawnSpritesBudget: Rule = {
  id: 'drawn-sprites-budget',
  level: 'warning',
  title: 'Too many sprites in one frame',
  why: 'Each sprite is a separate drawing step in every frame. On a weak phone frames are dropped at this point.',
  ask: 'Join layers that move together.',
  check: ({ analysis, budgets }) => {
    const peak = analysis.drawnPerFrame.reduce((most, count) => Math.max(most, count), 0);
    if (peak <= budgets.maxDrawnSprites) return null;
    return { message: `${peak} sprites in frame ${analysis.drawnPerFrame.indexOf(peak)}, the budget is ${budgets.maxDrawnSprites}` };
  },
};

export const MOVIE_RULES: readonly Rule[] = [
  noCanvas,
  nothingToPlay,
  noFps,
  fpsRange,
  fpsDivisor,
  framesShort,
  framesLong,
  emptyFirstFrame,
  emptyLastFrame,
  hiddenSprite,
  fileSizeBudget,
  drawnSpritesBudget,
];
