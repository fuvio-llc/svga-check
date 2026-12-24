# Contributing

Bug reports are the most useful thing, above all these two:

- **A rule that is wrong**: it reports something that plays well, or it is silent about something that does not.
- **A player difference that is missing**: please name the player, its version and, if you can, the lines of code.

Do not attach `.svga` files that you are not allowed to publish. The output of `svga-check --json` is often enough. It
contains the names of layers and pictures, so look through it first.

## Scope

svga-check looks, checks and advises. Creating, editing, converting, compressing or exporting (pictures, sound, frames)
is out of scope, and pull requests for it will not be merged.

## Working on the code

You need Node 22 or later for development.

```sh
npm install
npm test          # types, build and all tests
npm run site      # the web page on http://127.0.0.1:8123
```

| Folder | |
| --- | --- |
| `src/core` | Reads files and holds the rules. No dependencies, no input or output, runs in Node and the browser |
| `src/cli`, `src/action`, `src/web` | Command line, GitHub Action, web page |
| `docs`, `action` | The page and the action as they are served. `docs/app.js` and `action/index.js` are built by `npm run build` and must be committed |
| `test` | Tests. All test files are made in memory by `test/helpers/synthetic.js`: coloured squares, nothing else |

Please keep to these points:

- No runtime dependencies.
- No `.svga` files in the repository, not even your own.
- A new rule needs a test in `test/rules.test.js` and a line in the README. If it says something about a player, it needs a
  link to the code or the documentation, at a fixed commit, in `src/core/sources.ts`.
- `inspect` must not throw, whatever the bytes are. `FUZZ_ROUNDS=100000 FUZZ_SEED=7 npm run test:only` runs the random
  tests for longer.
- Text for users is plain English, without words that only the code knows.
