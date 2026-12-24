import { formatBytes, formatNumber, plural } from '../core/format.js';
import type { Finding, Report } from '../core/inspect.js';
import type { Level } from '../core/rules/rule.js';

export interface FileReport extends Report {
  readonly file: string;
}

const MOST_ITEMS = 5;
const MOST_DETAILED_FILES = 30;
const LEVEL_NAMES: Readonly<Record<Level, string>> = { error: 'Error', warning: 'Warning', info: 'Note' };
const VERDICTS = { error: '**has errors**', warning: 'has warnings', ok: 'ok' } as const;

/** File names and picture names come from the pull request, so nothing of them may act as markup. */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/[&<>]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character] ?? character)
    .replace(/[\\`*_{}[\]()#+!|~@:]/g, (character) => `&#${character.charCodeAt(0)};`);
}

export function writeSummary(reports: readonly FileReport[]): string {
  const lines = ['## SVGA check', ''];
  if (reports.length === 0) return [...lines, 'No SVGA files to check.', ''].join('\n');
  lines.push(
    '| File | Result | Canvas | Length | Sprites | File size | Memory | Budget |',
    '| --- | --- | --- | --- | --: | --: | --: | --: |',
    ...reports.map(writeRow),
    '',
  );
  const withFindings = reports.filter(({ findings }) => findings.some(({ level }) => level !== 'info'));
  for (const report of withFindings.slice(0, MOST_DETAILED_FILES)) lines.push(...writeDetails(report));
  const left = withFindings.length - MOST_DETAILED_FILES;
  if (left > 0) lines.push(`${plural(left, 'more file')} with findings; the log has all of them.`, '');
  return lines.join('\n');
}

function writeRow({ file, verdict, facts, budgets }: FileReport): string {
  const cells = facts
    ? [
        `${formatNumber(facts.width)} x ${formatNumber(facts.height)}`,
        `${formatNumber(facts.seconds)} s, ${facts.fps} fps`,
        String(facts.sprites),
        formatBytes(facts.fileBytes),
        formatBytes(facts.decodedBytes),
        formatBytes(budgets.maxMemory),
      ]
    : ['', '', '', '', '', ''];
  return `| ${[escapeMarkdown(file), VERDICTS[verdict], ...cells].join(' | ')} |`;
}

function writeDetails({ file, verdict, findings }: FileReport): string[] {
  const open = verdict === 'error' ? ' open' : '';
  return [
    `<details${open}><summary><b>${escapeMarkdown(file)}</b></summary>`,
    '',
    ...findings.filter(({ level }) => level !== 'info').flatMap(writeFinding),
    '</details>',
    '',
  ];
}

function writeFinding({ level, title, message, why, ask, items, sources }: Finding): string[] {
  const shown = items.slice(0, MOST_ITEMS).map(escapeMarkdown);
  if (items.length > MOST_ITEMS) shown.push(`and ${items.length - MOST_ITEMS} more`);
  const details = shown.length > 0 ? ` (${shown.join('; ')})` : '';
  const links = sources.map((url, i) => `[${i + 1}](${url})`).join(' ');
  return [
    `- **${LEVEL_NAMES[level]}: ${title}**`,
    `  ${escapeMarkdown(message)}${details}`,
    `  - Why: ${why}${links ? ` Source: ${links}` : ''}`,
    `  - Ask the designer: ${ask}`,
  ];
}

const escapeData = (text: string): string => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (text: string): string => escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C');

const COMMANDS: Readonly<Record<Level, string>> = { error: 'error', warning: 'warning', info: 'notice' };

/** A line that GitHub turns into a note at the file in the pull request. */
export function writeAnnotation(file: string, { level, title, message, ask }: Finding): string {
  return `::${COMMANDS[level]} file=${escapeProperty(file)},title=${escapeProperty(title)}::${escapeData(`${message}. ${ask}`)}`;
}
