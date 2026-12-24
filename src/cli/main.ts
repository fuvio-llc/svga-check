#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';
import { ConfigError, EMPTY_CONFIG, parseConfig, settingsFor, type Config } from '../core/config.js';
import { inspect } from '../core/inspect.js';
import { DEFAULT_LIMITS } from '../core/limits.js';
import { HELP, readArguments, type Arguments } from './arguments.js';
import { findFiles, readFileUpTo } from './files.js';
import { createPaint, printReport, printRules, printSummary, type FileReport, type Paint } from './print.js';

const DEFAULT_CONFIG_FILE = 'svga-check.config.json';
const EXIT_OK = 0;
const EXIT_FINDINGS = 1;
const EXIT_USAGE = 2;

interface LoadedConfig {
  readonly config: Config;
  /** Patterns in the config are relative to this folder. */
  readonly folder: string;
}

async function run(argv: readonly string[]): Promise<number> {
  const args = readArguments(argv);
  const paint = createPaint(args.color ?? wantsColor());
  if (args.show || args.paths.length === 0) return showText(args, paint);
  const { config, folder } = await loadConfig(args.configPath);
  const files = await findFiles(args.paths);
  if (files.length === 0) {
    console.error('No .svga files found.');
    return EXIT_USAGE;
  }
  const reports: FileReport[] = [];
  for (const file of files) {
    const path = relative(folder, resolve(file)).split(sep).join('/');
    const chosen = { budgets: args.budgets, ...(args.preset ? { preset: args.preset } : {}) };
    const report = { file, ...inspect(await readFileUpTo(file, DEFAULT_LIMITS.maxFileBytes), settingsFor(config, path, chosen)) };
    reports.push(report);
    if (!args.json && (!args.quiet || report.verdict !== 'ok')) console.log(`${printReport(report, paint, !args.quiet)}\n`);
  }
  if (args.json) console.log(JSON.stringify({ files: reports }, null, 2));
  else console.log(printSummary(reports, paint));
  const isFailing = ({ verdict }: FileReport): boolean => verdict === 'error' || (args.strict && verdict === 'warning');
  return reports.some(isFailing) ? EXIT_FINDINGS : EXIT_OK;
}

async function showText({ show }: Arguments, paint: Paint): Promise<number> {
  if (show === 'rules') console.log(printRules(paint));
  else if (show === 'version') console.log(await readVersion());
  else if (show === 'help') console.log(HELP);
  else {
    console.error(HELP);
    return EXIT_USAGE;
  }
  return EXIT_OK;
}

async function readVersion(): Promise<string> {
  const manifest = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
  return manifest.version;
}

async function loadConfig(path: string | undefined): Promise<LoadedConfig> {
  const file = resolve(path ?? DEFAULT_CONFIG_FILE);
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (path === undefined && isMissingFile(error)) return { config: EMPTY_CONFIG, folder: process.cwd() };
    throw error;
  }
  try {
    return { config: parseConfig(text), folder: dirname(file) };
  } catch (error) {
    throw error instanceof ConfigError ? new ConfigError(`${file}: ${error.message}`) : error;
  }
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

function wantsColor(): boolean {
  if (process.env['NO_COLOR']) return false;
  if (process.env['FORCE_COLOR'] && process.env['FORCE_COLOR'] !== '0') return true;
  return process.stdout.isTTY === true;
}

try {
  process.exitCode = await run(process.argv.slice(2));
} catch (error) {
  // Wrong options, an unreadable path: say what, without a stack trace. A bug in this tool keeps its trace.
  const isExpected = error instanceof ConfigError || (error instanceof Error && 'code' in error);
  console.error(isExpected ? `svga-check: ${error.message}` : error);
  process.exitCode = EXIT_USAGE;
}
