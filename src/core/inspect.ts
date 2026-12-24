import { analyse, type Analysis } from './analysis.js';
import { PRESETS, type Budgets, type PresetName } from './budgets.js';
import { collectFacts, type Facts } from './facts.js';
import { DEFAULT_LIMITS, type Limits } from './limits.js';
import { openSvga, type Damage } from './open.js';
import { FILE_RULES, RULES } from './rules/index.js';
import type { Hit, Level, Rule, RuleContext } from './rules/rule.js';
import type { Player } from './sources.js';

export interface Finding {
  readonly rule: string;
  readonly level: Level;
  readonly title: string;
  /** What exactly was found in this file. */
  readonly message: string;
  readonly why: string;
  /** What to ask the designer for. */
  readonly ask: string;
  readonly items: readonly string[];
  /** Positions in the sprite list, counted from 0. */
  readonly sprites: readonly number[];
  readonly pictures: readonly string[];
  readonly players: readonly Player[];
  /** Links to the lines of player code or documentation the rule is based on. */
  readonly sources: readonly string[];
}

export interface Report {
  readonly verdict: 'error' | 'warning' | 'ok';
  readonly preset: PresetName;
  readonly budgets: Budgets;
  /** Null when nothing could be read. */
  readonly facts: Facts | null;
  /** Errors first, then warnings, then info. */
  readonly findings: readonly Finding[];
}

export type RuleSetting = Level | 'off';

export interface InspectOptions {
  readonly preset?: PresetName;
  /** Replaces single budgets of the preset. */
  readonly budgets?: Partial<Budgets>;
  /** Changes the level of a rule by its id, or turns it off. */
  readonly rules?: Readonly<Record<string, RuleSetting>>;
  readonly limits?: Partial<Limits>;
}

export interface Inspection {
  readonly report: Report;
  readonly analysis: Analysis | null;
}

/** Checks one file. Works in Node and in the browser, does no input or output, and does not throw on bad files. */
export function inspect(bytes: Uint8Array, options: InspectOptions = {}): Report {
  return inspectDetailed(bytes, options).report;
}

/** The same check, together with the parsed movie. For the viewer in this repository; not part of the package. */
export function inspectDetailed(bytes: Uint8Array, options: InspectOptions = {}): Inspection {
  const preset = options.preset ?? 'default';
  const budgets: Budgets = { ...PRESETS[preset], ...options.budgets };
  const { movie, damage } = openSvga(bytes, { ...DEFAULT_LIMITS, ...options.limits });
  const analysis = movie && analyse(movie);
  const findings = damage ? [describeDamage(damage)] : [];
  if (analysis) findings.push(...runRules({ analysis, budgets, preset, fileBytes: bytes.length }));
  const kept = applySettings(findings, options.rules ?? {});
  const facts = analysis && collectFacts(analysis, bytes.length);
  return { report: { verdict: verdictOf(kept), preset, budgets, facts, findings: kept }, analysis };
}

function describeDamage({ rule: id, message }: Damage): Finding {
  const rule = FILE_RULES.find((candidate) => candidate.id === id);
  if (!rule) throw new Error(`no rule is called ${id}`);
  return describe(rule, { message });
}

function runRules(context: RuleContext): Finding[] {
  return RULES.flatMap((rule) => {
    const hit = rule.check(context);
    return hit ? [describe(rule, hit)] : [];
  });
}

function describe(rule: Rule, hit: Hit): Finding {
  return {
    rule: rule.id,
    level: hit.level ?? rule.level,
    title: rule.title,
    message: hit.message,
    why: rule.why,
    ask: rule.ask,
    items: hit.items ?? [],
    sprites: hit.sprites ?? [],
    pictures: hit.pictures ?? [],
    players: rule.players ?? [],
    sources: rule.sources ?? [],
  };
}

const LEVEL_ORDER: Readonly<Record<Level, number>> = { error: 0, warning: 1, info: 2 };

function applySettings(findings: readonly Finding[], settings: Readonly<Record<string, RuleSetting>>): Finding[] {
  return findings
    .flatMap((finding) => {
      const setting = Object.hasOwn(settings, finding.rule) ? settings[finding.rule] : undefined;
      if (setting === 'off') return [];
      return [setting ? { ...finding, level: setting } : finding];
    })
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
}

function verdictOf(findings: readonly Finding[]): Report['verdict'] {
  if (findings.some(({ level }) => level === 'error')) return 'error';
  return findings.some(({ level }) => level === 'warning') ? 'warning' : 'ok';
}
