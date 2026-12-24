import { appendFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readFileUpTo } from '../cli/files.js';
import { EMPTY_CONFIG, parseConfig, parsePreset, settingsFor, type Config } from '../core/config.js';
import { parseBytes } from '../core/format.js';
import { inspect, type InspectOptions } from '../core/inspect.js';
import { DEFAULT_LIMITS } from '../core/limits.js';
import { listAllFiles, listChangedFiles, resolveInside } from './files.js';
import { writeAnnotation, writeSummary, type FileReport } from './summary.js';

const DEFAULT_CONFIG_FILE = 'svga-check.config.json';

/** GitHub passes the input `max-memory` as the variable INPUT_MAX-MEMORY. */
const input = (name: string): string => (process.env[`INPUT_${name.toUpperCase()}`] ?? '').trim();

function environment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. This program runs inside GitHub Actions.`);
  return value;
}

async function run(): Promise<void> {
  const root = environment('GITHUB_WORKSPACE');
  const config = await loadConfig(root);
  const chosen = readChosenSettings();
  const reports: FileReport[] = [];
  for (const path of await listFiles(root)) {
    const file = await resolveInside(root, path);
    if (!file) {
      console.log(`Skipped ${JSON.stringify(path)}: a link that points out of the repository.`);
      continue;
    }
    const report = inspect(await readFileUpTo(file, DEFAULT_LIMITS.maxFileBytes), settingsFor(config, path, chosen));
    reports.push({ file: path, ...report });
    for (const finding of report.findings) if (finding.level !== 'info') console.log(writeAnnotation(path, finding));
  }
  await finish(reports);
}

async function finish(reports: readonly FileReport[]): Promise<void> {
  const count = (verdict: FileReport['verdict']): number => reports.filter((report) => report.verdict === verdict).length;
  const [errors, warnings] = [count('error'), count('warning')];
  await appendFile(environment('GITHUB_STEP_SUMMARY'), writeSummary(reports));
  await appendFile(environment('GITHUB_OUTPUT'), `files=${reports.length}\nerrors=${errors}\nwarnings=${warnings}\n`);
  console.log(`${reports.length} files checked: ${errors} with errors, ${warnings} with warnings.`);
  if (errors > 0 || (warnings > 0 && input('strict') === 'true')) process.exitCode = 1;
}

/** In a pull request the files it changes, everywhere else all files. */
async function listFiles(root: string): Promise<string[]> {
  const pattern = input('files') || '**/*.svga';
  const event = JSON.parse(await readFile(environment('GITHUB_EVENT_PATH'), 'utf8')) as { pull_request?: { number: number } };
  if (!event.pull_request || input('all') === 'true') return listAllFiles(root, pattern);
  return listChangedFiles(
    {
      apiUrl: environment('GITHUB_API_URL'),
      repository: environment('GITHUB_REPOSITORY'),
      number: event.pull_request.number,
      token: input('token'),
    },
    pattern,
  );
}

function readChosenSettings(): InspectOptions {
  const preset = input('preset');
  const maxMemory = input('max-memory');
  const bytes = maxMemory ? parseBytes(maxMemory) : undefined;
  if (maxMemory && bytes === undefined) throw new Error(`max-memory needs a size such as 60mb, not "${maxMemory}"`);
  return { ...(preset ? { preset: parsePreset(preset) } : {}), ...(bytes ? { budgets: { maxMemory: bytes } } : {}) };
}

async function loadConfig(root: string): Promise<Config> {
  const path = input('config');
  try {
    return parseConfig(await readFile(join(root, path || DEFAULT_CONFIG_FILE), 'utf8'));
  } catch (error) {
    if (!path && error instanceof Error && 'code' in error && error.code === 'ENOENT') return EMPTY_CONFIG;
    throw error;
  }
}

try {
  await run();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.log(`::error title=svga-check::${message.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`);
  process.exitCode = 1;
}
