import { ALL_RULES } from './rules/index.js';
import type { Rule } from './rules/rule.js';

export { inspect } from './inspect.js';
export type { Finding, InspectOptions, Report, RuleSetting } from './inspect.js';
export type { AudioFacts, Facts, PictureFacts } from './facts.js';
export { PRESETS } from './budgets.js';
export type { Budgets, PresetName } from './budgets.js';
export type { Limits } from './limits.js';
export type { Level } from './rules/rule.js';
export type { Player } from './sources.js';

export type RuleDescription = Omit<Rule, 'check'>;

/** Every rule with its id, its usual level and its texts. */
export const rules: readonly RuleDescription[] = ALL_RULES.map(({ check: _check, ...description }) => description);
