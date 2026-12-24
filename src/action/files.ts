import { readdir, realpath } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { matchesGlob } from '../core/config.js';

const PAGE_SIZE = 100;
/** GitHub lists at most 3000 files of a pull request. */
const MOST_PAGES = 30;
const SKIPPED_FOLDERS = new Set(['node_modules', '.git']);

interface ChangedFile {
  readonly filename: string;
  readonly status: string;
}

export interface PullRequest {
  readonly apiUrl: string;
  readonly repository: string;
  readonly number: number;
  readonly token: string;
}

/** The .svga files that the pull request adds or changes. */
export async function listChangedFiles(pull: PullRequest, pattern: string): Promise<string[]> {
  const found: string[] = [];
  for (let page = 1; page <= MOST_PAGES; page++) {
    const files = await fetchPage(pull, page);
    for (const { filename, status } of files) if (status !== 'removed' && isWanted(filename, pattern)) found.push(filename);
    if (files.length < PAGE_SIZE) break;
  }
  return found;
}

async function fetchPage({ apiUrl, repository, number, token }: PullRequest, page: number): Promise<ChangedFile[]> {
  const response = await fetch(`${apiUrl}/repos/${repository}/pulls/${number}/files?per_page=${PAGE_SIZE}&page=${page}`, {
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'user-agent': 'svga-check' },
  });
  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status} for the file list. Does the job have "pull-requests: read"?`);
  }
  return (await response.json()) as ChangedFile[];
}

/** Every .svga file of the checkout that matches the pattern. */
export async function listAllFiles(root: string, pattern: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath ?? entry.path, entry.name)).split(sep).join('/'))
    .filter((path) => isWanted(path, pattern) && !path.split('/').some((folder) => SKIPPED_FOLDERS.has(folder)))
    .sort();
}

const isWanted = (path: string, pattern: string): boolean => /\.svga$/i.test(path) && matchesGlob(path, pattern);

/** A pull request can contain a link that points out of the checkout. Such a file is not read. */
export async function resolveInside(root: string, path: string): Promise<string | undefined> {
  const realRoot = await realpath(root);
  const file = await realpath(join(root, path)).catch(() => {
    throw new Error(`${path} is not in the workspace. Does the job run actions/checkout first?`);
  });
  return file.startsWith(realRoot + sep) ? file : undefined;
}
