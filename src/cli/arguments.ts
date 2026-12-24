import { parseArgs } from 'node:util';
import type { Budgets, PresetName } from '../core/budgets.js';
import { ConfigError, parsePreset } from '../core/config.js';
import { parseBytes } from '../core/format.js';

export interface Arguments {
  readonly paths: readonly string[];
  readonly preset: PresetName | undefined;
  readonly budgets: Partial<Budgets>;
  readonly configPath: string | undefined;
  readonly json: boolean;
  readonly strict: boolean;
  readonly quiet: boolean;
  readonly color: boolean | undefined;
  readonly show: 'help' | 'version' | 'rules' | undefined;
}

export const HELP = `svga-check: look into SVGA animation files before your users do

Usage
  svga-check <file or folder> ...

Options
  --preset <name>         default, gift, entrance, avatar-frame or bubble
  --max-memory <size>     memory of all decoded pictures, e.g. 60mb
  --max-file-size <size>  size of the file, e.g. 5mb
  --config <file>         settings file (default: svga-check.config.json in this folder)
  --strict                warnings count as errors
  --json                  machine-readable output
  --quiet                 only files with a problem, without the notes
  --no-color              plain text (also: NO_COLOR=1)
  --rules                 list every rule
  --version, --help

Exit code
  0  no errors
  1  at least one error (with --strict also: at least one warning)
  2  wrong usage, or nothing to check
`;

export function readArguments(argv: readonly string[]): Arguments {
  const { values, positionals } = parse(argv);
  return {
    paths: positionals,
    preset: values.preset === undefined ? undefined : parsePreset(values.preset),
    budgets: {
      ...readSize('maxMemory', '--max-memory', values['max-memory']),
      ...readSize('maxFileSize', '--max-file-size', values['max-file-size']),
    },
    configPath: values.config,
    json: values.json,
    strict: values.strict,
    quiet: values.quiet,
    color: values['no-color'] ? false : undefined,
    show: values.help ? 'help' : values.version ? 'version' : values.rules ? 'rules' : undefined,
  };
}

function parse(argv: readonly string[]) {
  try {
    return parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        preset: { type: 'string' },
        'max-memory': { type: 'string' },
        'max-file-size': { type: 'string' },
        config: { type: 'string' },
        json: { type: 'boolean', default: false },
        strict: { type: 'boolean', default: false },
        quiet: { type: 'boolean', default: false },
        'no-color': { type: 'boolean', default: false },
        rules: { type: 'boolean', default: false },
        version: { type: 'boolean', short: 'v', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (error) {
    throw new ConfigError(error instanceof Error ? error.message : String(error));
  }
}

function readSize(budget: 'maxMemory' | 'maxFileSize', option: string, value: string | undefined): Partial<Budgets> {
  if (value === undefined) return {};
  const bytes = parseBytes(value);
  if (bytes === undefined) throw new ConfigError(`${option} needs a size such as 60mb, not "${value}"`);
  return { [budget]: bytes };
}
