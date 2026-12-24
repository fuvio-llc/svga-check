import type { PictureUse } from '../analysis.js';
import { formatBytes, formatNumber, label, plural } from '../format.js';
import { isMatte, MATTE_SUFFIX, VECTOR_SUFFIX, type Sprite } from '../movie.js';
import { SOURCES } from '../sources.js';
import type { Hit, Level, Rule, RuleContext } from './rule.js';

/** Waste below this is only worth a note. */
const SMALL_WASTE_BYTES = 64 * 1024;

export const levelOfWaste = (bytes: number): Level => (bytes < SMALL_WASTE_BYTES ? 'info' : 'warning');

const wouldDraw = (sprite: Sprite): boolean =>
  sprite.frames.some((frame) => frame.alpha > 0 && frame.layout.width > 0 && frame.layout.height > 0);

const describe = ({ key, info, decodedBytes }: PictureUse): string =>
  `"${label(key)}" ${info.width} x ${info.height}, ${formatBytes(decodedBytes)} in memory`;

const byWeight = (a: PictureUse, b: PictureUse): number => b.decodedBytes - a.decodedBytes;

function reportPictures(found: PictureUse[], message: string, level: Level = 'warning'): Hit | null {
  if (found.length === 0) return null;
  found.sort(byWeight);
  return { message, items: found.map(describe), pictures: found.map(({ key }) => key), level };
}

const totalMemory = (pictures: readonly PictureUse[]): number =>
  pictures.reduce((sum, { decodedBytes }) => sum + decodedBytes, 0);

const missingPicture: Rule = {
  id: 'missing-picture',
  level: 'error',
  title: 'A sprite uses a picture that is not in the file',
  why: 'The players skip it without an error, so a part of the animation is simply not there.',
  ask: 'Export again with every picture included, or remove the empty layer.',
  check: ({ analysis }) => {
    const found = analysis.sprites.filter(
      ({ sprite, hasAsset, hasShapes }) =>
        !hasAsset && !hasShapes && sprite.imageKey !== '' && !sprite.imageKey.endsWith(VECTOR_SUFFIX) && wouldDraw(sprite),
    );
    if (found.length === 0) return null;
    const keys = [...new Set(found.map(({ sprite }) => sprite.imageKey))];
    return {
      message: `${plural(found.length, 'sprite')} without a picture`,
      items: keys.map((key) => `"${label(key)}"`),
      sprites: found.map(({ index }) => index),
    };
  },
};

const unreadablePicture: Rule = {
  id: 'picture-unreadable',
  level: 'error',
  title: 'A picture is damaged or not a picture',
  why: 'It cannot be decoded, or only a part of it. Some players then draw nothing for it; SVGAPlayer-Web-Lite rejects the whole file.',
  ask: 'Export the picture again, as PNG.',
  sources: [SOURCES.webLiteAudio],
  check: ({ analysis }) => {
    const soundKeys = new Set(analysis.movie.audios.map(({ key }) => key));
    const found: string[] = [];
    for (const [key, info] of analysis.assets) {
      if (info.kind === 'audio' || soundKeys.has(key)) continue;
      if (info.kind === 'unknown') found.push(key);
      else if (info.truncated || info.width === 0 || info.height === 0) found.push(key);
    }
    if (found.length === 0) return null;
    const isUsed = analysis.sprites.some(({ sprite }) => found.includes(sprite.imageKey.replace(MATTE_SUFFIX, '')));
    return {
      message: `${plural(found.length, 'picture')} cannot be read`,
      items: found.map((key) => `"${label(key)}" ${formatBytes(analysis.movie.assets.get(key)?.length ?? 0)}`),
      pictures: found,
      level: isUsed ? 'error' : 'warning',
    };
  },
};

const unusedPicture: Rule = {
  id: 'picture-unused',
  level: 'warning',
  title: 'A picture is in the file, but no sprite uses it',
  why: 'It is downloaded, and most players decode it into memory as well, for nothing.',
  ask: 'Remove the unused pictures, unless your app fills them in by name.',
  check: ({ analysis }) => {
    const found = [...analysis.pictures.values()].filter(({ sprites }) => sprites.length === 0);
    const memory = totalMemory(found);
    return reportPictures(found, `${plural(found.length, 'picture')} never used, ${formatBytes(memory)} in memory`, levelOfWaste(memory));
  },
};

const oversizedPicture: Rule = {
  id: 'picture-oversized',
  level: 'warning',
  title: 'A picture is much larger than it is ever drawn',
  why: 'Memory follows the size of the picture, not the size on screen. The extra pixels are never seen.',
  ask: 'Export these pictures close to the size at which they are drawn.',
  check: ({ analysis, budgets }) => {
    const found = [...analysis.pictures.values()]
      .filter((picture) => wasteOf(picture, budgets.maxOversize) >= SMALL_WASTE_BYTES)
      .sort((a, b) => wasteOf(b, budgets.maxOversize) - wasteOf(a, budgets.maxOversize));
    if (found.length === 0) return null;
    const waste = found.reduce((sum, picture) => sum + wasteOf(picture, budgets.maxOversize), 0);
    return {
      message: `${plural(found.length, 'picture')} more than ${formatNumber(budgets.maxOversize)}x too large, about ${formatBytes(waste)} of memory to save`,
      items: found.map((picture) => `${describe(picture)}, drawn at ${Math.ceil(picture.drawnWidth)} x ${Math.ceil(picture.drawnHeight)} at most`),
      pictures: found.map(({ key }) => key),
    };
  },
};

/** Memory that would be saved if the picture were only `factor` times as large as it is drawn. */
function wasteOf({ info, decodedBytes, drawnWidth, drawnHeight }: PictureUse, factor: number): number {
  if (drawnWidth <= 0 || drawnHeight <= 0) return 0;
  const oversize = Math.min(info.width / drawnWidth, info.height / drawnHeight);
  return oversize > factor ? Math.round(decodedBytes * (1 - (factor / oversize) ** 2)) : 0;
}

const duplicatedPicture: Rule = {
  id: 'picture-duplicated',
  level: 'warning',
  title: 'The same picture is stored more than once',
  why: 'Each copy is downloaded and decoded separately. Sprites can share one picture.',
  ask: 'Use one picture for all layers that show the same thing.',
  check: ({ analysis }) => {
    const groups = groupByContent([...analysis.pictures.values()]).filter((group) => group.length > 1);
    if (groups.length === 0) return null;
    const copies = groups.flatMap((group) => group.slice(1));
    return {
      message: `${plural(copies.length, 'extra copy', 'extra copies')}, ${formatBytes(totalMemory(copies))} of memory to save`,
      items: groups.map((group) => group.map(({ key }) => `"${label(key)}"`).join(' = ')),
      pictures: copies.map(({ key }) => key),
      level: levelOfWaste(totalMemory(copies)),
    };
  },
};

function groupByContent(pictures: readonly PictureUse[]): PictureUse[][] {
  const groups = new Map<string, PictureUse[]>();
  for (const picture of pictures) {
    const id = `${picture.bytes.length}:${hash(picture.bytes)}`;
    const group = groups.get(id);
    if (!group) groups.set(id, [picture]);
    else if (isSame(group[0]!.bytes, picture.bytes)) group.push(picture);
  }
  return [...groups.values()];
}

/** FNV-1a. Only used to find candidates; the bytes are compared afterwards. */
function hash(bytes: Uint8Array): number {
  let value = 0x811c9dc5;
  for (const byte of bytes) value = Math.imul(value ^ byte, 0x01000193);
  return value >>> 0;
}

function isSame(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

const pictureSide: Rule = {
  id: 'picture-side',
  level: 'warning',
  title: 'A picture is longer than phones are sure to accept',
  why: 'OpenGL ES 3.0 only guarantees textures of up to 2048 pixels. Beyond that it depends on the phone whether the picture is drawn.',
  ask: 'Keep the longest side of each picture within the limit, or split it.',
  sources: [SOURCES.textureSize],
  check: ({ analysis, budgets }) => {
    const found = [...analysis.pictures.values()].filter(({ info }) => Math.max(info.width, info.height) > budgets.maxPictureSide);
    return reportPictures(found, `${plural(found.length, 'picture')} over ${budgets.maxPictureSide} pixels`);
  },
};

const memoryBudget: Rule = {
  id: 'memory-budget',
  level: 'error',
  title: 'The pictures need too much memory',
  why: 'A picture takes width x height x 4 bytes once it is decoded, however small the file is. Too much of it and the app stutters or is closed by the system.',
  ask: 'Fewer or smaller pictures. The heaviest ones are listed first.',
  check: ({ analysis, budgets }) => {
    if (analysis.decodedBytes <= budgets.maxMemory) return null;
    const heaviest = [...analysis.pictures.values()].sort(byWeight).slice(0, 5);
    return {
      message: `${formatBytes(analysis.decodedBytes)} when decoded, the budget is ${formatBytes(budgets.maxMemory)}`,
      items: heaviest.map(describe),
      pictures: heaviest.map(({ key }) => key),
    };
  },
};

/** Formats that SVGAPlayer-Web recognises by the first bytes: PNG, and JPEG files that start with FF D8 FF DB. */
function isKnownToWebPlayer({ info, bytes }: PictureUse): boolean {
  return info.format === 'png' || (info.format === 'jpeg' && bytes[3] === 0xdb);
}

const pictureFormat: Rule = {
  id: 'picture-format',
  level: 'warning',
  title: 'A picture is in a format that not every player loads',
  why: 'SVGAPlayer-Web only recognises PNG and some JPEG files; it never shows the others. The other players hand the data to the decoder of the system.',
  ask: 'Use PNG if the file has to play everywhere.',
  players: ['SVGAPlayer-Web'],
  sources: [SOURCES.webPictureType],
  check: ({ analysis }) => {
    const found = [...analysis.pictures.values()].filter((picture) => !isKnownToWebPlayer(picture));
    if (found.length === 0) return null;
    return {
      message: `${plural(found.length, 'picture')} in another format than PNG`,
      items: found.map(({ key, info }) => `"${label(key)}" ${info.format}`),
      pictures: found.map(({ key }) => key),
    };
  },
};

/** What NSString's stringByDeletingPathExtension leaves of the key. */
function iosKey(sprite: Sprite): string {
  return isMatte(sprite) ? sprite.imageKey : sprite.imageKey.replace(/(?<=[^/])\.[^./\s]+$/, '');
}

const dottedKey: Rule = {
  id: 'picture-key-dot',
  level: 'error',
  title: 'A picture name contains a dot',
  why: 'The iOS player cuts the name at the last dot before it looks the picture up, does not find it and draws nothing.',
  ask: 'Rename the layers or pictures without dots.',
  players: ['iOS'],
  sources: [SOURCES.iosPictureKey],
  check: ({ analysis }: RuleContext) => {
    if (analysis.movie.container === '1.x') return null; // there the stored names are cut in the same way
    const found = analysis.sprites.filter(({ sprite, picture }) => picture && iosKey(sprite) !== sprite.imageKey);
    if (found.length === 0) return null;
    return {
      message: `${plural(found.length, 'sprite')} without a picture on iOS`,
      items: [...new Set(found.map(({ sprite }) => `"${label(sprite.imageKey)}"`))],
      sprites: found.map(({ index }) => index),
    };
  },
};

export const PICTURE_RULES: readonly Rule[] = [
  missingPicture,
  unreadablePicture,
  memoryBudget,
  oversizedPicture,
  duplicatedPicture,
  unusedPicture,
  pictureSide,
  pictureFormat,
  dottedKey,
];
