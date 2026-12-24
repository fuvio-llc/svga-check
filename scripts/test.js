// Runs every test/*.test.js. Node 20 does not read the pattern itself, and the Windows shell does not either.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const files = readdirSync(new URL('../test/', import.meta.url)).filter((name) => name.endsWith('.test.js')).map((name) => `test/${name}`);
process.exitCode = spawnSync(process.execPath, ['--test', ...files], { cwd: root, stdio: 'inherit' }).status ?? 1;
