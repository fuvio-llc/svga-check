/** Checks path text for what the official players do not draw. See the `path-syntax` rule for the sources. */

export interface PathProblems {
  /** Commands that at least one player ignores. */
  readonly commands: ReadonlySet<string>;
  /** `L 1 2 3 4`: several points after one letter. Players draw the first point only, or none. */
  readonly repeatedArguments: boolean;
}

const ARGUMENT_COUNTS: Readonly<Record<string, number>> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
const WIDELY_DRAWN = new Set(['m', 'l', 'c', 'q', 'z']);
const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

export function findPathProblems(d: string): PathProblems {
  const commands = new Set<string>();
  let repeatedArguments = false;
  // "e" is left out of the letters: it belongs to numbers such as 1e-5.
  for (const [, letter = '', rest = ''] of d.matchAll(/([a-df-zA-DF-Z])([^a-df-zA-DF-Z]*)/g)) {
    const lower = letter.toLowerCase();
    if (!WIDELY_DRAWN.has(lower) && letter !== 'h' && letter !== 'v') commands.add(letter);
    const expected = ARGUMENT_COUNTS[lower];
    if (expected !== undefined && (rest.match(NUMBER)?.length ?? 0) > expected) repeatedArguments = true;
  }
  return { commands, repeatedArguments };
}
