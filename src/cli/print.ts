import { phoneScreens, type Facts } from '../core/facts.js';
import { formatBytes, formatNumber, label, plural } from '../core/format.js';
import type { Finding, Report } from '../core/inspect.js';
import { ALL_RULES } from '../core/rules/index.js';
import type { Level } from '../core/rules/rule.js';

export interface FileReport extends Report {
  readonly file: string;
}

const MOST_ITEMS = 5;
const LINE_WIDTH = 100;
const INDENT = ' '.repeat(11);

const CODES = { bold: 1, dim: 2, red: 31, green: 32, yellow: 33, cyan: 36 } as const;
type Style = keyof typeof CODES;

export type Paint = (style: Style, text: string) => string;

export function createPaint(isColored: boolean): Paint {
  return (style, text) => (isColored ? `\u001b[${CODES[style]}m${text}\u001b[0m` : text);
}

const LEVEL_STYLES: Readonly<Record<Level, Style>> = { error: 'red', warning: 'yellow', info: 'cyan' };

export function printReport(report: FileReport, paint: Paint, withNotes: boolean): string {
  const lines = [`${paint('bold', printable(report.file))}  ${verdict(report, paint)}`];
  if (report.facts) lines.push(...describeFacts(report.facts, report).map((line) => `  ${paint('dim', line)}`));
  for (const finding of report.findings) {
    if (finding.level === 'info' && !withNotes) continue;
    lines.push('', ...printFinding(finding, paint));
  }
  return lines.join('\n');
}

function verdict({ verdict: value }: Report, paint: Paint): string {
  if (value === 'error') return paint('red', 'has errors');
  return value === 'warning' ? paint('yellow', 'has warnings') : paint('green', 'ok');
}

function describeFacts(facts: Facts, { budgets, preset }: Report): string[] {
  const contents = [
    plural(facts.sprites, 'sprite'),
    `at most ${facts.busiestFrame.sprites} drawn at once`,
    plural(facts.pictures.length, 'picture'),
  ];
  if (facts.audio.length > 0) contents.push(plural(facts.audio.length, 'sound'));
  const size = `${formatNumber(facts.width)} x ${formatNumber(facts.height)}`;
  const length = `${plural(facts.frames, 'frame')} (${formatNumber(facts.seconds)} s)`;
  const screens = phoneScreens(facts.decodedBytes);
  const comparison = screens >= 1 ? ` (${formatNumber(screens)} full phone screens)` : '';
  return [
    `${size}, ${facts.fps} fps, ${length}, SVGA ${label(facts.version) || facts.container}`,
    contents.join(', '),
    `file ${formatBytes(facts.fileBytes)}, pictures in memory ${formatBytes(facts.decodedBytes)}${comparison}, ` +
      `budget ${formatBytes(budgets.maxMemory)} (preset ${preset})`,
  ];
}

function printFinding({ level, rule, title, message, why, ask, items }: Finding, paint: Paint): string[] {
  const shown = items.slice(0, MOST_ITEMS).map((item) => `${INDENT}- ${item}`);
  if (items.length > MOST_ITEMS) shown.push(`${INDENT}- and ${items.length - MOST_ITEMS} more`);
  return [
    `  ${paint(LEVEL_STYLES[level], level.padEnd(7))}  ${title} ${paint('dim', `(${rule})`)}`,
    `${INDENT}${paint('bold', message)}`,
    ...shown,
    ...wrap(`Why: ${why}`).map((line) => paint('dim', line)),
    ...wrap(`Ask: ${ask}`),
  ];
}

function wrap(text: string): string[] {
  const lines: string[] = [];
  let line = INDENT;
  for (const word of text.split(' ')) {
    if (line.length + word.length + 1 > LINE_WIDTH && line !== INDENT) {
      lines.push(line);
      line = `${INDENT}     `;
    }
    line += line.endsWith(' ') ? word : ` ${word}`;
  }
  return [...lines, line];
}

export function printSummary(reports: readonly Report[], paint: Paint): string {
  const count = (verdictName: Report['verdict']): number => reports.filter(({ verdict: value }) => value === verdictName).length;
  const parts = [
    paint(count('error') > 0 ? 'red' : 'dim', `${count('error')} with errors`),
    paint(count('warning') > 0 ? 'yellow' : 'dim', `${count('warning')} with warnings`),
    paint('dim', `${count('ok')} ok`),
  ];
  return `${plural(reports.length, 'file')}: ${parts.join(', ')}`;
}

export function printRules(paint: Paint): string {
  return ALL_RULES.map(
    ({ id, level, title }) => `${paint(LEVEL_STYLES[level], level.padEnd(7))}  ${id.padEnd(22)} ${title}`,
  ).join('\n');
}

/** File names come from outside as well: no control characters in the terminal, but no shortening either. */
function printable(path: string): string {
  return path.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '?');
}
