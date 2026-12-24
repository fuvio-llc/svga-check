// Builds the two files that have to be committed, because they run from the repository itself:
//   docs/app.js      the web page (GitHub Pages serves the docs folder)
//   action/index.js  the GitHub Action
// Both stay readable on purpose: you can check what they do.
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const shared = { absWorkingDir: root, bundle: true, charset: 'utf8', legalComments: 'none', logLevel: 'warning' };

await build({ ...shared, entryPoints: ['src/web/main.ts'], outfile: 'docs/app.js', format: 'iife', platform: 'browser', target: 'es2022' });
await build({ ...shared, entryPoints: ['src/action/main.ts'], outfile: 'action/index.js', format: 'esm', platform: 'node', target: 'node20' });
