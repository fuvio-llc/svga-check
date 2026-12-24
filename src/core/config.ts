/** Reads and checks `svga-check.config.json`. A typing error in it must not silently switch a check off. */
import { isPresetName, PRESET_NAMES, PRESETS, type Budgets, type PresetName } from './budgets.js';
import { parseBytes } from './format.js';
import type { InspectOptions, RuleSetting } from './inspect.js';
import { ALL_RULES } from './rules/index.js';

export class ConfigError extends Error {}

interface Settings {
  readonly preset?: PresetName;
  readonly budgets?: Partial<Budgets>;
  readonly rules?: Readonly<Record<string, RuleSetting>>;
}

interface Override extends Settings {
  readonly files: readonly string[];
}

export interface Config extends Settings {
  readonly overrides: readonly Override[];
}

export const EMPTY_CONFIG: Config = { overrides: [] };

const BYTE_BUDGETS: ReadonlySet<string> = new Set<keyof Budgets>(['maxMemory', 'maxFileSize']);
const SETTINGS: ReadonlySet<string> = new Set(['error', 'warning', 'info', 'off']);
const RULE_IDS: ReadonlySet<string> = new Set(ALL_RULES.map(({ id }) => id));

export function parseConfig(text: string): Config {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const { overrides = [], ...rest } = asObject(json, 'the file');
  if (!Array.isArray(overrides)) throw new ConfigError('"overrides" must be a list');
  return { ...parseSettings(rest, ''), overrides: overrides.map((entry, i) => parseOverride(entry, `overrides[${i}].`)) };
}

function parseOverride(value: unknown, path: string): Override {
  const { files, ...rest } = asObject(value, path.slice(0, -1));
  const list = typeof files === 'string' ? [files] : files;
  if (!Array.isArray(list) || list.length === 0 || !list.every((entry) => typeof entry === 'string')) {
    throw new ConfigError(`"${path}files" must be a file pattern or a list of them`);
  }
  return { ...parseSettings(rest, path), files: list };
}

function parseSettings(json: Record<string, unknown>, path: string): Settings {
  const { $schema: _schema, preset, budgets, rules, ...unknown } = json;
  const [extra] = Object.keys(unknown);
  if (extra !== undefined) throw new ConfigError(`"${path}${extra}" is not a setting`);
  return {
    ...(preset === undefined ? {} : { preset: parsePreset(preset) }),
    ...(budgets === undefined ? {} : { budgets: parseBudgets(asObject(budgets, `${path}budgets`), `${path}budgets.`) }),
    ...(rules === undefined ? {} : { rules: parseRules(asObject(rules, `${path}rules`)) }),
  };
}

export function parsePreset(value: unknown): PresetName {
  if (typeof value === 'string' && isPresetName(value)) return value;
  throw new ConfigError(`"${String(value)}" is not a preset; use one of ${PRESET_NAMES.join(', ')}`);
}

function parseBudgets(json: Record<string, unknown>, path: string): Partial<Budgets> {
  const entries = Object.entries(json).map(([name, value]) => {
    if (!Object.hasOwn(PRESETS.default, name)) throw new ConfigError(`"${path}${name}" is not a budget`);
    return [name, parseBudget(name, value, path + name)] as const;
  });
  return Object.fromEntries(entries);
}

function parseBudget(name: string, value: unknown, path: string): number {
  const isSize = BYTE_BUDGETS.has(name);
  const isAccepted = typeof value === 'number' || (isSize && typeof value === 'string');
  const number = isAccepted ? parseBytes(value) : undefined;
  if (number === undefined) throw new ConfigError(`"${path}" must be ${isSize ? 'a size such as "60mb"' : 'a number above 0'}`);
  return number;
}

function parseRules(json: Record<string, unknown>): Record<string, RuleSetting> {
  for (const [id, setting] of Object.entries(json)) {
    if (!RULE_IDS.has(id)) throw new ConfigError(`"${id}" is not a rule; see svga-check --rules`);
    if (typeof setting !== 'string' || !SETTINGS.has(setting)) {
      throw new ConfigError(`rule "${id}" must be "error", "warning", "info" or "off"`);
    }
  }
  return json as Record<string, RuleSetting>;
}

function asObject(value: unknown, what: string): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  throw new ConfigError(`${what} must be an object`);
}

/** The settings for one file. `path` is relative to the config file, with forward slashes. Later overrides win. */
export function settingsFor(config: Config, path: string, chosen: Settings = {}): InspectOptions {
  const layers: Settings[] = [config, ...config.overrides.filter(({ files }) => files.some((glob) => matchesGlob(path, glob))), chosen];
  const preset = layers.reduce<PresetName>((current, layer) => layer.preset ?? current, 'default');
  const budgets = Object.assign({}, ...layers.map((layer) => layer.budgets ?? {})) as Partial<Budgets>;
  const rules = Object.assign({}, ...layers.map((layer) => layer.rules ?? {})) as Record<string, RuleSetting>;
  return { preset, budgets, rules };
}

/** `*` within a folder, `**` across folders, `?` one character. A pattern without a slash matches the file name. */
export function matchesGlob(path: string, glob: string): boolean {
  const pattern = glob.replace(/^\.\//, '');
  const target = pattern.includes('/') ? path : path.slice(path.lastIndexOf('/') + 1);
  const source = pattern.replace(/\*\*\/|\*\*|\*|\?|[.+^${}()|[\]\\]/g, (token) => {
    if (token === '**/') return '(?:.*/)?';
    if (token === '**') return '.*';
    if (token === '*') return '[^/]*';
    if (token === '?') return '[^/]';
    return `\\${token}`;
  });
  return new RegExp(`^${source}$`, 'i').test(target);
}
