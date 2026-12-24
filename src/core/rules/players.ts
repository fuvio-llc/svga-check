/** Features of a file that the common players draw differently, or not at all. */
import type { SpriteUse } from '../analysis.js';
import { formatNumber, label, plural } from '../format.js';
import { isMatte, type Frame } from '../movie.js';
import { findPathProblems } from '../path.js';
import { SOURCES } from '../sources.js';
import type { Hit, Rule, RuleContext } from './rule.js';

/** Differences below this many canvas pixels cannot be seen. */
const VISIBLE_DIFFERENCE = 1.5;

const nameOf = ({ index, sprite }: SpriteUse): string => `sprite ${index} "${label(sprite.imageKey)}"`;

function reportSprites(found: readonly SpriteUse[], message: string, detail: (use: SpriteUse) => string = () => ''): Hit | null {
  if (found.length === 0) return null;
  return { message, items: found.map((use) => nameOf(use) + detail(use)), sprites: found.map(({ index }) => index) };
}

const isVisible = (frame: Frame): boolean => frame.alpha > 0 && frame.layout.width > 0 && frame.layout.height > 0;

const oldFormat: Rule = {
  id: 'format-1x',
  level: 'warning',
  title: 'The file uses the old 1.x format',
  why: 'SVGAPlayer-Web-Lite and flutter_svga only read 2.x and fail on it.',
  ask: 'Export as SVGA 2.0.',
  players: ['SVGAPlayer-Web-Lite', 'flutter_svga'],
  sources: [SOURCES.webLiteVersion, SOURCES.flutterVersion],
  check: ({ analysis: { movie } }) =>
    movie.container === '1.x' ? { message: movie.version ? `version ${label(movie.version)}` : 'a zip archive' } : null,
};

const matteSupport: Rule = {
  id: 'matte-support',
  level: 'warning',
  title: 'Masks (mattes) are not drawn by every player',
  why: 'SVGAPlayer-Web-Lite and flutter_svga ignore mattes and show the whole layer that should be cut. SVGAPlayer-Web cuts everything drawn so far, not only that layer.',
  ask: 'If one of these players matters to you: cut the pictures themselves, or use a clip path in place of a matte.',
  players: ['SVGAPlayer-Web', 'SVGAPlayer-Web-Lite', 'flutter_svga'],
  sources: [SOURCES.flutterMatte, SOURCES.webMatte, SOURCES.webLitePlacement],
  check: ({ analysis }) => {
    const found = analysis.sprites.filter(({ sprite }) => sprite.matteKey !== '');
    return reportSprites(found, `${plural(found.length, 'sprite')} cut by a matte`, ({ sprite }) => ` by "${label(sprite.matteKey)}"`);
  },
};

const matteMissing: Rule = {
  id: 'matte-missing',
  level: 'error',
  title: 'A sprite is cut by a mask that is not there',
  why: 'The mask layer has to exist and to come before the sprites it cuts. Without it iOS does not draw the sprite, SVGAPlayer-Web stops with an error and Android draws it uncut.',
  ask: 'Export again with the mask layer included.',
  players: ['iOS', 'Android', 'SVGAPlayer-Web'],
  sources: [SOURCES.formatMatte, SOURCES.iosMatte, SOURCES.androidMatte, SOURCES.webMatte],
  check: ({ analysis }) => {
    const mattes = new Set<string>();
    const found: SpriteUse[] = [];
    for (const use of analysis.sprites) {
      if (isMatte(use.sprite)) mattes.add(use.sprite.imageKey);
      else if (use.sprite.matteKey !== '' && !mattes.has(use.sprite.matteKey)) found.push(use);
    }
    return reportSprites(found, `${plural(found.length, 'sprite')} without the mask`, ({ sprite }) => ` needs "${label(sprite.matteKey)}"`);
  },
};

const matteOrder: Rule = {
  id: 'matte-order',
  level: 'warning',
  title: 'The mask layers do not come first',
  why: 'Android and SVGAPlayer-Web only look at the first sprite to decide whether a file has masks. Here it is not a mask, so they draw the masks as normal pictures.',
  ask: 'Put the mask layers at the bottom of the layer list, before everything else.',
  players: ['Android', 'SVGAPlayer-Web'],
  sources: [SOURCES.androidMatte, SOURCES.webMatteOrder],
  check: ({ analysis: { sprites } }) => {
    const first = sprites.findIndex(({ sprite }) => isMatte(sprite));
    return first > 0 ? { message: `the first mask is sprite ${first}`, sprites: [first] } : null;
  },
};

const pathSyntax: Rule = {
  id: 'path-syntax',
  level: 'warning',
  title: 'A path uses commands that players skip',
  why: 'The players read paths with small readers of their own. Arcs (A) and T are drawn by none of them, smooth curves (S) not by Android and iOS, H and V in capitals go wrong on Android, and several points after one letter lose all but the first.',
  ask: 'Convert the shapes to plain curves: only M, L, C, Q and Z, one letter for each point.',
  players: ['Android', 'iOS', 'SVGAPlayer-Web', 'SVGAPlayer-Web-Lite', 'flutter_svga'],
  sources: [SOURCES.androidPath, SOURCES.iosPath, SOURCES.webPath, SOURCES.webLitePath, SOURCES.flutterPath],
  check: ({ analysis }) => {
    const problems = new Map<SpriteUse, string>();
    for (const use of analysis.sprites) {
      const problem = describePathProblems(use);
      if (problem) problems.set(use, problem);
    }
    const message = `${plural(problems.size, 'sprite')} with paths that may be drawn wrong`;
    return reportSprites([...problems.keys()], message, (use) => `: ${problems.get(use) ?? ''}`);
  },
};

function describePathProblems({ sprite }: SpriteUse): string {
  const paths = new Set<string>();
  for (const { clipPath, shapes } of sprite.frames) {
    if (clipPath) paths.add(clipPath);
    for (const { geometry } of shapes) if (geometry.type === 'path') paths.add(geometry.d);
  }
  const commands = new Set<string>();
  let repeated = false;
  for (const path of paths) {
    const problems = findPathProblems(path);
    problems.commands.forEach((command) => commands.add(command));
    repeated ||= problems.repeatedArguments;
  }
  const parts = commands.size > 0 ? [`commands ${[...commands].sort().join(' ')}`] : [];
  if (repeated) parts.push('several points after one letter');
  return parts.join(', ');
}

const layoutOffset: Rule = {
  id: 'layout-offset',
  level: 'warning',
  title: 'A sprite is placed by its layout, which only iOS follows',
  why: 'iOS adds the x and y of the layout to the position. The other players ignore them, so the sprite sits in another place.',
  ask: 'Export again with the position in the transform. Exporters normally write a layout that starts at 0, 0.',
  players: ['iOS', 'Android', 'SVGAPlayer-Web', 'SVGAPlayer-Web-Lite', 'flutter_svga'],
  sources: [SOURCES.iosPlacement, SOURCES.androidPlacement, SOURCES.webLitePlacement, SOURCES.flutterPlacement],
  check: ({ analysis }) => {
    const found = analysis.sprites.filter(({ sprite }) =>
      sprite.frames.some((frame) => isVisible(frame) && Math.hypot(frame.layout.x, frame.layout.y) > VISIBLE_DIFFERENCE),
    );
    return reportSprites(found, `${plural(found.length, 'sprite')} placed differently`);
  },
};

/** Empty stripe, in canvas pixels, that appears when the picture is fitted into its box and not stretched. */
function fittingGap({ picture }: SpriteUse, { layout, transform }: Frame): number {
  if (!picture || picture.info.width === 0 || picture.info.height === 0) return 0;
  const { width, height } = picture.info;
  const fit = Math.min(layout.width / width, layout.height / height);
  const scale = transform ? Math.max(Math.hypot(transform.a, transform.b), Math.hypot(transform.c, transform.d)) : 1;
  return Math.max(layout.width - width * fit, layout.height - height * fit) * scale;
}

const pictureRatio: Rule = {
  id: 'picture-ratio',
  level: 'warning',
  title: 'A picture is stretched, but not on iOS',
  why: 'The picture and its box have different proportions. iOS keeps the proportions and leaves a gap, the other players stretch the picture to fill the box.',
  ask: 'Export the picture with the proportions of its layer.',
  players: ['iOS'],
  sources: [SOURCES.iosAspect, SOURCES.androidPlacement],
  check: ({ analysis }) => {
    const found = analysis.sprites.filter((use) =>
      use.sprite.frames.some((frame) => isVisible(frame) && fittingGap(use, frame) > VISIBLE_DIFFERENCE),
    );
    return reportSprites(found, `${plural(found.length, 'sprite')} with other proportions than the picture`);
  },
};

const pictureScaled: Rule = {
  id: 'picture-scaled',
  level: 'info',
  title: 'SVGAPlayer-Web draws some pictures at another size',
  why: 'That player draws each picture in its own size and ignores the size in the layout. The others scale it. Making pictures smaller to save memory is good practice, but shows there.',
  ask: 'Only if you use SVGAPlayer-Web: ask for pictures in the exact size of their layers.',
  players: ['SVGAPlayer-Web'],
  sources: [SOURCES.webPictureSize],
  check: ({ analysis }) => {
    const found = analysis.sprites.filter(({ sprite, picture }) =>
      sprite.frames.some(
        (frame) =>
          picture !== undefined &&
          isVisible(frame) &&
          Math.max(Math.abs(picture.info.width - frame.layout.width), Math.abs(picture.info.height - frame.layout.height)) >
            VISIBLE_DIFFERENCE,
      ),
    );
    return reportSprites(found, `${plural(found.length, 'sprite')} with a picture that is not the size of its box`);
  },
};

const zeroScale: Rule = {
  id: 'zero-scale',
  level: 'warning',
  title: 'A turned or flattened sprite looks different per player',
  why: 'At a quarter turn, or squeezed flat, a scale value is exactly zero. SVGAPlayer-Web reads zero as 1, and so does Android when the file leaves the zero out. For these frames the sprite is skewed or jumps.',
  ask: 'Avoid the exact quarter turn or zero width: 89.9 degrees or 0.1 percent looks the same.',
  players: ['SVGAPlayer-Web', 'Android'],
  sources: [SOURCES.webScale, SOURCES.androidScale],
  check: ({ analysis }) => {
    const firstFrame = new Map<SpriteUse, number>();
    for (const use of analysis.sprites) {
      const at = use.sprite.frames.findIndex(hasZeroScale);
      if (at >= 0) firstFrame.set(use, at);
    }
    const message = `${plural(firstFrame.size, 'sprite')} with a scale of exactly zero`;
    return reportSprites([...firstFrame.keys()], message, (use) => ` from frame ${formatNumber(firstFrame.get(use) ?? 0)}`);
  },
};

function hasZeroScale(frame: Frame): boolean {
  return isVisible(frame) && frame.transform !== null && (frame.transform.a === 0 || frame.transform.d === 0);
}

const emptyKey: Rule = {
  id: 'sprite-key-empty',
  level: 'warning',
  title: 'A sprite has no name',
  why: 'flutter_svga skips every sprite without an image key, also when it draws shapes and needs no picture.',
  ask: 'Export again with a current exporter, or give the layer a name.',
  players: ['flutter_svga'],
  sources: [SOURCES.flutterEmptyKey],
  check: ({ analysis }: RuleContext) => {
    const found = analysis.sprites.filter(({ sprite, visibleFrames }) => sprite.imageKey === '' && visibleFrames > 0);
    return reportSprites(found, `${plural(found.length, 'visible sprite')} without an image key`);
  },
};

export const PLAYER_RULES: readonly Rule[] = [
  oldFormat,
  matteMissing,
  matteOrder,
  matteSupport,
  pathSyntax,
  layoutOffset,
  pictureRatio,
  zeroScale,
  emptyKey,
  pictureScaled,
];
