/** Text helpers shared by the report, the command line and the web page. */

const KB = 1024;
const MB = KB * 1024;

export function formatBytes(bytes: number): string {
  if (bytes < KB) return `${bytes} B`;
  if (bytes < MB) return `${trim(bytes / KB, bytes < 10 * KB ? 1 : 0)} KB`;
  return `${trim(bytes / MB, bytes < 100 * MB ? 1 : 0)} MB`;
}

export function formatNumber(value: number, digits = 1): string {
  return trim(value, digits);
}

function trim(value: number, digits: number): string {
  return String(Number(value.toFixed(digits)));
}

export function plural(count: number, noun: string, many = `${noun}s`): string {
  return `${count} ${count === 1 ? noun : many}`;
}

const UNITS: Readonly<Record<string, number>> = { '': 1, b: 1, kb: KB, mb: MB, gb: MB * KB };

/** Reads "60mb", "500 KB" or a plain number of bytes. Undefined when it is none of these. */
export function parseBytes(value: string | number): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : undefined;
  const match = /^\s*(\d+(?:\.\d+)?)\s*([a-z]*)\s*$/i.exec(value);
  const unit = UNITS[match?.[2]?.toLowerCase() ?? ''];
  if (!match || unit === undefined) return undefined;
  const bytes = Math.round(Number(match[1]) * unit);
  return bytes > 0 ? bytes : undefined;
}

const LONGEST_LABEL = 60;

/**
 * Text from inside a file, made safe to print: no control or direction characters (they could rewrite a terminal
 * line), never longer than a line.
 */
export function label(value: string): string {
  const clean = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '?');
  return clean.length > LONGEST_LABEL ? `${clean.slice(0, LONGEST_LABEL - 3)}...` : clean;
}
