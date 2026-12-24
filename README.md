# svga-check

Plays and checks SVGA files, the animation format that live-streaming apps use for gifts, avatar frames and entrances.

A designer sends you a `.svga` file. It looks fine in the preview. In your app it takes 300 MB of memory, or a part is
missing, or it never starts on Android. `svga-check` tells you before you ship it, says why, and says what to ask the
designer for.

![The web page: the animation with one sprite outlined, a timeline of drawn sprites, and the report](.github/screenshot.png)

- **[Web page](https://fuvio-llc.github.io/svga-check/)**: drop a file, watch it, read the report. Nothing is uploaded.
- **Command line** for a file or a whole folder.
- **GitHub Action** for the files that a pull request changes.
- **Library** for Node and the browser, with types and without dependencies.

## Command line

Needs Node 20 or later. The npm package is not published yet, so run it from this repository:

```sh
npx github:fuvio-llc/svga-check gift.svga
npx github:fuvio-llc/svga-check assets/ --preset gift --max-memory 60mb
npx github:fuvio-llc/svga-check assets/ --json > report.json
```

What it prints, here for a test file:

```
rocket.svga  has errors
  750 x 1334, 30 fps, 72 frames (2.4 s), SVGA 2.0
  19 sprites, at most 18 drawn at once, 18 pictures
  file 1.7 KB, pictures in memory 68.7 MB (6.9 full phone screens), budget 60 MB (preset gift)

  error    A sprite uses a picture that is not in the file (missing-picture)
           1 sprite without a picture
           - "flame"
           Why: The players skip it without an error, so a part of the animation is simply not
                there.
           Ask: Export again with every picture included, or remove the empty layer.

  error    The pictures need too much memory (memory-budget)
           68.7 MB when decoded, the budget is 60 MB
           ...

1 file: 1 with errors, 0 with warnings, 0 ok
```

| Option | |
| --- | --- |
| `--preset <name>` | `default`, `gift`, `entrance`, `avatar-frame` or `bubble` |
| `--max-memory <size>` | Budget for all decoded pictures, for example `60mb` |
| `--max-file-size <size>` | Budget for the file |
| `--strict` | Warnings fail as well |
| `--json` | Machine-readable output |
| `--quiet` | Only files with a problem, without the notes |
| `--config <file>` | Settings file, default `svga-check.config.json` in the current folder |
| `--rules` | Lists every rule |

Exit code: `0` no errors, `1` errors found, `2` wrong usage or nothing to check.

## GitHub Action

```yaml
name: SVGA
on: pull_request
permissions:
  contents: read
  pull-requests: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: fuvio-llc/svga-check@v0
        with:
          preset: gift
```

It checks the `.svga` files that the pull request adds or changes, writes a job summary, puts a note at each file with
a problem, and fails on errors. Other inputs: `max-memory`, `config`, `files` (a pattern), `strict: true`, and
`all: true` to check every file.

## Library

```js
import { readFile } from 'node:fs/promises';
import { inspect } from 'svga-check';

const report = inspect(await readFile('gift.svga'), { preset: 'gift' });

report.verdict; // 'ok', 'warning' or 'error'
report.facts.decodedBytes; // memory of all pictures
report.findings; // [{ rule, level, title, message, why, ask, items, players, sources, ... }]
```

`inspect` takes a `Uint8Array`, does no input or output, and does not throw on broken files.

## What it checks

| Rule | Level | What it finds | Players |
| --- | --- | --- | --- |
| `not-svga` | error | This is not an SVGA file |  |
| `file-damaged` | error | The file is damaged |  |
| `file-too-large` | error | The file unpacks to more than this tool reads |  |
| `canvas-empty` | error | The canvas has no size |  |
| `nothing-to-play` | error | There is nothing to play |  |
| `fps-missing` | error | The frame rate is zero | iOS, Android |
| `fps-range` | warning | Unusual frame rate |  |
| `fps-uneven` | warning | iOS plays this frame rate at another speed | iOS |
| `sprite-frames-short` | error | A sprite has fewer frames than the animation | SVGAPlayer-Web, SVGAPlayer-Web-Lite, iOS |
| `sprite-frames-long` | info | A sprite has more frames than the animation |  |
| `first-frame-empty` | info | The first frame is empty |  |
| `last-frame-empty` | info | The last frame is empty |  |
| `sprite-never-visible` | warning | A sprite is never visible |  |
| `file-size-budget` | warning | The file is too large |  |
| `drawn-sprites-budget` | warning | Too many sprites in one frame |  |
| `missing-picture` | error | A sprite uses a picture that is not in the file |  |
| `picture-unreadable` | error | A picture is damaged or not a picture |  |
| `memory-budget` | error | The pictures need too much memory |  |
| `picture-oversized` | warning | A picture is much larger than it is ever drawn |  |
| `picture-duplicated` | warning | The same picture is stored more than once |  |
| `picture-unused` | warning | A picture is in the file, but no sprite uses it |  |
| `picture-side` | warning | A picture is longer than phones are sure to accept |  |
| `picture-format` | warning | A picture is in a format that not every player loads | SVGAPlayer-Web |
| `picture-key-dot` | error | A picture name contains a dot | iOS |
| `audio-missing` | error | A sound is listed, but its data is not in the file | Android |
| `audio-length-zero` | error | The length of a sound is written as zero | Android |
| `audio-range` | warning | A sound plays outside the animation |  |
| `audio-format` | warning | Not every player recognises this sound | iOS, Android, SVGAPlayer-Web |
| `audio-unused` | warning | A sound is in the file, but is never played |  |
| `audio-web-lite` | info | SVGAPlayer-Web-Lite has trouble with sound | SVGAPlayer-Web-Lite |
| `format-1x` | warning | The file uses the old 1.x format | SVGAPlayer-Web-Lite, flutter_svga |
| `matte-missing` | error | A sprite is cut by a mask that is not there | iOS, Android, SVGAPlayer-Web |
| `matte-order` | warning | The mask layers do not come first | Android, SVGAPlayer-Web |
| `matte-support` | warning | Masks (mattes) are not drawn by every player | SVGAPlayer-Web, SVGAPlayer-Web-Lite, flutter_svga |
| `path-syntax` | warning | A path uses commands that players skip | Android, iOS, SVGAPlayer-Web, SVGAPlayer-Web-Lite, flutter_svga |
| `layout-offset` | warning | A sprite is placed by its layout, which only iOS follows | iOS, Android, SVGAPlayer-Web, SVGAPlayer-Web-Lite, flutter_svga |
| `picture-ratio` | warning | A picture is stretched, but not on iOS | iOS |
| `zero-scale` | warning | A turned or flattened sprite looks different per player | SVGAPlayer-Web, Android |
| `sprite-key-empty` | warning | A sprite has no name | flutter_svga |
| `picture-scaled` | info | SVGAPlayer-Web draws some pictures at another size | SVGAPlayer-Web |

Some levels depend on the file. A waste of less than 64 KB is only a note. An empty first or last frame is a note, but a
warning for the presets that repeat (`avatar-frame`, `bubble`).

If your app puts its own pictures into named sprites, such as the avatar of the sender, those sprites can look unused
or missing here. Turn the rule off for these files, see [Settings](#settings).

### Where the player rules come from

Each rule about a player links to the lines of code it is based on, in the output of `--json` and on the web page. The
code we read:

- [SVGAPlayer-Android](https://github.com/svga/SVGAPlayer-Android), [SVGAPlayer-iOS](https://github.com/svga/SVGAPlayer-iOS) and [SVGAPlayer-Web](https://github.com/svga/SVGAPlayer-Web), the official players, all archived
- [SVGAPlayer-Web-Lite](https://github.com/svga/SVGAPlayer-Web-Lite) (`svga` on npm)
- [flutter_svga](https://github.com/5alafawyyy/flutter_svga) 0.0.14

The behaviour of the two web players was also tried out with small test files. For Android, iOS and Flutter we only read
the code. A fork or another player can behave differently. If you see that a rule is wrong, please open an issue.

## Budgets

These are defaults, not a standard. There is no official limit for SVGA files. Choose numbers that fit your app and the
phones of your users.

| Preset | Memory | File | Sprites drawn at once |
| --- | --: | --: | --: |
| `default` | 100 MB | 10 MB | 200 |
| `gift` | 60 MB | 5 MB | 150 |
| `entrance` | 30 MB | 3 MB | 100 |
| `avatar-frame` | 10 MB | 1 MB | 60 |
| `bubble` | 4 MB | 500 KB | 40 |

How we got there:

- **Memory** is width x height x 4 bytes for every picture, added up, because the players keep all pictures of a file
  decoded while it plays. A picture that fills a 750 x 1334 canvas takes 4 MB. A gift may use 15 of them, an entrance 7.
  Avatar frames appear together: ten seats with 10 MB each are already 100 MB. The real use can be lower (Android can
  store pictures without transparency in 2 bytes per pixel) or higher (copies on the graphics chip).
- **File size** is about waiting: 5 MB take 4 seconds at 10 Mbit/s.
- **Sprites drawn at once** is a judgement, not a measurement. How many a phone can draw depends on their size and on what
  else is on the screen.
- **2048 pixels per side** is the texture size that every OpenGL ES 3.0 device
  [must support](https://registry.khronos.org/OpenGL-Refpages/es3.0/html/glGet.xhtml).
- **2x oversize**: a picture may have twice the pixels per side that the canvas shows, so that it stays sharp when the
  animation is scaled up on a dense screen.

## Settings

`svga-check.config.json`, read by the command line and by the action:

```json
{
  "$schema": "./node_modules/svga-check/svga-check.schema.json",
  "preset": "gift",
  "budgets": { "maxMemory": "50mb", "maxDrawnSprites": 120 },
  "rules": { "audio-web-lite": "off", "fps-uneven": "error" },
  "overrides": [
    { "files": "frames/**", "preset": "avatar-frame" },
    { "files": ["frames/with-avatar/*.svga"], "rules": { "missing-picture": "off" } }
  ]
}
```

Budgets: `maxMemory`, `maxFileSize`, `maxPictureSide`, `maxDrawnSprites`, `maxOversize`. Rules: `error`, `warning`,
`info` or `off`. File patterns are relative to the settings file, and later entries win. A name that does not exist is
an error, so that a typing mistake cannot switch off a check.

## Limits

- SVGA 2.x and 1.x are read. 1.x has seen far fewer test files.
- The memory number covers pictures. Sound, paths and the player itself come on top.
- Pictures are not looked at pixel by pixel: a sprite that shows an empty picture counts as visible.
- Real speed on a phone is not measured.
- The web page draws the way most players do. Where players differ, the report says so, but the page does not imitate each
  of them.
- To be safe against hostile files, reading stops at 128 MB on disk, 256 MB unpacked or a million sprite frames.

## What it will not do

It looks, checks and advises. It does not create, edit, convert or compress SVGA files, and it does not export pictures,
sound or frames from them. The work inside a file belongs to the person who made it. Requests for these features will be
closed.

## Help and contributions

[Contributing](CONTRIBUTING.md), [security](SECURITY.md), [changes](CHANGELOG.md). MIT licence.

SVGA was created by the [SVGA project](https://github.com/svga), whose
[format description](https://github.com/svga/SVGA-Format/blob/master/proto/svga.proto) this tool follows. It is not
affiliated with it.

Made by Fuvio LLC ([svgahub.com](https://svgahub.com))
