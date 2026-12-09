# @missing-elements/h5p-verify

Plays an `.h5p` package in a headless browser through
[h5p-offline-player](https://github.com/missing-elements/h5p-toolkit) and reports whether
it works. Needs Node 22 or later and a Chromium-based browser (Chrome or Edge, else
`npx playwright install chromium`). Write `@latest`, since without it npm on an older Node quietly
installs the last version that supported it.

```bash
npx @missing-elements/h5p-verify@latest course.h5p
```

```
pass  course.h5p  ready in 0.37 s  revision sha256:872ee6f732e6a4b7…
  screenshot: course.verify/screenshot.png
```

```
fail  course.h5p  state error
  bad-archive: This package is played untrusted, so its own copy of H5P.MyType-1.0 does not run, and the library sources do not have it. …
  fix: the package carries H5P.MyType-1.0 itself, but played untrusted its libraries come only from pack, which lacks them: export it against the versions there, or the site has to play it trusted (--trusted)
```

Exit code 0: it plays (possibly with warnings); 1: it does not; 2: the check could not run.
`report.json` and `screenshot.png` land in `<package>.verify/`.

It checks that the archive indexes and that the libraries it declares are there (from the pack, or
the package's own with `--trusted`), that the runtime reaches `ready`, that nothing throws while booting (an error after `ready` is a warning) and that the
content drew something. It lists failed requests, CSP blocks, a video or audio the browser could
not play, a picture that loaded nothing, and the build's `revision`.

For an Interactive Video it reads the video's length from the player, a YouTube video's too. It
warns of an interaction that runs past the end, which the player moves to end there and start
earlier, and of a bookmark or a start placed after the end, or says that the player gave no length
to hold them to.

It does not judge correctness, suitability, accessibility or licensing: look at the screenshot.

## Played untrusted

By default it plays the package the way a site plays one it did not make,
[untrusted](https://github.com/missing-elements/h5p-toolkit/blob/main/docs/untrusted.md), as the
H5P plugins treat an upload: none of the package's own code runs, its libraries come only from the
site's pack, and its content is checked against each library's `semantics.json`. `--trusted` plays
it with its own code instead, as a site plays a package it made, and lists as `content repair:`
warnings what the player repaired in its content, as H5P does: the first 20, then a count of the
rest. What the check removes from a package's fields is listed as warnings:

```
pass  course.h5p  ready in 0.83 s  revision sha256:c4fd49473b30cd97…
  warning: content check: content[2].content.params.text: markup removed: <form>, <label> ×2, <input> ×2, <button>
```

Each `content check:` warning is a field the content will lose on such a site, measured by
comparing the package's `content.json` with what the runtime was handed. They stay warnings
because the content still plays. The first 20 are listed; `report.json` keeps all.

The libraries come from the pack on jsDelivr unless `--libraries` names another. Name a copy on
disk, such as `node_modules/@missing-elements/h5p-libraries/parts`, to run the check offline.

## Preview

The check says whether a package starts. Whether it is right (the answers, a scenario's paths,
what happens at a video's timestamps) is for a person to judge by playing it. `--preview` checks
nothing and opens the package in the real player in your browser, served from your computer:

```bash
npx @missing-elements/h5p-verify@latest course.h5p --preview
```

```
Previewing course.h5p at http://localhost:4645/
The package stays on this computer. The preview ends when its tab is closed, or with Ctrl+C.
```

- Any content type the player plays, with the same player, runtime and library sources as the
  check, so `--trusted`, `--libraries`, `--no-refresh-libraries` and `--no-downgrade-libraries`
  mean the same.
- The package is served with `Range`, as a static host serves it: a video is read by the ranges
  the player asks for, so a large one starts at once, and nothing is read whole or extracted to
  disk.
- A Download button beside the package's name lets a reviewer keep the file they played.
- It ends 10 s after its last tab closes, or ten minutes after it starts if no tab opened, so an
  agent can start it in the background and leave it. `--no-open` prints the address instead of
  opening your default browser.
- Exit code 0 when it ends, 2 when it could not start.

## Options

| | |
|---|---|
| `--preview` | check nothing: open the package in your browser, served from your computer, until its tab is closed |
| `--no-open` | with `--preview`, print the address instead of opening a browser |
| `--trusted` | play it with its own code, as a site plays a package it made. Without it, it plays untrusted and reports what the content check removed; `--untrusted` is accepted and does nothing |
| `--libraries <sources>` | where libraries come from, tried in order; several go in one quoted value, as `--libraries "pack ./fallback.h5p"`: `pack` (the library pack), a bundle's URL, a bundle on disk, or a copy of the pack's `parts/` folder, which plays as `pack`. Default: `pack`; with `--trusted`, none. With `--trusted` and the pack, a library the package carries plays at the pack's newer version, as on a site with the pack, and the summary lists each under `refreshed from the pack` |
| `--no-refresh-libraries` | with `--trusted`, play the libraries the package carries even where the pack has newer ones |
| `--no-downgrade-libraries` | fail content made for a newer minor version of a library than any source has. Without it, such content plays at the newest older minor, as on a site with the player's defaults, with a warning for each library and the list in `report.downgraded` |
| `--out <dir>` | where the report and screenshot go |
| `--browser <path>` | a Chromium-based browser; otherwise Chrome, then Edge, then Playwright's Chromium |
| `--ready <s>` | time allowed to reach `ready`, default 60 |
| `--settle <s>` | time watched after `ready` for late errors, default 3 |
| `--json` | the report as JSON on stdout |
| `-q`, `--quiet` | the verdict line only |
| `-h`, `--help` | |

## From code

```js
import { verifyPackage, summarize } from '@missing-elements/h5p-verify'

// Untrusted, as a site plays a package it did not make; `trusted: true` plays it with its own code.
const report = await verifyPackage({ file: 'course.h5p', out: 'report/' })
console.log(summarize(report))
if (report.verdict !== 'pass') process.exit(1)
```

TypeScript declarations ship with the package: `VerifyReport` is `report.json`'s shape.

`previewPackage({ file, libraries, trusted })` serves the preview as `--preview` does and gives
its `url`, `close()`, and a `closed` promise that settles with `closed` once its last tab has gone,
`unopened` when no tab came within ten minutes, or `stopped` after `close()`. `openBrowser(url)`
opens an address in the default browser, false where no opener started.

An [agent skill](https://agentskills.io) for it ships in the repository:
`npx skills add missing-elements/h5p-toolkit --skill h5p-verify`.

## Licence

MIT. It runs the player, whose H5P runtime is GPL-3.0; see the player's
[NOTICE.md](https://github.com/missing-elements/h5p-toolkit/blob/main/packages/player/NOTICE.md).
