import type { Analysis } from '../analysis.js';
import type { Budgets, PresetName } from '../budgets.js';
import type { Player } from '../sources.js';

export type Level = 'error' | 'warning' | 'info';

export interface RuleContext {
  readonly analysis: Analysis;
  readonly budgets: Budgets;
  readonly preset: PresetName;
  readonly fileBytes: number;
}

/** What a rule found in one file. */
export interface Hit {
  readonly message: string;
  /** One line per place, for example one per picture. */
  readonly items?: readonly string[];
  readonly sprites?: readonly number[];
  readonly pictures?: readonly string[];
  /** Replaces the level of the rule for this file. */
  readonly level?: Level;
}

export interface Rule {
  readonly id: string;
  readonly level: Level;
  /** What is wrong, in a few words. */
  readonly title: string;
  readonly why: string;
  /** What to ask the designer for. */
  readonly ask: string;
  readonly players?: readonly Player[];
  readonly sources?: readonly string[];
  readonly check: (context: RuleContext) => Hit | null;
}
