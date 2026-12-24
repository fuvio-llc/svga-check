// Builds the three files that have to be committed, because they run from the repository itself:
//   bin/svga-check.js  the command line (`npx github:fuvio-llc/svga-check` builds nothing)
//   docs/app.js        the web page (GitHub Pages serves the docs folder)
//   action/index.js    the GitHub Action
// They stay readable on purpose: you can check what they do.
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const shared = { absWorkingDir: root, bundle: true, charset: 'utf8', legalComments: 'none', logLevel: 'warning' };

await build({ ...shared, entryPoints: ['src/web/main.ts'], outfile: 'docs/app.js', format: 'iife', platform: 'browser', target: 'es2022' });
await build({ ...shared, entryPoints: ['src/cli/main.ts'], outfile: 'bin/svga-check.js', format: 'esm', platform: 'node', target: 'node20' });
await build({ ...shared, entryPoints: ['src/action/main.ts'], outfile: 'action/index.js', format: 'esm', platform: 'node', target: 'node20' });
