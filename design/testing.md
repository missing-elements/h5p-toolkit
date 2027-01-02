# Tests and CI

How the repository is tested: the engines, CI's browsers, the owner's rule on what is tested, the fixtures, and the content-type sweep.

## Engines, CI and what is tested

**CI tests what a change reaches, in Chromium.** A pull request or a push to main tests the
packages it changes and those that depend on them, as pnpm's `...[<commit>]` filter reads the
change. A change under `skills/` adds the author package and `apps/skills`. Any other file outside
the packages (the lockfile, a workflow, the root's `package.json`) tests every package, unless it
is one of the docs below. The player, the verifier, the skills, the embed package and the learner
journeys take most of the time, so each tests in a job of its own, side by side, and the rest in
one more. Every package that has a `typecheck` script runs it whatever the change, since each
package's check writes the types the next one reads. So does the library package's `pnpm parts`
(`pnpm --filter @missing-elements/h5p-libraries parts` from the root), which fails the run when the library pack's parts and modules, `upgrades.js` among them, differ from what it writes from
`libraries.h5p`. A change to `design/`, `docs/`, a root `.md`, `LICENSE` or `.coderabbit.yaml` alone starts
no run of `ci.yml`, whose `scope` job decides. `docs.yml` runs for every pull request and push to main, whatever it changes: it is
`pnpm docs:check` alone, the docs held to the code (`design/build.md`).

**The costly checks run weekly and by hand.** These are Firefox and WebKit, the player's browser
files that wait out real time, the content-type sweep, which also runs when what it plays changes
(*The content-type sweep*), and the VS Code extension in a real editor, which also runs when
`packages/vscode` changes. The slow files are `stalling-host`,
`worker-update` and `large-media`, named in the player's `vite.config.ts` and dropped under
`H5P_TEST_SKIP_SLOW`. A bug that shows only there reaches main and is found on Monday, so before
publishing the player, run CI by hand on main (`gh workflow run ci.yml`) and publish once it is
green.

**CodeRabbit reviews each pull request against `AGENTS.md` and `design/`.** `.coderabbit.yaml`
skips what `pnpm lint` skips and Dependabot's pull requests, leaves linting to oxlint alone, and
writes nothing into a pull request's description. It reads the file from the pull request's own
branch, so a branch made before a change to it is reviewed without that change until rebased.
`@coderabbitai review` in a comment asks it again.

**A test's time limit is its package's, set once in its config for a slow runner** (#255). A
limit stops a hang; it does not time a test. The author's Node tests ran on vitest's 5 s a test,
and a CI runner builds packages and writes bundles two to four times slower than a laptop: three
tests failed there in three days, each at 5.0 s, each after the one before it got a number of its
own. So embed, mcp, mcp-app, the demo, the skills project, the author's Node project and the verifier each
set `testTimeout` and `hookTimeout` to 120 s in their config, and the author's browser project sets
both to 180 s, for a build in Chromium and a play in the verifier. The journeys set `expect.poll`'s
limit to 30 s too: its own 1 s ran out on a runner during one read of the frame. A test names its own only to ask
for more, or where the time is what it tests. A package whose tests run in milliseconds keeps the
default, until one of them needs a number: then the package gets its limit, not the test.

The `browser` project runs in Chromium unless `H5P_TEST_BROWSER` names `firefox` or `webkit`.
`pnpm test:engine` runs it, then the app's tests, which is what the `engines` job does in those two.
One engine per run, never a list: the dev server's switches (a host's outage, the worker version it
serves) are shared, and two engines running one file at once flipped them under each other.
`browser-emulated` stays on Chromium, since CDP is Chromium's. Playwright's WebKit is WebKit's
desktop port, not iOS Safari.

CI installs Chromium and Firefox without their system packages. The runner image has what they
link against, and `--with-deps` adds fonts, Xvfb and codecs that a headless suite does not use,
from a mirror some runners reach at 40 kB/s. They draw text in the runner's few fonts, wider than a
laptop's, so H5P.Components shows a button's icon alone where its label would not fit, and the
label reads as `''` (#357). WebKit needs its 117 MB of packages, which the `engines` job keeps in
the Actions cache, keyed by ISO week, running `apt-get autoclean` after the install. A pull
request's cache is its own; main's runs, the weekly one among them, fill the one pull requests
read.

**What is tested, by the owner's rule of 2026-10-17: the packages and their source, and of the
demo app only the installable app.** The demo's pages (the player page, the examples, `/embed`,
the cmi5 page, the code blocks, the shared markup) have no tests and are checked by hand, the
cmi5 page also against CATAPULT (`pnpm cmi5:catapult`). Where a page's test was the only one of a
package's behaviour, the test lives in the package: the embed page asking before it plays a
package that needs its own code, and `resizer.js` answering a frame that loaded before it, are in
`packages/embed/tests/site.test.ts`; the cmi5 page's are in `packages/cmi5/tests/`.
The skills are source too, tested from `apps/skills`, a project of their own: what they tell an
agent to write builds and plays. For h5p-to-scorm that is its commands, run as it writes them, and
their zips, played as a learner under a stand-in LMS with real content. h5p-author's own code is
the author package's, tested with it. The playback test plays the quiz in the verifier's preview,
the page the skill hands a person to review it in, in Chromium only; the player's own suite covers
the engines. Each skill's front matter is held to what a YAML parser reads, and its name and
description to the Agent Skills limits (`front-matter.test.ts`): one that does not parse is a
skill that skills.sh and a chat's upload do not list.

The app's tests follow the same variable (`apps/demo/tests/engine.ts`; `tests/harness.ts`
starts the dev server and the second-origin package host and waits on the element for all of
them), and `pnpm test:engine` runs them after the player's suite, so the `engines` job covers the
app too. Four differences between engines are built into them: WebKit, as Safari does by default,
passes over buttons on Tab and reaches them on Option-Tab; WebKit's private profile (the one
Playwright gives a page, and a Safari private window) refuses a `File` in IndexedDB, so the app
keeps no copy of a file there and asks for it again, and the test of the copy runs in a profile on
disk; Firefox's own Back passes over a step a page wrote before anyone interacted with it, which is
home when a link opens the app, so the test goes back from script, as the bar does; and Firefox
closes a top-level page Playwright opened when cmi5's Exit asks, which Chromium does not. Three app
tests are Chromium's alone: file handles, and the private profile that keeps a reference to a file
rather than its bytes.

## Testing

Unit tests cover the pure logic: name normalisation, range parsing, chunk arithmetic, strategy
selection, the CSP and the generated frame document in the player, the writer, remux and
policy in `packages/normalize`, and the content upgrade, the content check, the translations'
rules and the choice of language in `packages/runtime`, that package's only tests. They are fast
and are where a rule belongs. Both test tsconfigs have `allowJs`, so tests can import the `.mjs`
scripts; those are typed through JSDoc and not checked. The player's browser suite has no
`index.html` behind its dev server (the pages live in the demo), so a missing file is a `404`
there, not the SPA fallback's page; the "page instead of an archive" case is the generated
`html-page.h5p` fixture.

Browser tests drive the real element in Chromium, and in CI in Firefox and WebKit too (see
*Commands*). They are the only place the interesting parts
exist at all: a worker serving a `206` assembled out of cache chunks has no meaningful behaviour
outside a browser. Two things to know when writing them:

- **The test page is not controlled by the worker.** Its scope is `/src/h5p/` and the test page is
  not under it, exactly as a host page is not. A `fetch` of a virtual URL from the test realm goes
  to the network and 404s. Use `frameFetch(player, url)` from `tests/browser/utils.ts`, which
  fetches through the frame, the client the worker actually controls.
- **State carries between tests.** Caches and the `packages` table survive; `play()` replaces the
  document body, which disconnects the previous element and terminates its Jobs worker mid-job. A
  test that needs a cold load must call `clearPackageCaches()`.

`segmented.h5p` is `large-deflated.h5p` with media that does not compress: 20 MB of zeros deflate
to 20 kB, which is never fetched in segments, so only this archive takes `segmentedStream` end to
end. The slow-link test in `tests/browser-emulated/` throttles the browser to 1 MB/s and expects
the first bytes of it inside eight seconds.

`/compressing/<fixture>` is the dev server standing in for GitHub Pages: `Range` honoured, CORS
open, and the archive gzipped (ranges included, cut from the gzipped copy) whenever the request
accepts gzip, which a browser's plain `GET` does and its ranged requests do not. In the suite it is
same-origin, so every header is readable and the probe never needs its size fallback there; the
browser test pins the two lengths the same archive answers with, and the unit test covers the
fallback against headers filtered the way CORS filters them.

`/counted/<fixture>?log=<id>` is a host that honours `Range` and writes down the `Range` header of
every request it takes; `/counted/__log?log=<id>` answers them in order. `range-requests.test.ts`
counts what a load costs with it, so the requests an index read takes cannot creep back up: the id
makes each load a package of its own and keeps cases apart.

`/stalling/<fixture>?rate=<bytes per second>` is a host with an outage switch: `Range` honoured, the
body paced, and `/stalling/__outage?ms=<n>&mode=silent|reset` takes it away for a while: every
response in flight goes quiet and new requests wait, or every response in flight is destroyed and
new requests get a `503`. It is how the browser suite drives an extraction across a link that
drops, without CDP, so it runs in the ordinary `browser` project, where files run in parallel, so
each file names a host of its own with `&host=<name>` on the archive URL and on the switch (the
switch is per host, not one timer for the server).

`large-deflated.h5p` carries `content/media/unused.bin`, large and deflated and referenced by
nothing. It is the only way to tell a prefetch from a demand fetch: the fixture's own
`big.bin` is rendered as a video by the test library, so the runtime requests it either way.

Fixtures are generated (`scripts/build-fixtures.mjs`) rather than committed, because two of them
need entries no ordinary zip tool will write: a path traversal, and 20 MB of media to take the
slice and chunk paths. The script also writes `public/fixtures/pack/`, a library pack of three split
by the real `splitPack` (the fixture content type at 1.2 with its upgrade steps, which append each
version they pass to the message, its sub-content type at 1.1 and the extra library) and
`pack-tampered/`, the same with one hash wrong in its index; `tests/browser/pack.test.ts` plays
against them through `pack-base`. jsDelivr's copy, the element's default, is never reached from
the suite. The script clears only the archives it owns, so a real `.h5p` dropped into
`public/fixtures/` to try against the demo survives `pnpm dev`.

For a manual check against a real, fully bundled package (eight libraries, a genuine H5P content
type), the h5p-standalone repo ships one:

```bash
curl -sL -o packages/player/public/fixtures/real.h5p \
  https://raw.githubusercontent.com/tunapanda/h5p-standalone/master/test/h5p-test.h5p
```

## Learner journeys

`apps/journeys` answers real content types as a learner does and checks what they then do: the
score in `finished`, the statements, and the state a reload with `resume` brings back. The sweep
below says that each of the pack's types starts; a journey says that one of them works.

- **A journey is written from the content type's own script, read first.** What a type scores,
  what a wrong answer costs, when it offers Retry and what it saves are in its script, not in the
  labels of its fields, and each case names one of them: "takes a point off for each wrong answer,
  and never goes below nothing". Nine things only the scripts said: Question Set offers Finish
  only once every question has an answer; True/False unchecks an answer in a timeout of its own;
  an Interactive Video reports a result only on Submit, on a submit screen that H5P's editor gives
  a new video (#317) and a video with no question never shows, and counts an answer chosen but
  never checked; Course Presentation reports each time its summary slide is drawn, and never
  without one: where the author hid it, or in a deck with no task; Drag and Drop takes a point
  off for an element that belongs in no zone wherever it is dropped, and counts an element with
  endless copies once for each zone it belongs in; Column reports only once every task on it has
  a result, then again each time one is checked, and never for a page with no task;
  Interactive Book counts a chapter done once each of its tasks has an answer, checked or not, and
  reports its own result only from Submit Report on its summary, which it offers only where the
  host takes reports (`reporting`); Image Hotspots lays a spot's words over the other spots, so
  one is open at a time; and Dialog Cards, in repetition, brings into the next round every card
  got wrong and half of those got right once. What slides is waited for: a book's chapter, its
  summary too (#357), a spot's words (300 ms, its spot deaf till then) and the card before the one
  in front, whose own Turn is still on the page.
- **The package is built in the test by h5p-author, from a short source**, so the test knows the
  right answers. It plays against the repository's copy of the pack, on a page the verifier's
  server serves (`tests/harness.ts`), with no network. Each play has a browser profile of its
  own, and a learner who comes back reloads in it, once the device holds what the element last
  said it saved: it says so as the write starts, and a reload that beats the write comes back to
  an empty task. A write held back 100 ms fails a case as CI's Firefox once did.
- **The browser acts at a learner's pace**, 60 ms an action. A question rebuilds its buttons for
  150 ms after a press, and a click inside that, which no hand makes, was lost in Firefox. A drag
  waits until the word and the zone have stopped moving, as a frame that has just changed height
  moves both.
- **A check that something is not there first waits for what comes with it.** A question changes
  its buttons in one call, a tick after a press: Retry is counted once Check has gone.
- **Interactive Video plays the demo's ten-second clip**, which is H.264, and its cases are not
  run in a browser that cannot decode it, except on CI's Chromium lane: Chrome is there, and a
  skip would hide its loss. A case waits for what moves, as a hand would: for Play to be back in
  the bar before it presses a key, since the script moves the focus to a question as it takes a
  pause in; and for the submit screen to be in place before Submit, since it opens below the video
  and moves up 100 ms later. None asks whether the video ended once the screen is up, which can
  stop it a moment before. No case presses a row of the submit screen: from a paused video it
  moves the picture, but not the time shown or the question on screen, until the learner presses
  Play ([h5p/h5p-interactive-video#429](https://github.com/h5p/h5p-interactive-video/issues/429)).
- **They run with a pull request, in Chromium**, when a package they play changes, and in Firefox
  and WebKit with the weekly run (`pnpm test:engine`). Chrome where it is installed, as the sweep
  plays.
- **The cases that drag one word after another are not run in Firefox** (`dragsWords`). A drag
  there selects the text it crosses, and a press on a word inside that selection starts Firefox's
  own text drag: the word is left hanging and its gap empty. Firefox 161 itself, driven over
  WebDriver BiDi in a window, does the same, so it is what a learner meets, not the harness's
  doing: reported as [h5p/h5p-drag-text#231](https://github.com/h5p/h5p-drag-text/issues/231).
  Question Set's fourth question is typed there instead.
- **Two Interactive Video cases are not run in WebKit on Linux** (`saysPlaying`). After a jump,
  WebKit's GStreamer at times plays on with no `playing`, and Interactive Video, still buffering,
  opens no question: going back after a wrong answer misses it (#365). The summary task's case
  failed with it in CI, though its Continue plays without a jump; its cause is not logged. Safari
  plays through AVFoundation, and macOS WebKit passes both.

Covered: Multiple Choice 1.16, True/False 1.8, Fill in the Blanks 1.14, Drag the Words 1.10,
Question Set 1.21, Course Presentation 1.27, Interactive Video 1.28, Drag and Drop 1.15,
Column 1.22, Interactive Book 1.15, Image Hotspots 1.11, Accordion 1.0 and Dialog Cards 1.9.

## The content-type sweep

`pnpm sweep` (`apps/demo/scripts/sweep-content-types.mjs`) plays every runnable library in the
library pack (the hub's 53 content types and two the pack carries as options of others) as a
content-only export against the pack, untrusted and trusted, and fails on one that does not reach
`ready`, throws while booting, or sends other than it did when last recorded. The hub serves no example content, and h5p.org's examples carry
licences of their own and old versions, so each package is made here. 110 plays take about three
minutes locally, five on CI.

- **Content is generated from the content type's own `semantics.json`** by the author package's
  generator, run lenient with the sweep's fill (`lib/sweep-content.mjs`), as H5P's editor saves a
  form: every default, and for a required field without one the smallest value the content check
  accepts: a label as text, the first sample a pattern accepts, the minimum number, the first
  option, a list as long as its `min` or `defaultNum`, the sample image, video or audio. A group's
  own default is its whole value; a group of one field is saved as that field; an optional group
  nobody wrote holds its defaults only and booleans false, as the editor saves one left closed
  (Personality Quiz reads `image.file` from an optional group without looking). A library field
  takes the first option the pack has that is not one of its own parents, filled the same way, or
  the content its default names (Interactive Video's summary task). The media are a grey PNG, a
  second of silence and the demo's Big Buck Bunny clip. `tests/sweep-content.test.ts` holds the
  rules.
- **`apps/demo/sweep/<machineName>.json` says what generation cannot know**, and only that:
  `params` is walked with the semantics, so every field it leaves out is filled in, sub-content it
  names gets its own library's defaults, a list is as long as written and `null` removes a field.
  Some content types need one to play at all (which drop zone an item belongs in, a crossword's
  words that cross, a branching scenario whose nodes reach its end, a game map's stage), and some
  containers and questions have one so that the report shows a real result. `attributes` are the
  element's (`reporting`, which gives Interactive Book its submit button). `pnpm sweep --semantics
  <machineName>` prints a content type's fields for writing one.
- **What a content type sends is held to a record, not judged** (#345). After `ready` the generic
  walk answers what one click answers and presses check, submit, finish and next, each button at
  most three times. `apps/demo/sweep-record.json` has what each type then sent in each mode: the
  statements in order, a part's marked `*`, and each `finished` with its score; no times, and no
  versions, so a pack refresh that changes neither leaves it alone. A run that differs fails and
  names the type, the mode and both results. When the change is meant, `pnpm sweep --record` writes
  it, and the record's diff goes in the pull request that caused it. The record says what a type
  sent, not that it is right, and there are no per-type steps. #343 changed it for 40 of the 55
  types, and nothing failed. What was measured of `finished` is under *`finished` is the content's
  result*.
- **The sweep's page draws the same random numbers each run.** Without that one type of the 55
  varied, Image Sequencing, which shuffles its cards and has no setting against it: 0/3, 1/3 or 3/3.
  The rest sent the same in six CI runs of one day, in four weekly ones, and on a Mac.
  `tests/sweep-record.test.ts` holds the comparison.
- **It plays in Chrome where it can**: Playwright's Chromium cannot decode the H.264 clip. One
  browser context, so the pack is downloaded once; four plays at a time.
- **It runs in CI** (`.github/workflows/content-types.yml`) every Monday, by hand, and on a pull request that
  changes the player's source or build, the runtime, the pack, the author package's `lib/` or the sweep, with the
  report as the run's summary and the packages and screenshots as an artifact; and the pack's
  monthly refresh and the core's weekly one each run it against the new pack or core and put the report in
  their pull request. Its description says whether a type failed to play, or every type played and
  some sent other than what is recorded. GitHub holds the CI of a pull request a workflow opened until a maintainer
  approves it, so each starts CI on its branch (`gh workflow run ci.yml`): every package in Chromium, and the player's browser
  suite, the app's tests and the learner journeys in Firefox and WebKit.

Not covered: any content a type can hold beyond the one generated or written, every engine but
Chromium, what the 14 types that send no statement do, and whether a type's result is right, which
the report shows and nothing checks.
