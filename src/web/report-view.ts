import type { Analysis, SpriteUse } from '../core/analysis.js';
import { phoneScreens, type Facts } from '../core/facts.js';
import { formatBytes, formatNumber, label, plural } from '../core/format.js';
import type { Finding, Report } from '../core/inspect.js';
import type { Level } from '../core/rules/rule.js';
import { element } from './dom.js';

const LEVEL_NAMES: Readonly<Record<Level, string>> = { error: 'Error', warning: 'Warning', info: 'Note' };
const SPRITES_PER_PAGE = 200;

/** What a row does with the sprites it stands for. */
export interface SpriteActions {
  /** Outline them while the pointer or the focus is there; an empty list ends it. */
  readonly preview: (sprites: readonly number[]) => void;
  /** Keep the outline and go to a frame where the sprite is visible. */
  readonly pin: (sprites: readonly number[]) => void;
}

export function describeVerdict({ findings, facts }: Report): string {
  const count = (level: Level): number => findings.filter((finding) => finding.level === level).length;
  const [errors, warnings] = [count('error'), count('warning')];
  if (errors + warnings === 0) return facts ? 'No problems found' : 'Nothing could be read';
  const parts = [errors > 0 && plural(errors, 'error'), warnings > 0 && plural(warnings, 'warning')];
  return parts.filter(Boolean).join(', ');
}

export function buildFindings(findings: readonly Finding[], actions: SpriteActions): HTMLElement[] {
  return findings.map((finding) => {
    const row = element(
      'li',
      { class: `finding ${finding.level}` },
      element('h3', {}, element('span', { class: 'level' }, LEVEL_NAMES[finding.level]), ` ${finding.title}`),
      element('p', { class: 'message' }, finding.message.charAt(0).toUpperCase() + finding.message.slice(1)),
      element('p', {}, finding.ask),
      buildDetails(finding),
    );
    if (finding.sprites.length > 0) previewOnHover(row, finding.sprites, actions);
    return row;
  });
}

function buildDetails({ why, items, players, sources, rule }: Finding): HTMLElement {
  return element(
    'details',
    {},
    element('summary', {}, 'Why, and where'),
    element('p', {}, why),
    players.length > 0 && element('p', {}, `Players concerned: ${players.join(', ')}.`),
    items.length > 0 && element('ul', { class: 'items' }, ...items.map((item) => element('li', {}, item))),
    sources.length > 0 &&
      element(
        'p',
        {},
        'Based on ',
        ...sources.flatMap((url, i) => [i > 0 && ', ', element('a', { href: url, rel: 'noreferrer', target: '_blank' }, nameOfSource(url))]),
        '.',
      ),
    element('p', { class: 'rule' }, `Rule: ${rule}`),
  );
}

/** ".../SVGAPlayer-iOS/blob/<commit>/Source/SVGAPlayer.m#L115" becomes "SVGAPlayer.m, line 115". */
function nameOfSource(url: string): string {
  const { pathname, hash } = new URL(url);
  const file = pathname.slice(pathname.lastIndexOf('/') + 1);
  return hash ? `${file}, line ${hash.slice(2)}` : file;
}

function previewOnHover(row: HTMLElement, sprites: readonly number[], { preview }: SpriteActions): void {
  row.addEventListener('pointerenter', () => preview(sprites));
  row.addEventListener('pointerleave', () => preview([]));
}

export function buildFacts(facts: Facts): HTMLElement[] {
  const screens = phoneScreens(facts.decodedBytes);
  const used = facts.pictures.length > 0 ? ` in ${plural(facts.pictures.length, 'picture')}` : '';
  const rows: [string, string][] = [
    ['Canvas', `${formatNumber(facts.width)} x ${formatNumber(facts.height)}`],
    ['Length', `${formatNumber(facts.seconds, 2)} s, ${plural(facts.frames, 'frame')} at ${facts.fps} per second`],
    ['File', formatBytes(facts.fileBytes)],
    ['Memory', `${formatBytes(facts.decodedBytes)}${used}${screens >= 1 ? `, as much as ${formatNumber(screens)} full phone screens` : ''}`],
    ['Sprites', `${facts.sprites}, at most ${facts.busiestFrame.sprites} at once (frame ${facts.busiestFrame.frame})`],
    ['Sound', facts.audio.length === 0 ? 'none' : facts.audio.map(({ startFrame, endFrame, bytes }) => `frames ${startFrame} to ${endFrame}, ${formatBytes(bytes)}`).join('; ')],
    ['Masks', facts.mattes.cutSprites === 0 ? 'none' : `${plural(facts.mattes.cutSprites, 'sprite')} cut by ${plural(facts.mattes.layers, 'matte')}`],
    ['Vector shapes', facts.spritesWithShapes === 0 ? 'none' : `in ${plural(facts.spritesWithShapes, 'sprite')}`],
    ['Format', `SVGA ${label(facts.version) || facts.container}`],
  ];
  return rows.flatMap(([name, value]) => [element('dt', {}, name), element('dd', {}, value)]);
}

/** The sprite list, heaviest picture first. */
export function fillSprites(list: HTMLElement, { sprites, movie }: Analysis, actions: SpriteActions): void {
  const weight = ({ picture }: SpriteUse): number => picture?.decodedBytes ?? 0;
  const sorted = [...sprites].sort((a, b) => weight(b) - weight(a) || a.index - b.index);
  const showMore = (from: number): void => {
    list.append(...sorted.slice(from, from + SPRITES_PER_PAGE).map((use) => buildSprite(use, movie.frames, actions)));
    const left = sorted.length - from - SPRITES_PER_PAGE;
    if (left <= 0) return;
    const button = element('button', { type: 'button', class: 'more' }, `Show ${Math.min(left, SPRITES_PER_PAGE)} more of ${left}`);
    const item = element('li', {}, button);
    button.addEventListener('click', () => {
      item.remove();
      showMore(from + SPRITES_PER_PAGE);
    });
    list.append(item);
  };
  list.replaceChildren();
  showMore(0);
}

function buildSprite(use: SpriteUse, frames: number, actions: SpriteActions): HTMLElement {
  const { index, sprite, picture, visibleFrames, firstVisibleFrame, lastVisibleFrame, hasAsset, hasShapes } = use;
  const contents = picture
    ? `${picture.info.width} x ${picture.info.height}${picture.sprites.length > 1 ? `, shared by ${picture.sprites.length}` : ''}`
    : hasShapes ? 'vector shapes' : hasAsset ? 'picture cannot be read' : 'picture is missing';
  const isDrawable = picture !== undefined || hasShapes;
  const when = !isDrawable ? '' : visibleFrames === 0 ? 'never visible' : `${plural(visibleFrames, 'frame')} from ${firstVisibleFrame}`;
  const life = element('span', { class: 'life', 'aria-hidden': 'true' }, element('span'));
  const bar = life.firstElementChild as HTMLElement;
  bar.hidden = visibleFrames === 0;
  bar.style.marginLeft = `${(firstVisibleFrame / frames) * 100}%`;
  bar.style.width = `${((lastVisibleFrame - firstVisibleFrame + 1) / frames) * 100}%`;
  const button = element(
    'button',
    { type: 'button', 'aria-pressed': 'false', 'data-sprite': String(index) },
    element('span', { class: 'name' }, label(sprite.imageKey) || `sprite ${index}`),
    element('span', { class: 'memory' }, picture ? formatBytes(picture.decodedBytes) : ''),
    element('span', { class: 'contents' }, contents),
    element('span', { class: 'when' }, when),
    life,
  );
  button.addEventListener('pointerenter', () => actions.preview([index]));
  button.addEventListener('pointerleave', () => actions.preview([]));
  button.addEventListener('focus', () => actions.preview([index]));
  button.addEventListener('blur', () => actions.preview([]));
  button.addEventListener('click', () => actions.pin([index]));
  return element('li', {}, button);
}

/** Plain text to paste into a chat with the designer. */
export function writeMessage(file: string, report: Report): string {
  const { facts, findings } = report;
  const lines = [file];
  if (facts) {
    lines.push(
      `${formatNumber(facts.width)} x ${formatNumber(facts.height)}, ${formatNumber(facts.seconds)} s, ` +
        `file ${formatBytes(facts.fileBytes)}, pictures in memory ${formatBytes(facts.decodedBytes)}`,
    );
  }
  for (const { level, title, message, ask, items } of findings) {
    if (level === 'info') continue;
    lines.push('', `${LEVEL_NAMES[level]}: ${title}`, message, ...items.slice(0, 5).map((item) => `- ${item}`), ask);
  }
  return lines.join('\n');
}
