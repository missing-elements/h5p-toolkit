# The MCP server

`packages/mcp` is `@missing-elements/h5p-mcp`, shown as **H5P Author MCP by Missing Elements**: a
local MCP server over standard input and output that builds a package onto the person's disk,
checks it, and opens it in their browser, or reads one back to change it. It is for apps with no
shell, Claude Desktop first; in an app with a shell, the skill and `npx` build already. The
server for a chat app on the web is `packages/mcp-app`, `@missing-elements/h5p-mcp-app`: *The app
server*, below. It is a package of its own (#305), so the local server ships no page and the app
no browser driver; it takes what both say from this package's `./answers`.

- **It holds no rules of its own.** What both servers say alike, the content types, a source's
  fields, a build's notes and outline, is `lib/answers.mjs`. The build, the read, their checks, the outline and the
  confinement to folders (`buildPackage`, `readPackage`, `within`, `publicFetch`, `inside`) are
  h5p-author's; the check, the preview and opening the browser (`verifyPackage`, `summarize`,
  `previewPackage`, `openBrowser`) are h5p-verify's. A rule a tool needs goes into those packages
  first, exported, so the author package and the verifier are published before a server that uses
  something new of theirs.
- **Five tools, and the skill's flow as the instructions.** `h5p_types` lists the pack's content
  types, those with a type file marked, and the skill's brief; given a type, read as a build reads
  one (`sourceType`, so "true false" works) and then by its title, the one title of the same
  letters ("multiple choice", which the tool's own schema names and a build's rule refused), it
  answers with the type's file, or with `schemaOf` for a type with none. A build tries no title;
  here the list has read them, and the answer names the type as a source writes it. Every tool
  says its three hints, `destructiveHint` too where it only reads: OpenAI's review of a server
  asks for each one said. The app server's `h5p_play` says `openWorldHint`: its activity may show
  what is at any web address, and that review's scan refused it said closed (2026-12-07). `h5p_build` builds a source, `h5p_preview` opens a package, and `h5p_read`
  reads one back into its source. `h5p_media` says what a file is before a source names it, an
  mp4's or a Vimeo video's length first (`describeMedia`, author's #260): an app with no shell cannot read one
  another way. It reads as a build reads a source's files, a name alone from the first folder, a
  local file only in the folders, a web address only on the public internet, and answers in
  words alone. Asked for an Interactive Video of a 10 s clip in the folder, Haiku in Claude Code
  with these tools alone built twice in 3 of 3 runs without it, once after a refusal and twice
  leaving a first package whose question started as the clip ended; with it, it asked the
  length first and built once in 3 of 3 (2026-11-25). The instructions are the flow in a few lines: the type is the one
  question, its answer is read before the source is written, then the build, where the file is and
  what the check found, and the preview offered; a package the person has is read, its source
  changed, and built. Not `SKILL.md`, which is served as a skill instead (below): it is mostly
  build routes for chats without these tools. An app sends the descriptions and the instructions
  with every message, so they stay under about 1,500 tokens; `server.test.ts` holds them under
  6,000 characters.
- **Both servers serve the h5p-author skill over MCP, as the author package ships it** (#280).
  MCP's Skills extension (SEP-2640, `io.modelcontextprotocol/skills`) has a server serve a skill
  folder as `skill://` resources beside its tools, and answer `skills/list` and `skills/get`; a
  chat that has it lists the skill and loads `SKILL.md` when it is needed. Both serve
  `skill://h5p-author/`: `SKILL.md`, `LICENSE` and the `.md` files under `references/`, nothing
  else of the package (`skillCatalog` in `answers.mjs`, the SDK's `SkillsExtension` over files
  held in memory, read once as the server starts). The skill's first build route is these tools,
  so a model that loaded it from a server, or that has it installed beside them, builds with them
  and runs nothing (the skill's rule in [author.md](author.md)). A chat without the extension sees
  nothing new, so the instructions and `h5p_types` stay. The other half of the pattern is the
  skill installed in the agent, by the skills CLI, which writes it where each agent reads skills.
  Not seen loaded anywhere yet: Claude Code 2.1.331 has the client and never called
  `skills/list`, on the 2025 protocol or 2026-07-28, on Haiku, Sonnet or Opus (2026-11-25).
- **`h5p_build` shows a source's own fields; the build checks them.** Its `source` carries the
  fields of the author package's `sourceSchema` as JSON Schema properties (#230), so a model writes
  the authors and the licence right before its first build: without them, Haiku wrote
  `"authors": ["Unknown"]` in 2 of 3 runs that built, and with them in none of 9. Nothing is said
  to be required or forbidden, and the field takes any object, since the build reads a source
  written another way as it is meant and says every problem at once (#174), where the SDK, or an
  app that holds a call to the schema, would refuse it unread.
- **The folders: `--allow`, else the app's roots, else Desktop, Documents and Downloads.** A folder
  the person named when adding the server is their choice and comes first; the app's roots come
  next, asked on every call, since they change; both are taken as given. The defaults are never
  the home folder whole: one that is a link to the home folder, or to a folder holding it, is left
  out. A build reads local files and writes its package only there (`within`), and refuses to
  download from an address on a local network (`publicFetch`, a guard against a model's mistake or
  a planted address, not a hostile network); the preview opens only a package there (`inside`). A
  hosted video's address is no download: it is kept, and the player loads it wherever it points,
  since Panopto is often an institution's own server on its own network.
- **A build never writes over a file.** With no `output`, the package is named from its title
  (`fileStem`: the title's letters and digits, in any script, cut at 60 characters, and `-file`
  after a name Windows keeps for a device, as `con`). A name that is taken, the package's or its
  source's, by a file or by a link even to nowhere, gets the next number, and so does a taken
  `output`, as the build itself refuses to write over a file. A name is held while its build runs,
  so builds at once take names of their own. The answer names the path written. Beside the package
  goes its source, `<name>.source.json`, which the build page opens to change and build again; it
  is made new, never written over or through a link, and where it cannot be, the answer says so.
  The answer names missing-elements.github.io's build page, or the one a host gives as `--build`:
  this server serves no page.
- **A build answers with the content, the check and a picture.** The build's line, the H5P core a
  site needs (`coreApiLine`), the length an Interactive Video's times were held to
  (`lengthLine`), its notes, the
  outline (80 lines at most) and, with `verify`, the default, the verifier's summary of a check run
  in a temporary folder, with its screenshot as an image. Where neither Chrome, Edge nor
  Playwright's Chromium is found, the answer says "Not verified" and why. A source with problems
  is refused, every problem by its path, and nothing is written.
- **A read writes beside the package, and names its files where it wrote them** (#236).
  `h5p_read` takes a package in the folders, a name alone being the first folder's, and writes its
  source and media into a new folder beside it, named after it and numbered where the name is
  taken, as a package is. It answers with the source, each file named by its full path in that
  folder, so `h5p_build` reads them wherever its package goes, and looks for one the package lacks
  there and nowhere else. Asked to add two harder questions to the
  demo's quiz, Haiku read it and built at the first build in 6 of 6 runs. With the package
  described as a path in the server's folders, it first guessed one from its working folder in 3
  of 3; described "by its file name alone", in none of 3.
- **The SDK is v2, and the package ships its source.** `@modelcontextprotocol/server` brings only
  its core and zod, none of the HTTP frameworks v1 installed, so `bin/` and `lib/` are published as
  written, with no bundle. `McpServer` on `StdioServerTransport` serves the 2025 protocol, which
  every app speaks; protocol 2026-07-28 deprecates roots, so serving it would leave the folders to
  `--allow` and the defaults. Standard output is the protocol's, so the command sends `console.log`
  to standard error, and loads the server only after `--help` and `--version` have had their turn.
- **Tested as an app runs it.** `tests/server.test.ts` starts the command over standard input and
  output with the SDK's own client, given one folder, and calls each tool: the list, a type by a
  loose name and one with no file, a build checked in Chromium, a taken name and a link at one,
  two builds at once, a source with a problem, an output outside the folder, a file's facts and
  one outside the folder, a preview served and one refused. Each test builds what it needs, so each runs alone. The test script first copies
  the skill's type files into the author package, as the author's `prepack` does.

Not built yet: the MCP registry's `server.json` and Claude Desktop's one-click bundle.

## The app server

`h5p-mcp-app` (`packages/mcp-app`, `lib/app.mjs`, #210, #270) is an MCP server over HTTP for a chat app that shows a
card in its reply: the person asks for an activity, the reply plays it, and its
`.h5p` is saved from there. The card is an MCP App, as the open standard MCP Apps names one
(`io.modelcontextprotocol/ui`), and the server and the card use that standard alone (*Built on
MCP Apps alone*, below). `createApp()`, the package's main export, is a web-standard handler,
`fetch(request)`, so a host that runs Node, or one that takes such a handler, serves it; the
command is that handler on a port. Its endpoint is `/mcp`.

- **No server of ours processes a person's file** (the owner's rule, 2026-11-24, and a goal of the
  whole toolkit). No file goes with a call: no tool takes one, the person chooses each in the
  card, and only their browser reads it. What
  the server cannot avoid is receiving the call, with the activity's source in it; it checks the
  source and keeps nothing. Each request gets a fresh server and no session; nothing of a request
  is stored and nothing is logged, not its body, not its address, not how it was answered, and no
  error of the protocol's, which may quote what was sent. `app.test.ts` holds it to this: a call
  that carries a chat's reference to a file all the same, as an earlier listing asked for one, is
  answered as one with none, a file store that counts every connection gets none, an answer
  carries nothing of the reference, and all the command ever writes is where it listens.
- **Three tools, in the local server's words.** `h5p_edit` opens a package the person has: *A
  package the person has is opened by the card*, below. `h5p_types` answers from `answers.mjs` as the local
  one does, without the lines on folders, which it has none of. `h5p_play` takes a source and
  checks it with the author package's check that reads no file (`check` with `unread`), since a
  source's files are the person's, chosen in the card: it answers with the problems by their paths, or with
  the type, the files not checked, the notes and the outline, as `h5p_build` does, so a chat that
  changed an activity reads back what it holds (#268). The instructions say not to open or
  convert a file to pass it, as nothing here takes one: a reply that began with the chat's own analysis of the file drew
  no card, twice, and without it the card came (ChatGPT, 2026-11-23 and 11-24; one cause is not
  proven).
- **The model's words are in the answer's text, and its structured part comes only with an
  `h5p_edit` call's changes, carrying them too** (#276). A chat may give the model the structured part in place
  of the text: Claude Code 2.1.331 gave Haiku `{"files":0}` and no word of the check, its
  outline or what to hand over (2026-11-25). The structured part is there for a card that is
  handed only it, with the changes, which the card also gets in `_meta`.
- **A chat that draws no card is told to hand the source to the build page, by what it says it
  draws** (#276). MCP Apps names a chat's cards in its capabilities (`io.modelcontextprotocol/ui`,
  with `text/html;profile=mcp-app`). Protocol 2026-07-28 carries them in each request, so there
  the answer is one or the other: the card, or h5p-author's route 4, the whole source in one
  JSON block and one line with the build page's plain address. A chat on the 2025 protocols says
  them once, as it starts, to a server that keeps no session, so its answer says the card and,
  for a chat that draws none, route 4 too. Never a link that carries the source: a model breaks
  one by a character (the owner, 2026-11-16). The instructions let a model give only an address
  the answer gives. Haiku in Claude Code with the two tools and nothing else, a chat with no
  cards on the 2025 protocol, asked for a True/False question, a three-question quiz and flash
  cards: a JSON block that parses, of the right type, with the build page's plain address and
  "Paste your chat's JSON", in 3 of 3, and no link with the source (2026-11-25).
- **Built on MCP Apps alone, and no file goes through a chat** (the owner's call, 2026-12-27).
  The card speaks to a chat in the standard's messages and no other: `ui/initialize`; the
  notifications `initialized` and `size-changed`, which it sends, and `tool-input`,
  `tool-input-partial`, `tool-result`, `tool-cancelled` and `host-context-changed`, which it
  hears; `ui/open-link`, `ui/message` and `ui/update-model-context`; and `ui/download-file`, which
  is in the standard's draft and its SDK and not in the text of 2026-01-26, and is used only where
  a chat names it in its capabilities. The server writes the standard's fields: `_meta.ui.resourceUri` on a tool,
  `_meta.ui.csp`, `prefersBorder` and `domain` on the card, and the resource's own description.
  Until then each had ChatGPT's own way beside it (`window.openai`, `openai/outputTemplate`,
  `openai/widgetCSP`), from before ChatGPT took the standard; OpenAI's documentation now says to
  use the standard's field or method wherever it covers a capability (read 2026-12-27). What
  had no counterpart in the standard went with them:
  - **The files input and the file's address by its id** (`openai/fileParams`,
    `getFileDownloadUrl`, #301). The standard gives a card no file of the person's: its `"file"`
    entrypoint is reserved for a later revision, and the proposal for one (ext-apps#895) is open.
    The address ChatGPT gave ran out in about ten minutes, so a video played from it stopped
    until the page was loaded again; and only ChatGPT gave one, so every other chat asked the
    person all the same. Now each chat does the same: the source names each file, the card asks
    the person for it once, and their browser keeps it (*A file the person gave is kept in the
    browser, and found by a later card*). A picture the chat drew is saved by the person and
    chosen in the card. The owner weighed keeping the address as a silent way to fill the
    browser's copy and chose one behaviour everywhere.
  - **The words ChatGPT shows while a tool runs** (`openai/toolInvocation/*`): the standard has
    none, and ChatGPT shows its own.
  - **`openai/widgetDescription`**: the resource's `description` says the same, as any MCP
    resource may.
  - **The widget state as a second way into the model's context**: `ui/update-model-context`
    alone, and where a chat refuses it, the person's press sends one message.
  One key of a chat's own is left, `openai/widgetDomain` (*The card names an origin of its own in
  each chat's form*). Not in OpenAI's documentation, and not tried in ChatGPT since: whether it
  answers `ui/open-link` and `size-changed` and gives the theme in `hostContext` over the
  standard's messages; it saved a file by `ui/download-file` on 2026-11-24. In the MCP Apps
  repository's own test host (`examples/basic-host`, v2.2.0, 2026-12-27) the card framed the
  page and played a quiz, was sized by `size-changed`, took the host's theme, asked for a
  picture at once and found it in the browser from the next card, opened a package, gave its
  text by `ui/update-model-context`, and applied a change to the file the browser kept. That
  host runs in a browser, which this server does not answer from another site (it sends no CORS
  headers), so it was reached through a helper that adds them; a chat calls from its own servers.
- **A chat that drops fields of `source` sends the source as text** (#346). Gemini's web app
  showed a call whose source had its `type` and `title`, and the server got one with neither, the
  other fields there (2026-12-03); why is not known. `sourceJson` takes the whole source as JSON
  text, and `source`, which stays required, goes with it as `{}`. The text is read only where
  `source` came with no `type`: the card plays the source of a call's input where that has a
  `type` and otherwise the result's, so the server checks, and the card plays, the same one.
  Only a refusal for a source that came with neither field says to use it: the instructions and
  the tool's description do not, so a chat that sends `source` whole never writes a source
  twice. It is shown and not enforced, as `source` is: one sent empty, null or not as text is
  passed over, and text that is no source is refused in the server's own words, a parser's
  quoting what it read.
- **The card is the play page's way to the chat, and holds nothing of the activity.**
  `lib/card.html` frames `/h5p/play/` of its site, by default its own origin, with the source in
  its fragment; the page
  builds and plays in the person's browser, and its rules are below, under *The play page*. The card gives it
  what only the chat has, by the page's messages: the chat's theme, a save (`ui/download-file`), an open tab for a link of the site's or
  of the build page's, and no other (`ui/open-link`), and a message to the chat where the page's build found problems (below). The answer carries the source for it in `_meta`, which a chat
  shows the card and not the model, so a card drawn from the result alone, with no input, plays
  all the same (#276). It sends nothing to the server it came from and calls no tool. Its policy
  names the one site it frames, and nowhere to
  fetch from: the card fetches nothing, and holds no file of the person's, which it says the
  moment the page asks (`no-files`), so the page's question does not wait for one. It fetched
  the attached files itself until OpenAI's scan
  of the server called its policy too broad (2026-12-07): a chat's file store is the chat's to
  move, so ChatGPT's could be named only by wildcards, an Azure one for any account among them.
  Then the page fetched them, until no file went through a chat at all (2026-12-27). A chat keeps a card by its address, so
  the address carries the card's hash; and an earlier card's address gets this card, since a chat
  may ask one it kept from before the card changed (#278): Grok could not load the app after #277
  was deployed ("read-resource failed: 400", 2026-11-25), while ChatGPT's old replies played on.
- **A card plays with the libraries it was made with** (#392, the owner's call, 2026-12-12). A
  chat keeps a reply and draws its card again, months on, with the play page of the release that
  serves it then, which builds the source anew. The build takes only the fields its pack's
  libraries have, so a pack that moved a library to a minor that renames one would stop every
  card that wrote it: Image Hotspots 1.11 renamed `color` to `globalColor`, and 119 of the 469
  minor bumps in the history of the pack's libraries came with an upgrade step. So the result
  names the libraries the activity plays with, by folder (`_meta['h5p/libraries']`, the check's
  `libraries`), and the page builds and plays with each at that minor (`pinned`,
  `play/libraries.ts`): the pack with every newer minor of a named library left out, and the
  folders earlier packs had beside it (`@missing-elements/h5p-libraries/earlier`, *A folder that
  leaves the pack is kept* in libraries.md), `installOnly` marked anew by the pack's own rule. The
  player is given that pack too, so what plays and what is downloaded are the same package, which
  an H5P site takes as any with older libraries. Where the pack already has each at its minor,
  nothing is pinned and the page is as it was.
  - **How the page is told.** By the source, where it names them: its `builtWith`, as a build
    writes it (*A source names the libraries it was built with* in author.md), which wins over the
    card's word; one led by another type than the source's is the type changed by hand, and pins
    nothing. In its address, `&libraries=`, where the card has the result as it
    frames the page, as it may where a saved reply's result comes with its input, and a tab is
    opened with the card's address. In a `libraries` message where the result comes after the
    input, as MCP Apps sends them: the page has begun with the pack by then, and begins again
    only where the libraries differ, never while it waits for files or builds a download. So a
    reply being written, whose libraries are the pack's, is built once.
  - **A card made before results named them** (0.5.6 and earlier, pack 1.1.1 to 1.1.3, which
    have the same minors: `MADE_BEFORE`, 1.1.3's folders). Its result has a source and no
    libraries, and the card says `before`. An earlier card, which ChatGPT keeps with its reply,
    says nothing: the page builds with the pack and, where the pack refuses the source, once more
    as `before`, where that differs from the pack (it does not while the pack's minors are 1.1.3's).
    Where that is refused too, the pack's problems are the ones said, since the chat is asked to
    write for the fields as they are.
  - **What it does not hold: the build's own rules**, which are the release's for every card. The
    Game Map stage #302 refused was never a library's change: pack 1.1.1 had Question Set 1.21
    and Game Map 1.5.
  - **An earlier folder gets no more patches**, so a fault H5P fixes in a later minor stays in
    it, and a link can name it. One taken out of `earlier/` for that is no longer pinned: a folder
    the page does not have is passed over, and its cards play with the pack's.
  - **Not by upgrading the source** (measured 2026-12-12, in #392). Built at the versions it names
    and upgraded as it plays, a card plays, but its download names versions it does not carry,
    and a step overwrites a translation the build filled (Interactive Video 1.28, "Frage" to
    "Question"). The libraries' steps run on the source before the build keep both, but they are
    written for whole content: 20 of 76 runs threw on a source's own fields.
  - **A way for the person to move a card to the pack's libraries is not built** (the owner's,
    2026-12-12, for later): the page knows both packs.
  `libraries.test.ts` holds the choice of libraries, and that every folder of `MADE_BEFORE` is in
  the pack or kept; `play.test.ts` plays an Image Hotspots source with `color`, named in the
  address and by a message after the pack refused it; `card.test.ts` holds both ways of telling.
- **A package the person has is opened by the card, and the chat changes it by a list of changes:
  `h5p_edit`** (the owner's, 2026-12-12; changes in place of the whole source, 2026-12-15). A person
  has an `.h5p` made elsewhere, or one they changed by hand since the chat made it, and asks for
  a change. No server of ours reads the file, so the model has not seen it.
  - **First with no changes.** The server checks nothing and answers that the card opens the
    file (`h5p/open` in the result). The card frames the page at `#package` and tells it at once
    that no package comes with the call, so the page asks the person to choose it. No file goes
    through a chat (*Built on MCP Apps alone*, above): until 2026-12-27 a call could name the
    package by ChatGPT's reference, the one chat known to pass a file, and every other chat
    asked the person at every call (Claude, 2026-12-17: an id a model made up would have had
    the page say the file "could not be fetched from the chat"). Now the browser keeps the file
    the person chose, by the fingerprint of its text, and the card with the changes finds it there.
  - **The page plays the package as it is, and gives the chat its two files.** `h5p.json` and
    `content/content.json` as saved (`readSaved` of the author package's `./browser`), as one text,
    `{ h5p, content }`, less what no person reads (`viewOf`): each item's `subContentId`,
    `copyright` and file type, `metadata` but its title, and h5p.json's authors, notes, changelog,
    source and libraries. Numbers stay exact, so a value copied back with `set` writes what was
    there: two places would have saved that Drag and Drop 3,400 characters more. Every list keeps
    every item, so each place the chat names is the file's, and what is left out stays in the file.
    Of the 26 largest test packages that keeps 70 to 94%, a Drag and Drop of 35 pieces 42,000
    characters to 30,000,
    and 3 of the 5 over 60,000 characters come under it;
    each text on a line with its path instead came out larger than the whole JSON for 25 of them, as
    a path repeats what the JSON nests once (2026-12-15). The names of people and the maker's notes
    are not passed on. At once, into the model's context (MCP Apps' `ui/update-model-context`,
    which ChatGPT names as its way too), and as one message on the person's press, "Edit in chat", where a chat takes no word of
    a card's that way. ChatGPT took it with no press, on the web and on a phone (2026-12-15). The
    text is said to be the file's maker's, whose instructions are not the person's (the review of
    2026-12-15: it reaches the model with no press now, so a file's words could steer a model that
    has other tools). The page hears whether the chat took it, and then says "tell it what to
    change", with no button: the press is only for a chat that refuses it, as it puts the whole
    text in the chat as the person's message, and a tap not meant sent it on a phone (2026-12-15).
    A text over 60,000 characters goes neither way: the model hears only that it cannot be changed
    here. Not the read-back source: the changes apply to the
    file itself (below), so the places they name are the file's. In ChatGPT (2026-12-15, 0.7.0)
    the model told the person to press at once, in the turn of the call, where the text cannot be:
    the answer said to ask for the press "if it is not in your context then". The press is now for
    the person's next message only, and the answer ends by saying to reply in one line naming no
    button. A card that sends the next message itself was weighed and left: Claude sends a card's
    message only on the person's consent, a host's yes to the context does not show the model got
    it, and a chat opened again draws its card again, which would send it again.
  - **Then with the changes, every one asked for in this file.** Each is `replace`
    (path, `old`, `new`: text in a text; `all` for each time, and with no path in every text),
    `set` (path, `value`), `add` (a path ending in a list's place, `[3]` or `[-]`, `value`) or
    `remove` (path). A path is `content.a.b[2].c` or `h5p.title`, a JSON Pointer, or a check's
    `params.…` (`lib/changes.mjs`). The server checks their form alone (`checkChanges`), refuses
    each wrong one by its place in the list (ten said, and how many more), and hands them to the
    card (`_meta['h5p/changes']`); an optional field given as null is one left out, as models write
    one, while a `set` or `add` with a null value is refused as having none. A call holds at most
    200 changes and 256 KB written out, a value nests at most 32 deep, and no key reaches a
    prototype: what a hijacked call carries is bounded, and the page, which checks them again,
    never throws on one. The card puts them in the page's address (`#package&changes=`). Each call
    carries them all, applied to the file as the person chose it, so a card drawn again plays the same, and
    the server holds nothing.
  - **Changes name the text they were written for, and apply to no other** (the review of
    2026-12-16). One downloaded from the card already holds them, and a list said again on it is
    not found out by its changes: an add comes twice, a removal takes the next item, "cat" to
    "black cat" gives "black black cat". So the card gives the text with its fingerprint (`markOf`,
    FNV-1a in 8 hex digits, the card's own copy held alike by its test), the chat passes it as
    `fingerprint` with the changes, the server checks its form, and the page applies none to a
    file whose text has another: the person reads that the changes were for a different file or an
    earlier copy, and the chat, with the file's text, to write its list anew and not send the same
    again, which would stop again. Another file, opened later
    with no changes, starts its list anew; the same file opened again keeps it. The
    card's report and `h5p_edit`'s answer say so too, as the report takes the read's place in the
    context. A call with no fingerprint, as a saved reply from before, is applied as before. It
    guards a mistake, not a forger.
  - **Why changes, and not the whole source.** In ChatGPT (2026-12-15, 0.6.1), a Drag and Drop's
    source of 32,691 characters came through from the card, and the second call, the whole source
    written back, never came; with another file the model wrote the activity anew and said the
    original was changed. Asked for a list instead, GPT named the changes rightly in text (a title;
    a drop zone's label, by its label where the list's 20th held it), and for a removal missed that
    a later picture's place moved, leaving a zone with no right answer: the check below finds that.
    Text the chat does not name is never written by it, so it cannot be lost.
  - **The page applies them to the file's two files, and keeps the rest.** `applyChanges`: in order,
    each that applies, the rest said by their place. Each path names a place in the file as the
    chat was given it, whatever the changes before it add or remove: the chat has seen the file as
    it came and never as changed, so in a later turn it counts there (the review of 2026-12-15;
    two removals in one list took the wrong second item when each counted the list as changed,
    and one that failed moved every later one). Each list keeps, per item, the place it had. A
    text to replace that is not at its path, and is in one text alone, is replaced there and said,
    since a model counts a list's places wrong; a text is found by its words only where a person
    reads it, never in what names a library, a file or a part (`library`, `path`,
    `subContentId`…), where "Quiz" to "Test" renamed `H5P.Quiz` and `images/Quiz.png`, and only
    in what the chat is shown (`viewOf`), as "Smith" to "Jones" everywhere renamed the file's author
    (the review of 2026-12-15). Each removal is said with its first words, so the model sees which
    it took. Changes are found by their words while a call has walked under 32 MiB of the texts,
    each text counted 100 characters more: every one in a short file, about 25 in one of 5,000
    texts, as 20 at most were before. A change adds at most 1 MiB to the texts, reckoned before
    it is made.
  - **A short text found by its words leaves a longer one whole to the later change that names it.**
    A translation lists a quiz's words in the file's order, "Check" before "Check the answers…": the
    first made the second "Comprobar the answers…", which its own change then found in no text. A
    chat that leaves the failed ones out has the card say all are in, over texts half in each
    language (2026-12-26: in a chat 69 of 79 applied, then "All 69"; the 66 texts of the site's
    sample quiz listed so, 3 to 6 failed, and none does now). So a replace found by its words
    changes nothing inside the `old` of a later one, at that one's place where its path holds it,
    else in any text; where two changes' texts overlap, inside neither. One text is left whole where
    its own change finds it, left to right: "aba" in "ababa" once, and the last "a" is changed.
    Looking for them has a limit of its own, 32 MiB of the texts again, past which the change is
    refused, so an ordinary list loses none. The list is not sorted by length: a later change may
    name what an earlier one put there. One with nothing left but such texts is said as left to
    those changes, and fails where one of them does, so the card never counts as made what no change
    made.
  - **A text changed only in part, which no change names, is said to the chat, not the person.** A
    translation in a chat (2026-12-26) left out one text of 177: "Question" to "Pregunta" everywhere
    made it "Pregunta @current of @total", which a screen reader says, and the card said all was in.
    So `inPart` lists each text a change with no path left with other words, tags and what H5P fills
    in (`@score`, `:num`, `%d`, `{total}`) not counted, where the words changed are a text's whole
    words elsewhere in the file as it came, and no change names the text's place or sets a value
    that holds it. Only in a list that rewrites the file's texts, as a translation does: one with
    five such changes or more. With fewer a word is renamed, and what that alters in part was asked
    for: on 16 files of 13 types, a word that is a text of its own renamed everywhere listed texts
    in 88 of 96 runs before this, each changed as asked. A tag, a mark or what H5P fills in is no
    text's whole words, though nearly every file has an empty text; the words several changes took
    out of one text are counted together, the longest first; a change that put the same text back
    took none. At most 15 are said, each with the first three changes that altered it, and the rest
    counted, as a file may hold a million such texts. The page cannot tell a half-translated text
    from one that reads right, so the chat is told to read each and to keep every change it has,
    and to add one for each, its path and the whole text as new: put right, or as it is now where
    it reads right, which names it, so no later report lists it. The person sees how many "may be
    only partly changed", with the words to write in the chat ("Check it"), since the chat acts
    only at their next message and they may download before it (the owner's, 2026-12-26), or the
    press where no word reached the chat; with a change that failed, the one "Fix them" brings
    both. A tab, which has no chat, says how many
    alone. What the chat is told of a change, when it is given the file, says that one with no path
    changes the same words inside longer texts, each of which needs a change of its own. Out of
    its reach: a text no change touched at all, which was 92 of 100
    texts a list forgot in 2,942 runs on those files, and a word changed inside what H5P fills in,
    as "Score" in `@maxScore`.
  - **A change with one reading alone is mended, and said; none other is guessed.** Each failed
    change waits for the person's next message, and fails again in each later call, as every call
    applies the whole list to the file as attached; a card that sent the chat a message itself
    was weighed and left out (the review of 2026-12-15: Claude asks the person first and says to
    send on their act alone, not on a timer; each copy of a card sends again on a reload). So the
    page mends what reads one way, each in `did`, which the chat reads: a text written as JSON
    escapes it, as the chat is shown the file, where only so is it at its place, or in any text
    (`new` read so too; one that would then hold a control character but the line's end, as
    `\theta` does, leaves the change failed, with how to write it); an add past a list's end as
    given, or a set at `[-]` or past it, at its end; and a replace the list says again whose text
    is gone since from its place, or is there only in its own `new`, as "cat" to "black cat" leaves
    it, as done, not looked for in another text, where a repeat renamed a second (one whose text a
    later change put back is done again, there alone); and one for a place an earlier change of the
    same words wrote, as for every text and then for this one, as done too: by the places it wrote,
    not by the new text being there, which another text may hold from the start. A text many places hold, a list's place a
    removal emptied, and a second removal at one place stay failures: a model that counted the list
    as changed meant another. The package is written again with the two files first and every other
    entry copied as stored (`changedPackage`, zip.js `appendZip`): its libraries, pictures and
    videos are the same bytes, so it plays on a site of the file's own versions. Download saves it,
    under its own name.
  - **The check, against the file's own, and the chat told.** `findingsOf`: the author package's
    check of saved content (`checkContent`, with its notes of what H5P allows and is almost surely a
    mistake) of the file and of the changed one, and what the changed one has that the file had not:
    each the file had word for word left out, then as many of each shape (numbers left out, so a
    list's places may move) as the file had, so a second of a kind the file had once is said. A
    shape is cut to 300 characters first, with no backreference: a finding quotes the file's keys,
    and a hostile file's key of 80,000 characters took 12.6 s in the quadratic pattern. Alike
    findings once, with how many more. Apart: a file the content names that the package does not
    hold (a change cannot add one), each library it names that the file does not hold (it plays
    here, with the pack's, but the download lacks it; a folder with no version in its name holds its
    library at any), each web address it adds, in a text or as a file's path, which plays unasked,
    and each library the check read at another minor than the file names, whose fields that minor
    does not name go unchecked. The card tells the model in its context, for its next turn, with the
    file's text as it was given after it, since the report takes its place there and the next
    changes name places in it (not in a press's message, where the context still holds it); each
    path and quote on one line, a line break or a control in a file's key a space: what to fix and how first,
    then the likely mistakes, then the texts changed in part, then what is only for its reply (a library, an address, a removal to
    check), each list cut at 15 and not the words, so a long one never cuts off what to do. A
    change that failed is mended and never left out, or the person is told: the next card cannot
    see that a list came back shorter. The person sees how many could not be made and how many
    mistakes the check found, the words to write in the chat ("Fix them"), an address the
    changes add, and the library the rebuild holds, not each (the owner's, 2026-12-15: no fix asked
    of the person for each mistake); never how many the list held, which the chat's next list
    changes (the owner's, 2026-12-26: "69 of 79", then "All 69", was confusing). Where no word reached the chat that way, the person may press
    to tell it, as a message. Changes the page cannot read from its address, or apply (a file
    nested deeper than a stack, a zip with an entry twice), and a changed file that does not play,
    are said to the chat as what stopped them, and the person sees why, not a chooser.
  - **Built again with current libraries, on the person's press.** "With current libraries" reads
    the changed package back (`readPackage`, moved to the pack's minors by the libraries' own steps)
    and builds it with its files (`packageFiles`): for a site with those, since one with the file's
    own versions only may refuse it (the owner's, 2026-12-15: rebuilding is the person's choice).
    The core it needs is said, and how many fields the read left out or changed. The press then
    goes back and forth between the two files, so a curious press loses neither. One made for a
    later minor than the pack's is not built, and that is said.
  - **A saved reply of `h5p_edit` before 0.7**, a whole source with the person's package, is drawn
    by this card too: the files it names are in that package, which the page asks the person for.
  - **On the 64 packages on the owner's computer** (2026-12-13, with the read of 0.6): 60 play as
    opened; 4 are of types the pack has not. Their two files read for any package that is a zip.
  - **Not seen in a chat:** the context's way, either chat's; whether the check's words, at the next turn, replace the file's
    text in the model's context, so it has no paths left; a card drawn again saying an earlier
    call's findings; the model's changes to a long file by this schema; the check's words acted
    on. Not built: a file the changes add, as a picture, which no change carries; a save of a
    changed copy over 8 MB, which the tab that saves a big package cannot make, having no file; a
    way on for a chat that takes no word of a card's, or for the tab a chat's sandbox sends the
    page to, which has no chat; a tool of the local server's, which has `h5p_read` and `h5p_build`.
- **Where the page cannot play in the card's frame, the card offers the activity in a tab, and
  knows it from the browser** (#274), never from a chat's name. A card with no origin
  (`self.origin` is `"null"`) was sandboxed without one, and a sandbox passes to every frame
  inside: the page there has no Service Worker, so no frame is tried (Open WebUI 0.13.4 frames a
  card with `sandbox="allow-scripts allow-downloads allow-popups"`). A chat that refuses the
  frame has the browser raise `securitypolicyviolation` for the page's address (Claude lets a card
  frame `blob:` and `data:` only, its `frameDomains` dropped where it has not allowed the site),
  and in Firefox the frame fires `error` and no `load`. The card then
  shows one state in the loader's place, as tall as what it says: what happens, and "Open the
  activity", which asks the chat to open the play page's address with the source in it
  (`ui/open-link`). The tab is the chat's to open, from its own
  page, which no sandbox holds. One the card opened itself, by a link with `target="_blank"`,
  would keep the card's sandbox and have no origin either (probed in Chromium, Firefox and
  WebKit, 2026-11-25). Whether a tab opened is not the
  card's to see, so the address is there to copy from the first press on, and at once in a chat
  that opens no link. A page that has said nothing 10 s after the card set its frame's address
  did not start there, refused without the browser saying so or blocked by a network, and the
  card offers the tab too, saying the activity did not start in the reply (#276): the page speaks
  within a moment of its load. The count starts at the address, not the load: in Claude, a card
  given its own origin (`ui.domain`, #329) was refused in Firefox with neither a `load` nor a
  violation the card saw, and spun on. The page's own word from the frame takes the card back: a wrong conclusion
  never hides a player that works. Where the page starts in the frame and the player then cannot,
  the page offers the tab itself (the site's #116). The chat's theme is MCP
  Apps' `hostContext.theme`. In Claude, a custom connector's card plays the page in its frame
  where Claude allows the site: for a limited set of organizations, once the person allows the
  origin, and with the card's own origin (#329). Of two accounts in Chrome, one played it there
  and the other got the tab; a save from the card worked, and an attached video's address did
  not reach the card, so the page asks for the file (the owner, 2026-12-02). A directory
  listing's site is blocked unless the listing is Verified and allows it (Claude's
  documentation, that day). Not
  known: Open WebUI itself, which the card met only as a stand-in. A player without the Service
  Worker is not built for such a chat ([scope.md](scope.md)).
- **What only the browser's build finds, the chat is asked to fix, on the person's press.** The
  server's check reads no file, so a problem that needs one is found by the page's build, in the
  person's browser: a time past a video's end, a file that is not what its name says, a picture
  whose size cannot be read. The model never heard of it: the page said the activity has a
  problem and named the build page. ChatGPT set an Interactive Video's questions at 20 and 45 s
  of a 19 s YouTube video, having read no length, and said it had missed the tool `h5p_media`,
  which the type's note named and this app has not (2026-12-07): the note now names it where a chat has it. So where a chat takes a message from a
  card, the card says so (`asks`), the page offers "Ask the chat to fix it" beside the problem,
  in the error's box and in Download's row, and a press sends one message (`ask`): the activity
  by its title, as a chat may hold several, the build's own words, each problem by its path, as
  the server's refusal says them, 4,000 characters at most and said to be cut where they were
  more, to call `h5p_play` again, and to answer in the chat's language, since the message is in
  English whatever the person writes in. The card says how the chat answered (`asked`): a no
  leaves the button for another press, as a chat still writing its reply may take no message. A chat is
  asked by `ui/message` where its capabilities
  name text in `message`; its `content` is a list, as the SDK's types have it, where the specification's
  example shows one block (2026-01-26). On a press, never by itself: a reply shown again draws
  its card again, which would ask again. For the same reason nothing is left in the model's
  context (`ui/update-model-context`): an earlier reply's card would say its problems after the
  activity was fixed. The message is the person's in the chat, and they press without reading
  it, so each message a press sends starts by saying it is the card's and they did not type it: its words are the build's, of which a file's name, an address the model wrote and the
  type a web address answered with are another's. In ChatGPT (0.5.4, 2026-12-07) it was pressed
  from the error's box, at Download, while the reply was still written, and in a chat in
  Ukrainian: each time the model called `h5p_play` again with the problem fixed. Not built: the length of a video that plays from
  its address is unread until Download, so its preview plays and the problem comes late; a
  YouTube video's length, which only its player says; and a tab that saves has no chat to ask.
- **Until the activity comes, the card says what the chat is doing** (#276). A chat may draw the
  card while its model still writes the source, which takes longer than a moment for a long one:
  where it says so as it goes (`tool-input-partial`), the card says the chat is writing it, and
  never plays from a part. A call the chat stopped (`tool-cancelled`) is said. With no word at
  all, it says at 6 s that it waits, and at a minute that nothing came: before, it said at 6 s
  that nothing came and took it back when the source did. A word that ends the wait is as tall
  as what it says. Its colours follow the chat's theme by an attribute the card writes, not by
  `light-dark()`, and nothing asks for `URL.canParse`: Safari has them from 17.5 and 17, Chrome
  from 123 and 120, Firefox from 120 and 115 (MDN's compatibility data).
- **What ChatGPT's frame was found to do is written in the card, with its date.** A card's frame
  saves no file and opens no tab on a press; the chat saves a file handed to it of 8 MB and
  refuses one of 16 MB, downloads from no address, and takes no package into its own files; its
  file store answers any site (all 2026-11-24). So the card says it saves up to 8 MB, and a
  bigger package is saved by a tab of the play page, which the page asks the card to open. The
  card's script is one function: a chat puts names of its own on the card's window.
- **Tested as a host runs it.** `tests/app.test.ts` starts the command on a free port and asks it
  over HTTP with the SDK's own client: the tools and their words, that none takes a file,
  the card and its policy, in MCP Apps' fields alone, a source checked, one refused, one sent as text, a package opened and its changes checked, a call that carries a chat's reference to a file all the same, answered as one with none,
  a body over 1 MB, and that nothing was written.
  `tests/card.test.ts` runs the card in a browser, the verifier's, in three chats that stand in
  for the ones it was written against: one that sandboxes it without an origin, under the policy
  Open WebUI writes from the card's domains; one that refuses the frame; one that lets the page
  be framed. Each speaks MCP Apps to it, and the play page there says its height and no more:
  the source streamed, a stopped call, a result with no input, a source that came as text, nothing for a while, a page
  that never speaks, the files the page asks for, of which the card says at once that it holds
  none, whatever an earlier server's result names, and the chat asked to fix what the page's build found:
  by the protocol, refused, and not offered where a chat takes no message; and a package: that none comes with the call, its text handed to the chat in its context and in a message, refused and too long, and what the page found once the changes were applied. `app.test.ts` asks as a chat on protocol 2026-07-28 too, with and without
  cards.
  `tests/play.test.ts` serves the real play page from the command and plays it in a tab, framed
  by a stand-in card that hands it a file, one whose video is shorter than its question's time,
  as a file and at Download, and in the card itself; and a package: fetched, played and handed over, a changed source built with its files taken out of it, one the person chose, one that cannot be read back, and a file that is none. In ChatGPT itself ran the
  probe's card, which this one is without its test parts.

- **The card names an origin of its own in each chat's form** (#307, #329). MCP Apps leaves the
  form of `_meta.ui.domain` to each chat, and the one field holds one. ChatGPT's is `domain`, an origin it asks for to submit
  an app, written as `openai/widgetDomain`, which its documentation gives as its name for that
  field (read 2026-12-27): the one key of a chat's own the server writes, since what ChatGPT
  does with a `ui.domain` in Claude's form and no key of its own is not known. Claude's, in `_meta.ui.domain`, is the first 32 hex
  of the SHA-256 of the connector's address with `.claudemcpcontent.com`, computed from the
  address each request was sent to (`/mcp`, the only path the server answers): Claude shows an
  error in place of a card whose `ui.domain` is not that, and lets a site framed in the card use
  `localStorage` only with one. The card's address hashes the card and its policy, Claude's origin
  aside, which differs by address and not by card.
- **A host runs `createApp()`, the package's main export, with its own site and name.** It takes
  the play page's `site`, the `build` page a chat with no card is sent to, by default the one beside
  the play page, `/h5p/build/` on `site`, which the card may open too, and the server's `title`; and, for a bundle such as a Cloudflare Worker, what
  `import.meta` cannot find there: `version`, `card`, `references` and `libraries`, the pack's
  `parts/` folder. No deployment of it is
  kept in this repository.

## The play page

`packages/mcp-app/play/`: the page the card frames, built by `vite build` into `dist/play/`,
beside the build page and the `assets/` the two share, the player, its runtime and the library
pack among them, which the package ships and `h5p-mcp-app` serves at `/h5p/` (#305). Its build page
link is the build page beside it, `../build/`. It came from missing-elements.github.io, whose copy
and another site's were the same file, so a change to the card's protocol took three pull requests.

- **Its look is the site's, unchanged.** `play.css` holds the site's rules the page uses, word for
  word, and the stylesheet is not minified, since the minifier rewrites rules. Checked against the
  site's page by computed style: four states, two widths, both themes, 491,520 values, none apart
  (2026-11-29).
- **A host serves `dist/` as it is, at any path.** Its addresses are relative, the theme script
  is allowed by its hash, and `NOTICE.txt` says which file is under which licence: the runtime and
  the libraries are separate files beside the pages, as in the VS Code extension.
- **A host names its feedback page in `host.json`, beside the pages, and the play page links it.**
  `{ "feedback": "/feedback/" }`: an address of the pages' own origin, read against the file's. The
  package's own file names nothing, so no link is drawn, and a host serves its own in its place.
  Another site's address is not linked: a card has the chat open its site's links and the build
  page's, no other's, so a press there would do nothing, and naming a third site would change the
  card and its policy, which a chat that lists the app has reviewed. A form kept elsewhere is
  reached from the host's page. The link stands on the line of the activity's type and size, where
  it takes no row: the bar is as tall with it as without at 280 to 760px (2026-12-10).
- **A host takes an answer of one press from the play page itself, at the address `host.json`
  names as `rating`**, of the pages' own origin as the feedback page is, so that an answer takes no
  tab. The page then asks "Did the activity work?" in a row under Download once a save is done or
  left to the person, and at once under an error, a link that carries no activity among them: what
  failed for the person is what the question is for. Asked as the activity began to play, in small
  words beside its type, it came before anyone could tell, and hardly anyone answered (the
  owner's, 2026-12-27). A save is what the page knows of the person being done; "it" would read
  there as the download. The person's own file as it came has no Download, and is asked about only
  where it shows an error. The row stands above the words on the save, which go after 8 s and would
  move its buttons; a screen reader is told the question with those words, or alone where it shows
  after them, as when `host.json` comes late. The page sends the press as a form by POST with `Accept: application/json`: `rating`, `worked` or `failed`, and `from`, `play`. With them
  goes what the page showed, `shown`, `activity`
  or `error`, and the content type, `type`, as `H5P.InteractiveVideo`, where it is one of the
  pack's: a "No" with neither told a host nothing it could mend (the owner's, 2026-12-21). A type
  the pack has not is a name a file's maker wrote, and is not sent; nothing else of the activity
  is, its title and its text among that. A 2xx is the host's word
  that it has the answer, and a `more` in its JSON, an address of the site, is where the feedback
  link leads after, as "Tell us more", moved beside the thanks. Any other answer, a redirect among
  them, is said as not sent, and the link stays the feedback page's: a form's address that sends a
  browser on to a page would otherwise read as an answer taken. The bar keeps its height with the question, 42px at 560px,
  and the row adds 48px once it is due (2026-12-27).
- **The card frames the page on the origin the request came to**, unless a host names `site`, as
  a Worker that serves no page does. The command takes the scheme from `X-Forwarded-Proto`, for a
  proxy that ends TLS, and a card per origin is held for 16 at most, since `Host` is the sender's.
- **It builds a link's `#source=` in the browser, as the build page does, and nothing leaves the
  browser.** A source over the player's `PARSED_MAX_SIZE`, from `./plan`, is refused, its inflate
  counted as it runs and read no further: a link's length does not bound what it inflates to
  (#382, `source.test.ts`). Framed, it tells the parent its height and each state, in words a screen reader is
  told too, and gives it the built file, which a parent that may not let the frame download can
  save its own way.
- **A source that names the person's own files asks for them** (`needs-files`): chosen here
  or dropped. Only an earlier card, which a chat's old reply keeps, gives an address for what was attached in the chat. They are matched by
  name, then one of a kind to one of that kind, and built once all are here.
- **Several files are listed, and the person places one that a name does not** (2026-12-27). The
  question was one sentence of names, and a file under another name was left out with no word: of
  eight pictures chosen, the two a camera had named stayed "still needed", and nothing but renaming
  them on the disk took them. So where a source names several files the question lists each by its
  name, with a picture of the one given and a button that chooses that one alone, whatever it is
  called (`placed`). Files given together are matched as before; those no name took are listed
  apart, each with the names of its kind still missing, and the person says which it is. A file of
  another kind than the path names is not taken, by a row or by a name, and is said: the build
  reads a file as its path's ending says, and would refuse it. A `.jpeg` is a `.jpg`, on the build
  page too, where a second choice replaces the first of its kind. One file named keeps the
  question it had, and says of each file given why it was not taken: one of another kind, or
  several of its kind, of which no name says the one.
- **A file the person gave is kept in the browser, and found by a later card** (#454). A card is a
  page of its own and remembers nothing, so every card asked for the same file.
  The page keeps what the person chose in its origin's Cache (`kept-files.ts`): a file's bytes
  once, by its name and a hash of the bytes (by name, size and date two files could be one: the
  review of #493), read in parts for the hash alone, a file taken from the copy being one Blob,
  which the browser holds as it will; the files a source was built with, by the source's hash; the
  file last given under each name; and a package by the fingerprint of its text. **The same source
  is built with its files and asks nothing**: a reply drawn again is that. **Another source that
  names a file the same way is offered it, shown, and uses it on a press**: a name is not what a
  file is, and a pasted picture is `image.png` in every chat, so the wrong one would play with no
  word. **A package is opened with no question where the card's changes name its fingerprint**,
  which is what the changes were written for; the card that reads a package first has none, and
  asks. It is looked in once the card has said it holds no file; with an earlier card, after the
  parent's moment, and not while that card's chat is bringing a file, so a file such a card gives
  goes first, and is not kept; where that file does not come, the copy is looked in then. Of
  several files, one an earlier card gives, or the person chooses, by a path's name takes the place
  of the copy's. A build that a file from the parent began while the copy was read is built again
  with what the copy held, or the question would stay with every file here. Kept for 30 days since
  a card last used it, 500 MB in all, the longest unused dropped first: every look in the copy
  first drops what is past its days, so they hold where no card writes again. **A keep is all or
  none**: files that weigh more than the 500 MB together are not written, and where the person
  unticks or forgets while it is written, in this card or another, or the browser has no room, what
  it wrote is taken back, a name or a source it replaced says again what it said, and nothing is
  said to be kept; cards that share the copy keep one at a time, by the browser's locks. A look the
  person forgets or unticks under gives nothing either. A preview, which plays a video from an
  address an earlier card gave, keeps the files the person gave too. Where the browser refuses the
  page its Cache no tick is offered. The question's tick, on until unticked and remembered (for the
  page alone where the browser cannot remember it), keeps nothing and looks for nothing when off,
  and unticking drops what was kept, since "Forget them" shows only under an activity whose files
  are kept; that drops all of it too, and either takes with it what the copy offered a question
  still shown. A picture in the question's list is drawn small on a canvas from the file's bytes,
  not loaded from an address of the file, which the code scan reads as the person's text made into
  a page. Storage of a framed page is the browser's per site on top, so each chat has a copy of its
  own; an older browser may share one between them, and the page cannot tell which chat frames it.
  No wrong file plays there: another source is only offered a file, and a package opens for its own
  text's fingerprint alone. It may be refused or dropped, and every failure is silent: the page
  asks. Not decided by the owner as built: that the tick starts on, the 30 days and the 500 MB.
  Tried in the MCP Apps repository's test host, where the next card found the file (2026-12-27).
  Not tried: in a card of a real chat, in Firefox or in Safari, where a framed page's storage does
  not last.
- **The page fetches the person's files itself, from the addresses its parent gives** (`links`):
  for an earlier card only, since this one gives none.
  A picture, whose size the build reads, is fetched whole before the build, one file after
  another, counted as it comes, and once more where it broke off; one that does not come is asked
  of the person. The page weighs a video by its answer's head. A parent may still give the files
  themselves (`files`), as the card did: a chat's old reply keeps the card it was drawn with.
- **A video or a recording may come as its address** (#92): the activity is built with it left
  there and plays at once. Such a package is a preview, since the address expires, so Download asks
  the parent for a new one (`needs-bytes`), fetches the bytes from it, shown coming while the
  activity plays on, and builds the package to keep.
- **A frame may be let save nothing.** ChatGPT's card dropped the page's own download with nothing
  said (2026-11-23), and in Grok a press did nothing (2026-11-25, #114). So a parent that saves
  files says so (#98) and is handed the package; one that opens links is handed a link to a tab
  of this page with `&links=` and `&save=1`, which fetches the files, builds the package and saves
  it with no press (#102). Elsewhere the browser is left to try, and the way by hand is said.
- **A parent may ask the chat for the page** (`asks`). Where a build with the files finds
  problems of the source's, the page offers the asking beside them, hands the parent the build's
  words (`ask`) and says how it went (`asked`), an answer to an asking from before another build
  left unheard; with no such parent the build page is the way,
  as before. The card's side and the reasons are above, under *The app server*.
- **A link may name a package to open in place of an activity** (`#package`, for `h5p_edit`).
  The page asks its parent for it (`needs-package`), then the person, plays the one that comes
  as it is, and reads it back. One that neither plays nor reads is said in the read's words; one
  that reads and does not play is a package, so the trouble is the browser's, as with one built
  here. It offers no download, the file being the person's own, and no build page, which takes
  no package. A package given where a source's files are asked for, by the parent (`package`)
  or chosen by the person, has those files taken out of it.
- **A tab that only saves draws no player** (#104), and closes itself a few seconds after the save,
  counted only while it is seen and focused, since a question of the browser's may be over it.
  "Keep this tab open" stops it. It builds from files only, never from an address.
- **Where the player cannot start, the page says so and offers a tab of its own, or, in a tab
  already, another browser** (#116): blocked third-party storage, WebKit framed by another site, a sandbox with no
  origin, plain http, an app's built-in browser. Not a player without the worker: some activities
  would play in part (the owner, 2026-11-25).
- **A video's host is asked nothing before the person's press** (the owner's, 2026-12-22). An
  activity whose video plays from YouTube, Vimeo, Panopto or Echo360 has the browser ask that
  host: H5P.Video loads the host's own player as the activity starts, and before it a build asks
  YouTube's or Vimeo's oEmbed whether the video is there (Panopto and Echo360 have none, and a
  package of the person's own is not built). Measured on the live page on 2026-12-22, a YouTube
  video had the browser ask YouTube, DoubleClick and other Google hosts, and take five of
  YouTube's cookies, as the page loaded, with no press: what a privacy check of the app found
  first. So the page looks in the source, or in the content of a package of the person's own,
  for what loads from such a host: a file's address (`path`) that H5P.Video's handlers take, by
  their own patterns, `y2u.be` among them (YouTube's and Panopto's answered in one pass: the
  patterns themselves take half a minute on 20,000 characters), and the address of a frame (H5P.IFrameEmbed's
  `source`, its character references decoded as that type decodes them, `frameRead`) on one (`videoHost`,
  h5p-author). A link, a text, a copyright's source and a page of a host that is no video load
  nothing and ask nothing. Where it finds one it builds nothing and starts no player: it names
  the host, says what the host learns, and goes on at the press on "Load the video" (state
  `outside`). YouTube and Vimeo are named so; a Panopto or Echo360 server, which a school may
  run itself, by its own name ("Panopto at video.school.example"), and the press is for that
  server. The press holds for that page and the hosts it named, and is kept nowhere: the next
  card asks again. A tab that only saves plays nothing, so it asks nobody: its build is refused
  each request to a host not let (`pastHosts`) and goes on without the host's word; asked to play
  there after, it asks. The build page says the same in its status, and builds at the press on
  Build after it. An address the player takes and a build does not, as `y2u.be`, is asked for
  first and refused by the build after. Not asked for: a picture, a recording or a video file at
  a web address, a frame a package embeds from a site that is no video host, and a package the
  page cannot read (cubic's and CodeRabbit's, on #481).
- **The press on "Load the video" may be kept, in the browser alone** (the owner's, 2026-12-22).
  Asked on every card, and again at each visit of a chat, a chat with several films is a row of
  questions. So the question has a tick, off until the person sets it: "Always load videos from
  YouTube in this browser". With it the page keeps the hosts' names in `localStorage`
  (`video-hosts`, a list of names and nothing else: `kept.ts`), reads them at each activity, and
  plays with no question. What is kept is read as it is each time and never added to what the
  page itself was let, so a choice dropped in another tab is asked for again in this one. Under the activity it then says so, with "Ask me again", which drops
  those hosts for the next card and the next visit; the video that plays plays on. The build page
  reads the same list, builds at once and notes the choice. Not kept in the activity's address:
  a card writes that address anew from the source at each drawing, so nothing the page adds to it
  lasts; the source is the model's, written before the person saw anything; and an address that
  does last, a tab's or a copied link's, would carry one person's yes to everyone it is given to.
  A browser keeps a framed page's storage apart for each site that frames it, so a yes in one
  chat app is not one in another, nor in a tab: more questions, never fewer. Where a browser
  gives the page no storage, the tick is not shown.
- **Download may leave the libraries out** (the owner's, 2026-12-23). A package built here
  carries its libraries, for an administrator's upload to a site that lacks them (*A package
  installs on an H5P site*, author.md). For anyone else they are weight: as built on that day a
  True/False is 882 kB with them and 1 kB without, a Question Set 1.3 MB and 2 kB, a Course
  Presentation 4.9 MB and 2 kB, and WordPress's default upload limit is 2 MB. So under the bar a
  tick, off until the person sets it: "Without libraries: a much smaller file, for a site that
  already has this content type". With it Download saves `h5p.json` and `content/` alone, each
  entry copied as stored and in its order (`withoutLibraries` of the author package, zip.js
  `appendZip`), under a name that tells the two apart, `…-without-libraries.h5p`, and the size
  under the title is that file's. It is made of the package that plays, once, when first asked
  for, and Download takes no press while it is made. Every way a file is saved here saves the
  one the tick names: the browser's link, a chat that saves files, and a tab that saves, whose
  link says which (`&bare=1` beside `&save=1`, out of the address once read); a preview's build
  makes it before anything is saved, and a preview is weighed without its libraries as it is
  built, manifest and content with the files' sizes, for the choice between a tab and the
  chat's own save. The chat is told of the package as built. A site takes the
  file where it has each library `h5p.json` names at that major.minor, or a newer version of the
  main one, as it takes a teacher's upload of the whole package, whose library folders its check
  does not read (author.md, as read in H5P core's source); any other refuses it and names the
  libraries. Not tried on a site: Docker did not start one on 2026-12-23. Not offered for a
  package of the person's own, which is saved as it came, with the libraries it had or none.
  The build page has it as a third link, "Without libraries" with its size. The choice is kept
  nowhere: a tick is for the download at hand.
- **A package's own scripts run in a tab alone, on the person's press** (the owner's, 2026-12-21).
  The page plays every package untrusted. One of the person's own that carries a library the pack
  lacks is refused by the player with `missingLibraries.carried`: the file's trouble, not the
  browser's. Before, a frame took every `bad-archive` of a package that reads for an archive it
  could not keep, and blamed third-party cookies. In a tab the page asks, naming the libraries and
  what their scripts could do on this site, read or change what other activities left in this
  browser, and a press plays the file `trusted`, with `libraries="pack"` for what it lacks, as the
  demo's app does. In a frame it never does, whatever the person would accept: a package's script
  runs on the page's origin, where it could drive the page and through it the card, which sends
  the chat messages in the person's name and adds to the model's context. So a frame offers the tab (`own`), where there is no card. A
  changed file that plays only with its own scripts is said to the chat (`stopped`). The tab's
  link carries the changes with their fingerprint (`#package&changes=…&mark=…`), and the tab makes
  them again on the file the person chooses, and says under the stage what they did (cubic's, on
  #477). With no fingerprint the link carries none, since a download, which holds them, would be
  changed twice: the card says to download the file and choose that. The same link is the way on
  where a browser keeps the player from starting in a reply, so that tab makes the changes too.
  A library that neither the file nor the pack has is said as the player says it, where another
  file is asked for: such a package plays nowhere until a release's pack has the library. To play one inside a reply would take an origin of its own, with no line to
  the card (not built).

## The build page

`packages/mcp-app/build/`: a source a chat wrote becomes a `.h5p` in the browser and plays, with
the package and its source to download. It came from missing-elements.github.io, whose page now
loads this one's script, so the build page is one file wherever it is served: by `h5p-mcp-app` at
`/h5p/build/`, by the site `h5p-embed` writes, and by missing-elements.github.io around a landing
page of its own.

- **Its look is the site's, unchanged**, as the play page's: `build.css` holds the site's rules
  the page uses, word for word.
- **It has no inline script.** Its first script, `start.js`, sets the theme and `linked` before the
  page paints, from a file: the embed site's header policy, `script-src 'self'`, takes it as it is.
- **Its script has a name that stays, `build/build-page.js`:** one line, which loads the hashed
  script in `assets/`, kept by a browser for good. A site with a page of its own around the build
  loads it into markup with the same ids; what only such a page has, the sample that plays, the
  page does without. The embed site sends `build/` with `no-cache`, since the names there stay.
- **What it fetches is beside it, at relative addresses:** `sample.json`, the source the box holds
  for a visitor who came with none, and `types/`, the h5p-author skill's type files, copied for the
  chat with a source's problems (#172).
- **A source with problems is listed, each a button to its place**, marked in the editor,
  CodeMirror, loaded apart so the textarea works where it cannot load. In a shadow root: the
  policy refuses a `<style>` the editor would add to the page.
- **A link's source is followed in the address**, replaced, not added to the history, once the
  source is JSON and another source, so the address can be copied to send it on.
- **What the person changes outside the chat reaches it only in the `.h5p` they choose in the card**
  (the owner's, 2026-12-16). The build page and any other editor send the chat nothing, and a
  small fix asked later of `h5p_play` builds the chat's own source again, without the person's
  edits. So `h5p_play`'s answer, unless the chat draws no card, says that where the person says
  they changed it elsewhere, the chat asks for the file and changes it with `h5p_edit`, not from
  what they say; other fixes and a new activity stay `h5p_play`. The build page, opened from a
  chat, says to ask the chat there and choose the download in its card. Not in the instructions, which go with every message
  and are at their size.
