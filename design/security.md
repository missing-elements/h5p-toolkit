# Untrusted packages and security

What keeps a hostile package in its place: entry names, the untrusted default and `trusted`, the content check, the frame's policy and its messages. The code: `packages/player/src/shared/entry-names.ts`, the reader opened untrusted, the policy in `src/sw/frame-document.ts`, and `packages/runtime/src/content-check.ts`.

## Invariants

- **Entry names are rejected, never sanitised.** `normalizeEntryName` returns `null` for anything
  that cannot be a plain relative path. Stripping `..` would let `content/../h5p.json` shadow a
  real entry. zip.js is called with `filenameValidation: 'tolerant'` on purpose: its own check
  refuses the *whole archive* over one bad name, and we want per-entry rejection so a legitimate
  package with one hostile path still plays.
- **The traversal check that matters is the one on archive names, not on request paths.** A URL
  can never carry `..` to the worker — the URL parser collapses `..` and `%2e%2e` alike before
  the request is made. `normalizeRequestPath` still decodes before validating, as defence in
  depth, but the attack it is named for arrives through the central directory.
- **An entry inflates no further than the size its archive declares, and the worker parses no JSON
  over 16 MB.** zip.js refuses an entry that runs past its declared size. The native
  `DecompressionStream` knows none, and extractions, the warm and an archive still downloading
  inflate with it: `inflated` counts the output, a stored entry's too, and fails it with
  `bad-archive` (`heldTo`). Unheld, 65 kB inflates to 64 MB under a declared 10 bytes and is
  stored as complete; without end, it fills the store, and each refused write evicts another idle
  package. `PackageReader.json` refuses, unread, an `h5p.json` or `library.json` that declares or
  carries more than `PARSED_MAX_SIZE`, since parsing holds it whole in the Service Worker and a
  few kB inflate to gigabytes; a `content.json` over it is treated as one that cannot be parsed,
  and the addon scan passes over such a `library.json`, as over one that does not parse. The
  largest `content.json` of 89 real packages is 150 kB. h5p-author's read refuses an `h5p.json`
  or `content.json` over the same number, unread, and h5p-embed's `readPackage` refuses each JSON
  file it parses, but drops an own `library.json` as the player does; `./plan` exports the number (#382);
  h5p-mcp-app's play and build pages hold a link's `#source=` to it in UTF-8 bytes, as it inflates.
  The archive's index is read at `DIRECTORY_MAX_SIZE` (16 MB) at most. zip.js reads the central
  directory in one call, at the length the end record declares, and an end record can declare the
  whole file as the directory: the Service Worker then read the whole archive into memory.
  `SourceReader` refuses a longer read as `bad-archive` (`source-reader.test.ts`). The largest
  index among the 91 packages in `public/h5p-test-files` is 306 kB, of 3,625 entries, measured
  with Python's `zipfile`. Not bounded: an entry of an honest, enormous size, which is
  a large package like any other and evicts idle ones to fit, unless it is more than the origin
  may hold at all (*Nothing is evicted for what the origin could never hold* in storage.md).
  `tests/unit/declared-size.test.ts`
  holds each path, and `jobs-worker.test.ts` the extraction through the real worker. A stored
  entry goes out as it lies, sliced from the source, so it is refused unread when its two sizes
  differ or it is encrypted (`storedAsDeclared`): a longer declared size was sliced on into the
  entries after it, and an encrypted one was served as its ciphertext. None of the 343 stored
  entries in the 91 test packages and the pack is either (`package-reader.test.ts`).
- **An untrusted package plays as data, and every package is untrusted unless the page sets
  `trusted`.** This matches what lets the CMS plugins accept packages
  from authors: they install library code from an upload only for a user who may update
  libraries, keep `content/` to a list of file types, and filter every field against the
  library's `semantics.json`. An element without `trusted` puts `untrusted: true` in the record
  (the old `untrusted` attribute is not read), and the worker opens the reader with it (`servedWhenUntrusted`): the package serves `h5p.json` and,
  under `content/`, only `H5PCore::$defaultContentWhitelist`'s types — images, audio, video,
  fonts, office documents, subtitles, JSON, no `.js`, `.css`, `.html`, `.svg` or `.xml`.
  Everything else it carries is withheld, its library folders above all, so the libraries come
  only from `libraries`, which defaults to `pack` in this mode, since nothing could play it
  otherwise. The bundle is the host's choice and is exempt (`role: 'libraries'` is never opened
  untrusted). The role is the shared row's, which the last registration of the archive wrote, so it
  exempts only a reader opened with no load key, which is how a bundle is registered and attached:
  a page that played an archive untrusted while another player named it as its bundle had the
  first load's reader opened trusted once the worker restarted (`worker-stopped.test.ts`). The withheld names are kept so a refusal can say whether the package's own copy
  would have supplied what the sources lack: `MissingLibraries.carried`, which is how the demo
  pages know to ask before playing it trusted, and the one case in which they ask, beside an embed
  site with no pack to play it with.

  Two things the reader cannot do alone. Every entry response for such a package carries
  `X-Content-Type-Options: nosniff` (`withNoSniff`, which copies the response, since one read out
  of the Cache API has headers that cannot be changed): without it a `content/notes.txt` holding
  JavaScript, injected as `<script src>` from the package's own path, runs. And the frame's
  `script-src` drops `'self'` for exact paths (`untrustedScriptSources`): the package's virtual
  root, the runtime's scripts, the host's `custom-js`, and the YouTube, Vimeo and Panopto APIs
  (`UNTRUSTED_SCRIPT_PATHS`, YouTube's `iframe_api` loading its widget script from `/s/player/`),
  and the worker's own script (`workerScript`, `self.location`). That last one is Firefox's: it
  checks a script the worker made up (every entry is a `new Response`) against the worker's URL
  rather than the request's, so without it every library refused to load. In Firefox the exact
  paths therefore narrow nothing among the worker's own answers: another load's entries on this
  origin pass as well. What still holds there: the package's own folders are withheld, `nosniff`
  keeps any other file type from running, and the worker's other answers are frame documents, JSON
  and fixed error texts that echo nothing from the request. The frame shares the host's origin, so
  `'self'` would let injected markup load any script on the host's whole site, a JSONP endpoint or
  an old AngularJS among them, which `'unsafe-eval'` makes worse; jsDelivr, cdnjs and Google's
  WebFont loader go too, since a CDN serves any npm or GitHub file. H5P.MathDisplay has carried
  MathJax in its own folder since 1.0, so formulas still render from a bundle that carries it, and
  the pack does. A source carries no query, and `;` and `,` in a path are percent-encoded so a URL
  cannot end the policy (`pathSource`); `base-uri` stays `'self'`, as H5P sets a `<base>`. The
  mode is the load's, kept under its load key (*What a load asked for is the load's, not the
  package's*, in [element.md](element.md)), so one package can play untrusted and trusted under the
  same id, at once. On a host without `Range`, `bootReady` does not wait for a withheld folder to
  finish arriving: the folder it resolved is the bundle's, which is whole, and a package laid out
  libraries-last would otherwise boot only with its final byte.

  The content is also checked against its libraries' `semantics.json` before the runtime reads it
  (`content-check.ts` in the runtime, a port of `H5PContentValidator` from h5p-php-library at
  cb64a1f and of the Drupal 7 `filter_xss` it carries). The boot script does it after the content
  upgrade, so the parameters have the shape the served versions' semantics describe, and before
  `H5P.init`, the first thing to read them; it reads `semantics.json` off the folders the
  upgrade's own lookup resolves, which for an untrusted package are the bundle's. The check is
  synchronous: `librariesIn` finds every library string by shape first, the semantics are fetched,
  and only then is the content walked, so the rules are tested in Node. It runs on the frame's
  thread, which on the host's own origin is the page's, so it takes time in proportion to the text: four of
  upstream's patterns (the split's comment, the tag pattern's, the hexadecimal reference, the
  style trim) took the square of a hostile string, 100 KB of `<!--` holding the page for a
  second, where PHP's backtrack limit would have stopped them. They are scans that answer as the
  patterns do, which tests compare on random text. Content whose main library
  has no semantics does not play; sub-content without any is removed, as is sub-content a field
  does not name, by machine name and major, not the exact string, since the pack serves one minor
  per major and the upgrade moved the content to it. Its other departures from upstream, each
  stricter or forced, are in the file's leading comment. The port was checked against the PHP
  validator itself on 98 cases (XSS vectors, every field kind, real content): 96 identical, the
  other two a multi-select PHP leaves with a hole, where the port keeps a list, and a number PHP
  clamps to the semantics' string maximum. The threat: the frame's jQuery is 3.5, whose `.html()`
  runs a script it finds as an inline `<script>`, which carries no nonce and is refused by the
  policy, as are inline handlers and `javascript:` URLs, so content markup cannot run script even
  without the check. What the check adds is everything markup does without one, which the policy
  allows — a form asking for a password, a frame, styles over the page, a tracking image — and the
  type of every field, which library code puts into class names and selectors unescaped.

  A trusted package's content is not checked, but gets the three repairs the check makes of what
  content is often saved with (`repairContent`, #376): a slot left empty, `{"params":{}}` with no
  library or an empty one, is removed; a file's path loses a `#tmp` at its end; a path into
  another content's folder, or the editor's, is cut to its own. H5P's core makes them each time
  it shows content, so on a PHP site no library meets one, while a package from Lumi, or written
  by a tool, brings them to the player. Played as saved, the first stopped the boot in
  H5P.Column (`library.split` of nothing) and the other two left a picture out. They are found
  by shape, with no semantics, so a trusted boot fetches nothing more: a slot is an object with
  `params`, no library named, and at most `subContentId` and `metadata`, a file one with a
  `path` and a `mime`. Of the 2 361 fields in the pack's 82 libraries with semantics, none is
  named `params` that is not a library, `path` that is not a file, or `mime`. Nothing is removed
  for the semantics' sake, and no markup is filtered. The boot makes them before the content
  upgrade and writes each to the console, and h5p-verify lists them as `content repair:`. The
  sweep's 55 content types, played trusted, get none.

  Upstream is watched (the owner's call, 2026-12-08; before, it was not): the class has changed
  about once a year since 2021, all in the port. `pnpm core:sync` records in `SOURCE.json` a hash
  of `H5PContentValidator` and the two constants it reads (`$defaultContentWhitelist`, which
  `CONTENT_FILE_TYPES` in the player copies, and `$relativePathRegExp`), and
  `content-check.test.ts` holds the hash the port was made from, so the weekly core refresh
  (`.github/workflows/core.yml`) fails that test by name when the class or either constant moved.
  Then diff them between the two commits, port what changed, move the hash in the test and the port's commit in
  `NOTICE.md`, and run upstream beside the port again.

  Fail closed across versions: the boot script asks for an untrusted package's `content.json` with
  `X-H5P-Content-Check: semantics` (`CONTENT_CHECK_HEADER`), and the worker answers anything else
  with a 403, so a runtime older than the check, which would play the content as written, plays
  nothing. Packages a site did not make can therefore be installed as they are, and a site
  with signed-in users can install with `trusted` on no package, which is the plugins'
  arrangement: library code the host chose, content checked, same origin. Embed adds a separate
  origin on top. What the same origin leaves open is a request: a file field or an embed's
  `source` may name any address on the host's site, which the browser asks for with the site's
  cookies, as H5P's core and the plugins allow too. Refusing `..` in paths would not close it, as
  an absolute URL does the same. Embed's separate site leaves the request but not the cookies:
  asked cross-site, it carries at most those set `SameSite=None`, which `docs/untrusted.md` says.

  `tests/browser/untrusted.test.ts` plays `untrusted.h5p`, whose own copy of the fixture content
  type marks the frame, against the bundle and then trusted, checks each content type and the
  header, injects scripts, reads the policy, plays `untrusted-newer.h5p` on the bundle's older
  minor (see *Content written for a newer minor than any source has*) and, with
  `downgrade-libraries="off"`, refuses it with `carried`. It plays `untrusted-markup.h5p`, a form,
  a script, a handler, a `javascript:` link and a field the semantics do not name, at the top and
  in sub-content, through the fixture content type's `.html()`, untrusted and trusted, and refuses
  it against `libraries-without-semantics.h5p`; the runtime's `content-check.test.ts` holds the
  rules.
- **What runs is read from the origin its address names** (#340). `trusted` and `libraries` vouch
  for an address, and `fetch` follows redirects, so a redirect would let another origin choose the
  code. The probe of a trusted package and of a bundle (`probeSource` with `code`) refuses a
  response that `Response.redirected` and `Response.url` say came from another origin, naming
  both; a redirect within the origin is followed. A probe the address's own origin answered marks
  the descriptor `sameOrigin`, and every later read holds to it (`holdToOrigin`): the worker's range
  reads and the Jobs worker's download. The mark is the address's, not the load's, so two loads of
  one package in both modes agree. An untrusted package found elsewhere is unmarked and follows
  redirects as before, since its code does not run. The pack's parts need no mark: each is checked
  against the index's hash. `tests/browser/redirects.test.ts` follows real redirects to the test
  server's loopback address, and `source-probe.test.ts` one that changes during a load.
- **The frame CSP's runtime allowlist is written without schemes.** `RUNTIME_ALLOWLIST` in
  `frame-document.ts` names the origins real content types reach at runtime. A scheme-less
  host-source is matched against the page's own scheme, so an https frame accepts only https
  while `http://localhost` also accepts http. That is not cosmetic: pre-2022 H5P.ArithmeticQuiz
  builds its loader URL with `('https:' == document.location.protocol ? 'https' : 'http')`, so a
  `https://`-pinned entry blocks it during local development. When a content type is blocked, the
  console names the directive and the origin: add it here, to the right directive, and remember
  that one feature often spans three (script, style, font). The list covers what H5P itself
  loads: MathJax, Google's WebFont loader plus the two Google Fonts origins it pulls in turn, and
  the YouTube, Vimeo and Panopto player APIs that H5P.Video puts in the document before embedding
  a player (`frame-src *` covers the embed, not the script that creates it). A scan of every
  script and stylesheet in the pack and the core for the hosts they name, each load traced to what
  makes it, added two entries. `connect-src`, by path: Vimeo's `vimeo.com/api/oembed.json`, which
  its SDK reads before it creates the frame, so under `'self'` alone every Vimeo video ended in
  the handler's loading error (the verifier still passed the package, with a CSP warning, since
  the content reached `ready` around the empty player). `script-src`, by path and in both
  policies (`RUNTIME_ALLOWLIST.jsonp`): the four live endpoints TimelineJS fetches a slide's media
  from as JSONP, Wikipedia in any language, Vimeo's v2 API, SoundCloud and Flickr. Left out on
  purpose: TimelineJS's Twitter, Storify, Vine and YouTube-feed endpoints, which are gone, and its
  Google Maps key of 2013; the WebVR device database A-Frame's polyfill asks for on a phone
  (`dpdb.webvr.rocks`, dead, and the polyfill falls back); A-Frame's fonts and controller models on
  `cdn.aframe.io`, which no content type in the pack uses; and MathJax's font CDN, since
  H5P.MathDisplay points it at its own folder. Everything else the scan found is an IRI, a licence
  link, a namespace or a share link. **AR Scavenger does not run under this policy at all**: its
  bundle re-injects A-Frame and AR.js as inline scripts (`script.text = H5P.AFrame.toString()`),
  which the nonce refuses, so it shows its title and no scene, in both policies. Were that solved,
  AR.js would next fetch its default camera calibration,
  `ar-js-org.github.io/AR.js/data/data/camera_para.dat`, by XHR, since the content type sets no
  `cameraParametersUrl` and ships no file: a `connect-src` entry to add then, not before. The one
  policy shape that admits it is `'strict-dynamic'` beside the nonce: scripts a nonced script
  creates run, inline or external, while parser-inserted ones, a `<script>` in content markup,
  stay refused; but so would run the inline script jQuery's `.html()` makes of one, which only the
  content check then keeps out, and host sources stop counting for `script-src`. The owner decided
  against it: AR Scavenger is not supported, which `docs/troubleshooting.md` says, rather than
  `'strict-dynamic'` for every load or for its loads alone. The sweep passes AR Scavenger because
  it reaches `ready` before its scene, with no marker to start one. A host that only some
  deployments use, a tenant's Panopto server, belongs in the host's `allow-origins` attribute
  instead, which appends host-sources and drops anything that is not plainly a host, so a value
  cannot append directives of its own.
- **The frame posts to `location.origin`, and the element checks `event.origin`.** Both sides are
  same-origin by construction, so nothing legitimate is lost — but `pkgId` is a hash of the URL,
  so frame URLs are guessable, and a wildcard would hand every xAPI statement to any third-party
  page that framed one. Not `frame-ancestors 'self'`: that checks every ancestor, and Setup C puts
  a third-party page at the top of the chain on purpose. It would also be silently ignored in a
  `<meta>` policy, which is where the frame's CSP lives.
