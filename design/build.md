# Build, types and publishing

The artefacts and how each is built, the declarations of the plain-JS packages, publishing, and the Node versions.

## Build shape

Three artefacts, built three different ways, because they are consumed three different ways:

| Artefact | Built by | Why |
|---|---|---|
| `dist/h5p-player.js` | Vite library build | An ES module the host imports |
| `dist/h5p-sw.js` | esbuild, IIFE | Registered by URL; has to run on a site with no build step |
| `dist/h5p-sw-mount.js` | esbuild, ESM | For hosts that enforce one worker per origin |
| `dist/h5p-jobs.js` | esbuild, IIFE | The Jobs worker as a file, for a page whose CSP refuses a `blob:` worker |
| `dist/h5p-plan.js` | esbuild, ESM, not minified | The player's library rules and its JSON limit, `./plan`, for the packages that write what it plays; the build fails if zip.js gets in |
| `packages/embed/dist/scorm-page.js` | esbuild, ESM | The SCORM page's script for a written site, which has no bundler: zip.js and the player's `./plan` inside, zip.js's licence in its header |
| `packages/mcp-app/dist/` | Vite, `vite build` in the package | The play page the card frames and the build page, with the player, runtime and pack as files in the `assets/` they share, for a host to serve as a folder |
| `packages/runtime/dist/` | `packages/runtime/scripts/build.mjs` | The H5P core from `vendor/h5p-core/`, its scripts joined and minified under a licence header, its stylesheets rebuilt to stand alone, and the boot script; a package of its own, GPL |
| `apps/demo/dist-demo/` | `apps/demo/scripts/build-demo.mjs` | The hosted demo: the pages, and `dist/`'s layout at the site root |

The Jobs worker ships twice. `vite.config.ts` bundles it with esbuild into a string behind
`virtual:h5p-jobs-worker`, and the element spawns it from a `blob:` URL: one fewer file for a host
to deploy, and the only way a host on Setup B, with the element on a CDN, gets it with nothing
copied. And `build-workers.mjs` writes the same entry as `dist/h5p-jobs.js`, which the element
names with its own literal `new URL`, so a bundler emits it like the Service Worker. A policy with
`script-src 'self'` and no `worker-src`, or `worker-src 'self'`, refuses the `blob:` worker, and
nothing could download or extract. `JobsWorkerHandle` tries the scripts in turn (`blob:` first,
then the file; a `jobs` attribute's URL first, then `blob:`) and takes the next on either way an
engine refuses: Chromium throws from `new Worker`, the spec has an `error` event once the load has
failed. Messages posted to a worker whose script never loaded are dropped, so the worker posts
`JOBS_READY` once its listener is in and the handle holds every job until then; with every script
refused, each job is answered `failed` with `no-worker`, so a download rejects instead of waiting
for ever. `jobs` exists for the violation report: a policy that refuses `blob:` logs the attempt,
and a security team reading `report-uri` would see it on every load. `worker-policy.test.ts` adds
a `<meta>` policy to its own test frame; `jobs-worker-handle.test.ts` pins the order and the
failure.

**The frame's boot script is a file of the runtime package, not a string in the worker.**
`packages/runtime/src/frame-boot.ts` is built by that package's `scripts/build.mjs` to
`dist/frame-boot.js`, and `frame-document.ts` names it with `<script nonce src>` beside the
per-package configuration in a `<script type="application/json">` block, so the script is the
same bytes for every package and the JSON needs no nonce. It is the one piece of our code that runs
in the H5P document and calls the core's API, so it ships with the core under the core's licence
(see *Licensing*), and the MIT worker only names it. Two consequences: the JSON block and the
messages the script posts are a contract between two packages, which is why the player names the
runtime as an optional peer dependency; and a record written by an element before 0.5 has no
`bootJs`, so `bootScriptUrl` looks beside `mainJs`. The unit tests that pin the script's behaviour
read the runtime's source as text.

**The element is minified after Vite, in `build-workers.mjs`.** Vite leaves an ES library's
whitespace and comments alone on purpose: esbuild drops `/* @__PURE__ */` annotations when it
minifies whitespace, and a consumer's bundler tree-shakes a library by them. This module
registers the element on import, so nothing in it can be shaken out and nothing is lost by the
extra pass.

**A host's bundler copies every file; nobody copies anything by hand.** Each package names each
file it ships with its own literal `new URL('./file', import.meta.url)` (the element its worker
and `h5p-jobs.js`, the runtime's generated `index.js` the two runtime scripts, `frame-boot.js`,
`l10n.js`, `h5p.css` and the twelve text fonts) because that is the one shape Vite, Rollup and
webpack 5 emit as an asset and rewrite. A directory (`./frame-assets/` plus a name at runtime)
cannot be emitted that way, and neither can a file that reaches a sibling by a relative URL, since
each asset lands under a hashed name of its own. So the runtime's build rebuilds the core
stylesheet: the icon fonts and the throbber, 30 kB, are inlined as data URLs; Inter and Open Sans
are taken out, copied to `fonts/`, listed in `MANIFEST.json`, and declared by the frame document
(`fontFaceRules`) against the URLs the host resolved and stored in `FrameAssets`. **The element
names no runtime file statically**, since the runtime is not in its package: a bundled host hands
the runtime's `runtime` export to the `runtime` property, a CDN host sets `assets-base`, and the
default, `frame-assets/` beside the element's script (the layout of a served `dist/` with the
runtime copied in, which the demo site and the verifier serve), is resolved against the worker's
URL, which is beside it too. Against `import.meta.url` it was a variable only in the source: esbuild
folded the constant into the call, and webpack and Turbopack fail a host's build on a static URL
they cannot resolve (`Can't resolve 'frame-assets/'`, in every Next.js and webpack 5 build of
2.0.0). `build-workers.mjs` now refuses to write an element whose static URLs name anything but a
file of `dist/`. The player's `src/frame-fonts.ts` keeps the font *names* for the `assets-base`
and default cases, written by `sync-h5p-assets` from the runtime's manifest so the two cannot drift
within one checkout. The fonts are not inlined because twelve faces made a 1.4 MB sheet, fetched
whole for the one or two faces a page renders, and the runtime does not wait for its stylesheet, so
the content would be at `ready` still unstyled. Declared in the frame, the browser fetches only the
faces in use.
Four consumer traps. Vite's dev server pre-bundles the element into `node_modules/.vite/deps/` and
rewrites the URLs to files that are not there; `unbundled()` points such a URL back at the
package's own `dist/`, which Vite serves, and the runtime's `index.js` carries the same helper for
its own package. And Vite runs every `.js` it serves through import analysis: zip.js's one
`import(codecURI)` made it prepend `import … from "/@vite/client"` to `h5p-sw.js`, a syntax error
in a classic worker. The worker build (`noCodecImport` in `scripts/lib/worker-bundle.mjs`) replaces
that call, which a Service Worker may not make anyway and our `configure` never reaches.
Turbopack rewrites a static URL to a path (`/_next/static/media/…`), not a URL: `new URL(path)`
threw in the element, and the frame document left the fonts out, since `fontFaceRules` takes only
an absolute one. `unbundled()` therefore resolves every address against the page. And webpack runs
a host's loaders over a file named by `new URL`: under the usual `style-loader` and `css-loader`
rule `h5p.css` was emitted as 1 kB of JavaScript, and Next's webpack emitted it empty with its
rules on the host page, so the content played unstyled. The runtime's `exports` therefore has a
`webpack` condition, `index.webpack.js`: the same generated module with `-!` before each path,
which turns a host's loaders off and keeps the asset type (`!!` drops the type too, and webpack
then parses a font as JavaScript). The element has no such condition: its two workers reached the
browser byte for byte in `next dev --webpack`.

**The element does not carry zip.js, and neither does the Jobs worker string inside it.** The
element probes a source and never reads an archive, and zip.js has module-level side effects
Rollup cannot drop, so the reader bridge lives in `source-reader.ts`, apart from `source.ts`. The
Jobs worker is told where each entry is instead of reading an index (*The Jobs worker carries no
zip.js and reads no index*, in [storage.md](storage.md)). zip.js is in the two Service Worker
scripts only.

**Shipped strings carry no comments.** The frame's `<style>` block is explained in TypeScript
comments beside the constant, not inside it; a comment inside a template literal survives every
minifier and ships with every response. The element's shadow CSS is the exception that proves
it: it is a `.css` file imported `?inline`, which Vite's CSS pipeline minifies for the build, so
its comments live in the file. The frame's four rules stay a string because the Service Worker is
bundled by esbuild behind Vite's back, where a `.css` import would need a plugin of its own to
save sixty bytes a response.

In dev the same plugin file serves the Service Worker at any path ending in `/h5p-sw.js`, so
`new URL('./h5p-sw.js', import.meta.url)` resolves in dev and in a consuming app alike. **esbuild
bundles both workers behind Vite's back**, so the plugin has a `handleHotUpdate` that invalidates
the virtual module when anything under `src/` changes. Without it the page keeps running a worker
bundle that no longer matches the source. The boot script has no such hook: it is a file under
`public/frame-assets/`, so a change to `packages/runtime/src/frame-boot.ts` needs
`pnpm sync:assets` in the player (or `pnpm dev` again).

## Types for the plain-JS packages

The normalizer, the verifier, the embed package and the author are JavaScript with JSDoc, and
their documented API ships with declarations generated from it: `tsconfig.json` checks `lib/` (and
`site/embed.js`) with `checkJs`, `tsconfig.types.json` emits the entries' declarations into
`types/` with `stripInternal`, and each `exports` entry names them under `types`. `pnpm types`
writes them, deleting the folder first, since `tsc` never removes a declaration whose source
went; `typecheck` and `prepack` both run it. Four rules, with TypeScript 7:

- **A top-level `@typedef` is always exported**, and `@internal` on one does not strip it. Worse,
  its comment counts among the leading comments of the next declaration, which `stripInternal`
  then drops: an `@internal` typedef above a public function takes the function out of the
  declarations and leaves the typedef in. A type only the code needs is written inline, derived
  (`ReturnType<typeof headerRules>`), or declared inside the function that uses it, where it is
  local. `@internal` goes on functions and classes only: the helpers each entry exports for its
  tests (`contentChanges`, `parseOrigin`, `orderEntries` and the rest).
- **`tests/package-types.ts` imports the package by its own name**, so it resolves through the
  `types` condition. Without `types/`, TypeScript falls back to the JavaScript through `default`
  and finds the internal helper, so the file's `@ts-expect-error` on that import fails: the check
  cannot pass on anything but the published declarations.
- **A package's `typecheck` writes the declarations it reads first** (#261). The workspace
  links a package to its neighbours' folders, where `types/` exists only once something wrote it.
  Without it, TypeScript falls back to their JavaScript and checks it under this package's own
  `lib`, so the verifier's page code fails mcp's Node-only check for `window` and `document`.
  `pnpm -r typecheck` and CI run in dependency order and never showed it; a publish runs only the
  packages it releases, and mcp 0.4.0 stopped there when verify was not among them. So mcp's
  `typecheck` runs the author's and the verifier's `types` before `tsc`, and every `types` that
  reads the player's declarations builds them first (`tsc -b` in packages/player), as the
  author's always has. Each package's `typecheck` passes alone with no `types/` anywhere.
- **The player's relative imports name their file, `./shared/protocol.js`**, as cmi5's do.
  `tsc` copies a specifier into the declarations as written, and `node16`/`nodenext` resolution
  follows only one that names its file, so a specifier without `.js` leaves what came through
  `types/`'s own imports (`PlayerErrorDetail['code']`, `missingLibraries`, `ReadyDetail['source']`)
  `any` to such a caller with `skipLibCheck`, and an error without it; under `bundler` everything
  is typed. Vite and esbuild take `.js` to the `.ts` beside it, so the bundles are the same code.
  `tests/package-types.ts` is the player's check, compiled by `tsconfig.consumer.json` on
  `nodenext` with `skipLibCheck` off (`skipDefaultLibCheck` on, since the DOM and WebWorker libs
  clash when checked together) and kept out of `tsconfig.test.json`, where the source's
  `H5PPlayerElement` would meet the declarations' one. `sync-h5p-assets` writes the `.js` into
  the generated `pack-index.ts` too. The player's bundler resolution says nothing about a new
  import without one: the check catches it only where the public types reach it.

## Comments

**A comment is two lines at most, and says why** (#288). What the code does is the code's to say;
the reason, the rule's name or the issue's number goes in the comment, and the rest in this folder.
A JSDoc block's description is held to two lines and so is each tag; the tags and their types stay,
since the plain-JS packages take their types from them. A licence notice is kept whole, and a
line comment a tool reads, such as `@ts-expect-error` or `v8 ignore`, is not counted.
`scripts/comments.mjs` (`pnpm comments`) lists every longer one, and CI's `checks` job runs it. It
reads tracked code, styles, pages and workflows, and skips vendored code, build output and
hand-written `.d.ts` files, whose comments are what an editor shows.

## Lint

**`pnpm lint` passes: oxlint, with its type-aware rules** (#325). The type-aware rules run on
tsgolint, which is built on TypeScript 7's own compiler; typescript-eslint's take TypeScript below
6.1. The rules are oxlint's correctness set, the promise ones above all (`no-floating-promises`,
`await-thenable`): a promise meant to run on its own is marked `void`. `no-misused-promises`, which
oxlint keeps out of that set, is on by name, without its check of arguments: an async handler for a
server, a listener or a timer is meant, so an async callback given to `forEach` is not caught. A
rule wrong for this code is off in `.oxlintrc.json`, with the reason, and a single wrong finding
is disabled on its line, with the reason after `--`. Warnings fail. There are no style rules and no
formatter. It skips H5P's vendored core, lz-string as shipped and the pack's generated index. CI's
`checks` job runs it after the type check, whose declarations the type-aware rules read; on a fresh
checkout, run `pnpm typecheck` first.

## Docs

**A doc is short, and true to the code** (#289). The READMEs, the licence notices, `docs/` and the
demo's pages are for people integrating the packages: what to do and what happens, with no history
and no retelling of this folder. Every claim is checked by running the command or reading the
source; where a doc looks wrong, the code settles it, never a comment or this folder's account of
it.

**The docs come from the code, never the other way round.** A doc that disagrees with the code is
changed. Code that looks wrong is reported and left alone: a sentence in a doc is not evidence of
what the code should do.

**`pnpm docs:check` holds the docs to what a script can read from the code** (#350).
`scripts/docs.mjs` lists each place where they disagree, and `docs.yml` runs it on every change, a
change to the docs alone included, which `ci.yml` starts no run for. It needs Node and git, no
install. It checks that:

- a link into the repository reaches a file, and its fragment a heading there;
- no file names the repository as it was before its rename;
- every package is in the README, `SECURITY.md`, both issue templates and `AGENTS.md`, and a count
  of the packages and apps is right;
- a `pnpm` script, a package of ours or a skill that a doc names exists;
- a command's README and its usage text name the same options;
- `docs/libraries.md` and the embed command give the pack's sizes as `parts/index.json` has them;
- a version a doc or a page pins one of our packages at is the one its `package.json` has, so a
  bump changes the pins in `docs/setup.md`, the runtime's README and the demo's setup page in the
  same commit. A pin on main then names a version npm does not serve until `publish.yml` has run;
  by hand, the pins were left a version behind twice in a month (2564304, 950f152);
- `docs/api.md` names every attribute the element reads, and every state, progress phase and
  error code.

It skips vendored code, build output and the changelog. The skill's type files are read, since
only their second half is generated and the first is written by hand. A check
that can no longer read its source, as when a type is renamed or a file moved, is a miss that
names it, never a pass.

**What a script cannot read, a reader checks, against the sources `scripts/docs.json` gives each
doc.** The map names, for every README, `docs/` page, policy and skill, the files that decide what
it says: a path, a path ending in `/` for all below it, or `*` for one name. The check fails for
such a doc with no entry and for a path that is gone, so the map cannot go stale unseen.
`pnpm docs:check --changed [commit]` lists each source a change touched since the branch left
`origin/main`, or since the commit given, tests left out, with the command that shows its change
and the docs that describe it. A change already pushed to main is not after that line, so an
answer of nothing names the commit it looked from. With no `origin/main` and no commit given it
refuses, since `HEAD` in its place would answer nothing for a branch's commits. `--all [doc...]`
lists every doc with its sources, or the docs named, and refuses a name the map has no doc for.
The reading itself is the `docs-check` skill, in `skills/` beside the
ones for people integrating the packages, since `.claude/` is each person's own and not in the
repository: each finding cites the line of source that decides it, and is checked a second time
before a doc is changed. A copy of a claim under `design/` is reported, not changed, since there
the design may be what is right. The skill is marked `metadata.internal`, since `npx skills add`
offers what `skills/` holds: `skills` 1.10.1 offers it to people integrating the packages without
the mark, and with it only when asked for by name.

**A scan goes one doc at a time, each finished before the next.** Every doc with its sources is
292 KB of docs and 1.6 MB of code, more than one reader holds at once, so the skill's scan reads,
checks and changes a doc before it opens the next, and takes the docs to scan by name. A scan of
the whole repository is several such scans, a package or a folder each.

The reasons, from 2026-12-04. Two scans by hand found 9 stale claims and then 15 more, so a scan
finds what it happens to read; the second reading is there because 4 of those 15 were wrong. The
script checks what both scans checked by hand each time: links, names, lists, options and sizes.
Phrases of history ("up to 0.9", "no longer") stay with the reader: a pattern for them flagged 16
lines, 7 of them wrongly (another library's version, "loaded now") and the other 9 kept on purpose.

The skill's wording was measured on the weakest model, in a clone seeded with a changed default,
a changed option default and a removed option, beside a refactor nobody could notice, and scored
by the files each run left. Two wordings:

- Docs first, each with its sources, and a finding dropped where the code looked wrong. Of 2
  runs, one read the docs of one source and passed over the six of the other; both left the check
  failing over an option that the seed declared and never read, which they judged unfinished.
- Source by source, a line for each change a person could notice before any doc is read, a line
  for each doc read, and the code never judged. 2 of 2 changed all five docs, left the copy under
  `design/` and the code alone and ended with the check passing, in 22 and 32 tool calls. The
  refactor changed nothing under either wording, in 5 tool calls and then 4.

A third round measured the commit to look from and the scan. The same change left uncommitted,
and committed and pushed and asked of as "my last commit", had all five docs changed each time,
in 24 tool calls. Two scans of five named docs, seeded with four wrong numbers and a sentence of
history, with one doc left clean, each put the five right, in 45 and 58 tool calls. One of them
changed two claims more, both true to the code and neither seeded: a statement released while
the page is hidden carries no revision, and the message for a package missing some of its
libraries.

The map was held against the history: 203 times a `feat`, `fix` or `perf` commit changed a doc
beside code, four docs at most. The code was a source the map gives that doc in 163 of them, and
in 172 once the sources that showed were added: the runtime's boot script for the API and resume
pages, the element for `docs/untrusted.md`, the author's library for both MCP servers. The other
31 are version numbers, folders since moved and docs changed in passing.

The docs those tests had not read were then scanned whole: ten scans of one to seven docs each,
21 to 56 tool calls a scan. Four found nothing. The other six raised 20 findings, each then held
against its source line by hand. 14 were drift and are fixed: a title's limit in bytes and not
characters, media formats a list left out, an encrypted entry said to be noted where it stops the
run. Five were history, and four of them went, the notices' too. The fifth stays, since it says
what happens now: npm on an older Node still installs an embed from before 1.0. One finding said
the same as the doc in other words, and was dropped. Two scans named sources the map lacked for a
doc, since added.

A review of the pull request raised 14 comments, 11 apart from repeats, and ten held. The check
took `1.2 MB` as said by a line saying `11.2 MB`, `--all` passed over a name the map lacks, and
`--changed` answered nothing where `HEAD` stood in for a missing `origin/main`. Three docs gave
the normalizer's `revision` as the whole of `context.revision`, which the libraries' part follows,
and two said a damaged entry stops a run that never reads it. The skill's first step said to
change the file a line names, and a line can name code: with a pack size seeded, a run on the
weakest model changed the doc, left the embed command's usage text and reported it, in 23 tool
calls. The eleventh asked for a run on every branch's push, which checks a pull request twice.
Its second review held three more: the skill's type files were out of every check, so a change to
the author's media list listed none of the four that name its formats; a map that has moved, and
a fragment such as `#%`, stopped the check with a stack trace.

**The README shows the product in pictures, each one re-made when what it shows changes.** They are
in `docs/media/`. The header, `player.webp`, is the site's `/embed` playing a course presentation
from `apps/demo/scripts/readme-presentation.json`, recorded from its first slide with a drawn
pointer, and `scorm.png` is the SCORM page without the site's header: both are made from the built
site by `pnpm demo:media`. It also draws the link cards under the introduction, `card-*`, light
and dark from `apps/demo/scripts/readme-cards.html`: drawings, not screenshots, so a page's change
leaves them true. The diagrams,
`playback.svg` and `toolchain.svg`, are exported by hand from their pages in `design/diagrams/`. Those of a chat app, `chat-*`, are captures made by hand, since a
chat cannot be scripted, cut down to the conversation so that no account shows. The offline app's
and the extension's are the ones their own commands render.

## Publishing and Node versions

**The packages are published from CI, by trusted publishing** (#246). `publish.yml` is run by hand
from main, in the `npm` environment, once the bump is pushed (`gh workflow run publish.yml`). It
publishes every package whose version npm lacks, as `pnpm -r publish` finds them: in dependency
order, one at a time, passing over a version npm has. npm takes the ID token GitHub gives the run
in place of an access token, so none is stored, and records each package's provenance, the run and
the commit its tarball came from. Each package's trusted publisher on npmjs.com names the file and
the environment, and ticks `npm publish` under Allowed actions: one created after 2026-09-03
allows only `npm stage publish` until it is ticked, and the registry refuses a publish with "403
OIDC permission denied for this action" after the token exchange has worked (the second run, on
2026-11-19). A new one expires unless a publish through it succeeds within 2 days. pnpm publishes
through npm, which takes that token from 11.5.1, so the job runs Node 24. A publish by hand, with a
one-time password, still works and records no provenance.

**A package is published only once npm serves what it depends on** (#253). npm takes a version in,
then processes it before it serves it. In release 1.7.0 that took 1 to 4 minutes for most packages
and 14 for the 31 MB library pack. The release took four runs, since each check that a dependency
is on npm failed on one published moments before. Two kinds of check now wait while npm processes:
- `scripts/published.mjs`, in the `prepublishOnly` of every published package that names another
  by `workspace:` outside `devDependencies` (verify, embed, author, mcp and mcp-app), checks each at the
  version the workspace has;
- the three checks of what a package pins, the player's pack and embed's and the author's, use its
  `served()`.

Both ask again every 30 s after a 404, a server error, or a request that failed, timed out or
could not be read. The checks in one script share one wait of `H5P_PUBLISH_WAIT` minutes, which
`publish.yml` sets to 30, twice the longest seen. By hand and in a dry run it is 0, and the check
says at once what a 404 means. From npm, it does not serve the version: not published, or still
being processed. From jsDelivr, the pack there has no `parts/index.json`. After any other failure
the check stops and prints that the version could not be checked, which says nothing about whether
it is there, and to run the publish again. Each request, its body included, is cut at 30 s: one to
npm hung for over 5 minutes.

A publish of the player runs its `prepublishOnly` (a check that the pack it names is on npm,
typecheck, the unit suite and the build) so a broken tree cannot ship; the browser suite is left out because it needs an installed
Chromium. Firefox, WebKit and the slow browser files run only in CI's weekly run and a run by hand,
so before publishing the player, run CI by hand on main (`gh workflow run ci.yml`) and wait for
green. Then `prepack` copies the root LICENSE into the package, which is where npm takes it
from. The player's README is its own, `packages/player/README.md`, since the root one is the
toolkit's front page. The repository sets no `ignore-scripts`, so `prepublishOnly` runs; pnpm 10 blocks
dependency scripts by itself. The build deletes `types/` and the TypeScript build info first:
`tsc -b` never removes a declaration whose source was deleted.

Use Node 22 LTS or 24 LTS. Vitest's `engines` covers `^22.12 || ^24 || >=26`, so an odd-numbered
release such as Node 23 prints an engine warning on install. It is only a warning and the suite
runs, and no patched Vitest accepts Node 23. The workspace's own `engines` is `>=22.12`, the floor
of the tools it builds and tests with. The commands (normalize, verify, embed, author, mcp and mcp-app) need
Node 22: Node 20 is past its end of life and CI runs 22, so `>=20` was a claim nothing tested. The
browser packages (the player, the runtime, the libraries and cmi5) keep `>=20`: nothing in them
runs on Node, and a higher floor would only fail the install of a host still building on 20 under
Yarn 1 or `engine-strict`, for no gain. Given no version, npm installs the newest one whose
`engines` match the running Node, so on Node 20 an unversioned `npx @missing-elements/h5p-embed`
quietly installs an old release that writes an old player's site. Every documented command
therefore names `@latest`, which npm installs on any Node with an `EBADENGINE` warning, and says
Node 22 beside it.
