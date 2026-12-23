# The author package

`@missing-elements/h5p-author` builds a playable package of any content type in the pack from a
source of only what an author would write: `{ type, title, language, license, authors, params }`,
`params` holding the fields that differ from their defaults. The owner's design (#100): the
content type is chosen with the user first, the h5p-author skill has a file per type so no agent
works out how a type is built, the skill is short, and one package covers the whole pack. A
source is 1,000 to 1,800 tokens where a `content.json` written by hand was about 3,500, after
reading 3,900 to 9,500 of a type's semantics. The first skill's quiz format is still a source the
build takes (`lib/quiz.mjs`). The skill runs the verifier once, which plays untrusted by default: the
build already holds text to the content check's rules, so the check finds nothing, and `apps/skills`
plays every example untrusted.

- **One generator, three ways to run it.** `ContentGenerator` runs `lenient` for the sweep
  (`apps/demo/scripts/lib/sweep-content.mjs`), keeping what its files write and filling every
  required field from samples; authoring, checking every written value as H5P's editor would let an
  author save it and reporting every problem with its path at once, so a fix is one round; and
  `saved` (*Saved content is checked as the build checks what it writes*). Authoring refuses a
  field the semantics do not name, an unknown option, a number out of range or with decimals the
  editor refuses, a list too short or long, a required field with no value or default, and
  sub-content of a library the field does not take. The editor is the rule (*The editor is
  pinned*): a new list starts with `defaultNum`, `min` or one item; a field its `showWhen` hides
  is not asked for, the rule's `../` climbing a level for each group and list as `findField`
  does; media are required where the semantics say so and optional where a type plays without
  them (H5P.Video's poster); a library default nobody opened, Interactive Video's summary task,
  is left as the editor leaves it.
- **Text is stored as the platforms store it.** A plain field is escaped as `htmlspecialchars`
  does, existing entities kept, and a tag in it is noted, since a learner sees it as written. A
  field the editor gives its rich-text widget (`widget: "html"`, or a ShowWhen that draws one) takes
  the markup the content check keeps for it (its tags, `div`, `span`, `p`, `br`, and what they
  imply), checked here rather than filtered later: any other tag, an event handler, a style the
  field does not allow, a script address, a comment, or a quote a tag leaves open, read as a
  browser reads its attributes, is a problem by name. The last is what a `>` inside an attribute
  makes: the content check ends the tag there, while a browser reads on and loses the text in
  between (#222). Plain text in such a field is wrapped as the widget wraps typing: in `<p>` where
  `enterMode` is `p` or the tags offer headings, `pre`, `p` or `div`, in `<div>` otherwise. Every
  plain default is escaped too, and a `null` default (Course Presentation's colours) is left out,
  which the content check would otherwise warn about. Every type file's example plays untrusted
  with no warning, which is the test of this.
- **`tags` say what the check keeps, the widget what an author writes.** `takesMarkup` is the
  rule, in the build, its messages and the type files. Five of Question Set 1.21's fields list
  `tags` but are plain boxes in the editor (`ns.Text`, which stores `htmlspecialchars(value)`):
  the intro title, the result message, the progress text and the two old greetings, the only text
  fields in the pack where the two disagree. The set draws the first two as `textContent`, so
  markup there showed as tags. Defaults still go by `tags`, since the editor puts a default in
  unescaped and the server filters it by `tags`; saved content is checked by `tags`, as the
  content check keeps it. One departure, the owner's call: in a plain box whose field lists `tags`,
  an apostrophe is stored as typed, since H5P.Components shows the editor's `&#039;` as written and
  the content check keeps an apostrophe there. A `"` stays `&quot;`, since the editor puts a stored
  value back into its box unescaped (`ns.createText`); `&`, `<` and `>` stay escaped and are
  noted. Letters are stored as typed everywhere.
- **Some types need what their editor widget does.** Course Presentation, Interactive Video, Game
  Map, Branching Scenario and Drag and Drop are edited on a slide, a video, a map, a tree and a
  picture of the task, which set fields the form hides (`widget: "none"`). `lib/types.mjs` does each one's work on the generated content,
  wherever the type appears:
  - A slide's unplaced elements are stacked: text as tall as its lines as CP 1.27's stylesheet
    draws them (10.8 px per 640 in lines of 1.25em, `SLIDE_TEXT`), pictures shrunk in shape, a
    question in what is left, with a note when a slide holds too much. On a slide with room and no
    question, text is set larger, in steps up to twice, as large as fits with its pictures whole
    (#145). The size goes on each block, not a span inside, since CP gives a paragraph's lines in
    em and a span would inherit them as a length; it is written as the content check writes a
    style, so an untrusted play changes nothing. A size the source sets is kept.
  - Interactive Video's interactions are placed apart, clear of what shows at the same time, and
    named by their library; a poster is sized by what it holds, in IV's em (a 16:9 video is 40 by
    22.5): a picture in its shape, a text as wide as keeps it short, a question 17 by 16. The
    editor's 10 by 10 hid a question's Check button behind a scroll.
  - An Interactive Video sends its score (`completed`) only when the learner presses Submit on a
    submit screen. It opens when the video ends, if a question was tried, and from the star in
    the control bar. Where a source writes no `endscreens`, a build puts one at 86400 s, past any
    video's end: the library moves a screen past the end to the end as the video loads
    (`addControls`), by the length its player says, so one time serves every source and a source
    that changes its video. Measured with an MP4 and a WebM file, YouTube, Vimeo and Panopto;
    Echo360 not: it plays only where a video's owner made an H5P link, and none was at hand (#319). A
    screen written past the end is at the end too, and not refused. The build's label is the
    word alone, `Submit screen` in the content's language, which the library replaces as it
    moves it.
  - The build's own submit screen reads back left out, and any other as stored. None reads back
    as `[]`, with a note where the video has a question or a summary, since it then sends no score.
  - Stages get ids and types, neighbours named by label become indices both ways, and end screens
    are numbered.
  - A Drag and Drop's boxes with no place are laid out (#295), and those with no size sized: the
    elements in rows, each at least as wide as its text by widths measured per character in the
    player; the zones below, each at least as wide as its label or its words and tall enough for
    the words right in it; all of them below any box placed by hand. With no background picture
    the task is as tall as they need, shorter or taller than written (#297), and a zone laid out
    shows its label, the one thing that tells it apart. With one, a task with no height written
    takes the picture's shape, since the player stretches it over the task and the editor's size
    widget never follows it; a height written is kept, and one of another shape noted, so a
    package read back keeps the editor's size. With every zone placed, the elements go in a band
    clear of them (the foot, the head, the right, the left), else each in the lowest free spot;
    zones left out go in rows as above, with a note that the rows know nothing of the picture; and
    a zone's background is clear unless written, since an opaque one hides what it names and the
    player lights zones up while a word is dragged. A group written in part takes the rest from
    its default, as `read` writes a height alone. The model places those zones as the box around
    each thing; shown the picture, Haiku put 46 of 46 zones on their parts over 9 runs. `x` and
    `y` are percent of the task, `width` and `height` em at 16 px to `size.width`; models wrote
    all four as percent, so written boxes past the task or over each other get one note. Asked for
    five English words to match on route 1, Haiku left the places out in 5 of 5 runs with the type
    file, and the 3 played had no box over another.
  - It checks what those widgets would not let pass: a scenario node with no next, a link to no
    node, a loop no path leaves; a map with no start; a hotspot question with no right area; a
    hidden field nothing set. Lists such a widget draws start empty.

  All of it runs on content in the form H5P stores it, in `checkContent`, so it holds saved
  content too; only Game Map's `before` works on the source, turning its numbers and labels into
  the stored text.
- **Media are copied and described.** A file is `{ path }`, beside the source or an `http(s)`
  address downloaded at build time. It lands under `content/images|videos|audios|files/` with its
  MIME type, an image's size read from its header (PNG, JPEG, GIF, BMP; a JPEG's segments walked
  to its frame header, which a colour profile can push past 64 kB), and its copyright, on H5P's
  own list of types (no SVG, no WebP). A copyright names its licence's version `version`, where a
  source names its own `licenseVersion`; that word in a copyright is refused with the value to
  write as `version`, since a run told only the fields a copyright takes deleted it, and the
  version with it (#285). A video's or a recording's container is read: an mp4 or an
  m4a by its index, after `ftyp` or, as in an older file, `moov`, `mdat`, `free` or `wide`, any
  other by its first bytes. One its field does
  not take is refused (a video takes MP4, WebM and Ogg; a recording MP3, M4A, WAV, Ogg and WebM):
  a web page at an address that ends `.mp4`, as a wiki's file page or a share link answers, built
  and passed the verifier before (#218). An mp4's index is read through the normalizer's
  `mp4Info`, the walk its faststart uses, in Node and on a page alike, and on a page the index is
  moved to the front by the normalizer's plan, `faststartPlan`, the file made of the given one's
  slices and the rewritten index (#218, item 5). No index to read is a
  problem. Where the index lists tracks, no sound or no picture is a note, a silent video being
  one an author can mean, and so is HEVC. Where it gives a length, that holds an Interactive
  Video's times (`videoTimes`): an interaction that ends past the video's last whole second is
  refused with where it would play, since H5P.InteractiveVideo 1.28 moves it as it loads
  (`loaded()`) to end there and start as much earlier, so one that starts past the end shows
  before it (#285; written at 9.6 to 14.6 s on a 10 s clip, it played from 5 s in the verifier's
  browser), and H5P's editor caps those times at that second too. A bookmark, an end screen or a
  start past the end is refused, since it is never reached. No time is named in a list
  where an item was refused, since the list's indices no longer match the source's. A download
  is given up after a minute with no byte, not after a fixed time. A YouTube, Vimeo, Panopto or
  Echo360 address stays an address, as the editor
  embeds it, and only where H5P.Video's own pattern for that host takes it, since an address none
  matches goes to its HTML5 player, which cannot play a page: a Short or a live stream is written
  as its video's watch address, and another form on those hosts is refused by name. A YouTube or
  Vimeo address is asked of the host's oEmbed, which answers anyone, a page too (#218): an address
  holds to its form only, and a made-up id built and showed a dead player. What a status means is
  each host's own list (`answers` in `media.mjs`), as seen on real videos on 2026-11-20. YouTube:
  400 for an id it never had and 404 for a video taken down, both a problem; 403 for a private
  video, a note, since its owner can open it; 200 for one that asks a viewer's age; 401 was not
  seen, is said to be embedding turned off, and is a note. Vimeo: 404 for no such video, a
  private one, and an unlisted one given without the rest of its link, a problem that says so; a
  video behind a password or let to some sites only answers 200 (Vimeo's help centre), and its
  403 is Vimeo refusing the asker's network, so it says nothing.
  - **Only the host's own answer counts.** A sandbox's proxy or a school's filter answers for the
    host, and would otherwise refuse a build with no way round, or put a note on every video.
    Both hosts send a status that is no video in a way of their own (`sends`): YouTube that
    status's words alone ("Bad Request", "Forbidden", "Not Found", and "Unauthorized" expected
    of the 401 that was not seen) under its JSON type, Vimeo a page of them ("404 Not Found",
    `text/html`). A status that means something counts only when
    it comes so, its own words and the host's type; a page of the box's own, the words under
    another type as a small proxy sends them, or another status's words say nothing, as do any
    other status, no network, and no answer in ten seconds, and the build goes on. A box that
    copies both the words and the type would still be taken for the host: none was seen. If a
    host changes how it answers, the check goes quiet, not wrong.
  - **A host that does not answer costs ten seconds once.** Videos are asked one at a time, and
    after the first with no answer that host is not asked again in that build; the other still
    is. One video named twice is asked once. YouTube is asked by the video's watch address, since its oEmbed answers 404 for
    the `/embed/` and `/v/` forms of a video it has.
  - Panopto and Echo360 answer no one and are not asked. A read asks nothing. The tests never
    ask: a setup file answers for both hosts (`tests/helpers/oembed.ts`).
  `build.test.ts` holds each accepted form to the patterns in H5P.Video's scripts. A package with
  media goes through the normalizer's `normalizeArchive`, stored and laid out to stream. An addon
  whose pattern the text matches, H5P.MathDisplay for LaTeX, is carried as a site with it
  installed exports it.
- **A file's facts are one command away, and what only eyes can check is a note** (#260). For five
  types a source holds numbers that mean something only against a file: an Interactive Video's
  times, and the places of Image Hotspots' hotspots, of Find the Hotspot's and Find Multiple
  Hotspots' areas and of Game Map's stages.
  - `h5p-author media <file or address>…`, `describeMedia` and the local MCP server's
    `h5p_media` say what a file is before a source names it, by the build's own readers
    (`MediaStore.describe`): a picture's size, a played file's container, an mp4's length and
    what a build notes of its tracks, a hosted video's host and the length it says; a file at a
    web address is downloaded as a check downloads it. `mediaLine` is each in a line. It needs
    no pack. Measured on 2026-11-25 in Claude Code, a 10 s mp4 attached and nothing said of its
    length: with the skill's "know the video's length" alone, Haiku and Sonnet each wrote an mp4
    parser of their own before the source in 6 of 6 runs, over routes 1 to 3; with `media`
    named in the skill, they ran it and wrote none in 4 of 4 on route 1.
  - **Vimeo says a video's length, and an Interactive Video's times are held to it.** Its oEmbed
    answer for a video it has carries `duration` in whole seconds (`length` in `HOSTED`);
    YouTube's carries none, and Panopto and Echo360 are not asked. It counts only as JSON that
    names Vimeo with a length above zero, so a box that answers 200 for the host says none. An
    interaction is held to that number of seconds, as the library holds it to its player's whole
    seconds. A bookmark, an end screen or a start is refused only when it is more than a second
    past that length, an allowance for the rounding, and the problem says whose word the length
    is.
  - **A build says the length it held the times to.** A result's `lengths` has it for each
    Interactive Video's video, by the name the source gives it, and the command line and both
    servers say each (`lengthLine`), so that whoever changes the times next starts from it.
  - **What is placed or timed by numbers alone is a note of the build's**, one for each list of
    hotspots, areas, stages, drop zones on a picture or an Interactive Video's interactions (not
    its bookmarks or end screens), saying how many and to look at them in the preview (`byNumber` in `types.mjs`). It
    is said whether or not a model looked at the file, since only a person's eyes check a place
    or a moment; and by the build, not `checkContent`, so a check of saved content says none.
    The skill passes a build's notes on. Its own sentence in the brief, to ask the user to check
    them, reached the reply in 6 of 16 runs; with the note, in 8 of 8.
  - Not built: the length of a WebM, an Ogg, a WAV or an MP3; asking the person for a video's
    moments; a grid drawn over a picture. Shown a picture of five shapes 5 % of its width
    across, Haiku and Sonnet placed a hotspot on each within one percent in 14 of 14 runs with
    no grid, and opened a picture named only by its path in 5 of 5; other chats' models were not
    measured.
- **A chat's attachment is copied beside the source and named by its name** (#266). Measured on
  2026-11-25 in Claude Code as a chat with a code sandbox, the attachment's folder said as a
  chat's sandbox says it, with a picture for an Image Hotspots and a 10 s mp4 for an Interactive
  Video, on routes 1 to 3, and with a picture named only by its path on route 2: Haiku and Sonnet built
  in 16 of 16 runs, 14 at the first build, each
  copying the file beside its source and naming it by its name alone, none by a path made up.
  The build's line said "1 media file" in all, and the verifier, where npm answered, passed.
  The two that lost a round: an Interactive Video's text written as H5P.AdvancedText, which its
  field does not take, as the type file now says; and a bundle unzipped into `parts/`, leaving
  the index at `parts/parts`.
- **A picture the skill draws is a diagram, a chart or a flat illustration, its copyright
  `{ "license": "U", "author": "Generated with AI" }`** (#151, the owner's call of 2026-11-26).
  The rule before, that media come from the user, left a type that needs a picture without one,
  and did not stop the drawing: given that skill and no picture, Haiku drew a flower for an Image
  Hotspots anyway and marked it CC BY 4.0 by the user. The brief (`references/authoring.md`)
  allows one where it teaches what words alone do not, or where the type needs a picture, and
  holds the rest:
  - Never a photograph or anything that passes for one, a real person, a brand or logo, a known
    character, or a named artist's style. A picture tool's web address is never a `path`: the
    build would download it, under that tool's terms.
  - The picture's copyright is `U` by "Generated with AI" whatever the work's licence, since the
    user did not make the picture, and the reply offers no other. Told only the copyright, two of
    four replies offered to put the picture under the user's CC BY; told "never offer", one of
    five; told the reply offers no other licence, none of four.
  - Drawn with what the sandbox has, nothing installed, since before the brief said so, one run
    with no Python drawing library installed Pillow with pip, into the machine's own Python.
  - Looked at once before the build, where the chat can open a picture: before that line no run
    did, and one Image Hotspots had its stigma under a petal and a stamen's spot off the stamen;
    after it, every run that drew did.
  - Its alt text names the parts and what leads to what, and the reply names each picture and asks
    the user to look at it before learners do, since a diagram teaches a wrong thing as easily as
    text does.
  - Measured on 2026-11-26 in Claude Code on Haiku as a chat with a code sandbox, asked for a
    Course Presentation on the water cycle and an Image Hotspots on the parts of a flower, with no
    picture given, at $0.012 to $0.023 a run. On the final text, with matplotlib and Pillow the
    two drew in 2 of 2; with a Python that had neither, the presentation was left without a
    picture and said so, and the flower was drawn with Python's own `zlib`, nothing installed.
    Every picture drawn on any draft of this brief was marked as above (12 of 12), with alt text
    naming its parts, and every package of those drafts passed the verifier.
- **A build that acts on what a model wrote can be confined** (#220, for the local MCP server of
  #219). The command line reads any path a source names and fetches any address, which is right
  for a person's own command.
  - `within` is a list of the folders the output and every local file a source names must be in,
    judged on real paths, so `..` and a link out are refused; one folder given as a string is
    refused, since it would be read letter by letter. It is judged before the file is looked for,
    and a confined build's problems name no path but the one written, so a model cannot map the
    disk around the folders or read the user's name in a path. A file the build cannot read is a
    problem of the source's, found where the file is looked for.
  - `check` (`build --check`) runs a build's checks, `checkContent` being `composePackage`'s, and
    writes no package; a media file named by web address is still downloaded, to a temporary
    folder removed after, and a video on the four hosts stays an address.
  - `unread`, with `check`, checks a source whose files are elsewhere (#270): the app server's
    `h5p_play` gets a source and never the files a person attached in the chat, which only their
    browser reads. No file is looked for, none downloaded and no site asked; a file named by a
    path is judged by its name, which must be of a type its field takes, and listed in the
    result's `unread`; one named by a web address is left as written. A picture then has no size
    and a video no length, so what a build says of those is not said.
  - `publicFetch`, passed as `fetch`, refuses every network that is not the public internet on
    every hop, through `net.BlockList`, which matches an IPv4 address however IPv6 writes it
    (`[::ffff:7f00:1]` is loopback). The local IPv4 ranges are refused behind NAT64 and 6to4 too,
    and so are the IPv6 ranges no web host is on. A name that does not resolve gets the words a
    local one gets, so a refusal does not tell which names a local network has. A redirect to
    another origin drops `Authorization`, `Proxy-Authorization` and `Cookie`, and the signal stops
    a lookup.
  - Limits: it resolves a name and then asks, so it guards against a model's mistake or a planted
    address, not a hostile network; and `within` is no guard against another process swapping a
    path for a link between the check and the use, since Node has no directory handles.
- **The outline is the content for a review, read through the semantics** (#220). Every result has
  `outline`, made when it is first read. `outlineOf(libraries, content)` takes its arguments as
  `checkContent` does, refuses them the other way round, and cuts at a `limit` only where one is
  given. It writes the text fields a learner reads that hold more than their default, which in
  loaded semantics is the content language's, so interface texts drop out in any language; a rich
  text's blocks apart by ` / `, a tag inside a word taken out with nothing in its place
  (`H<sub>2</sub>O`); a ✓ on a `correct` item, a `correct` select's answer, a score range before
  its feedback. Settings are left out, and with them a group or a list the editor does not draw
  and a text no label names, which a widget of the type's own sets (found by a scan of the pack).
  What a few types say only by position or number is one table, `TYPES`: Single Choice Set's and
  Summary's first item is the right one; slides, chapters, questions and a scenario's content are
  numbered; a question title the build gave (`questionTitle`) is not written; a scenario's links
  name those numbers; an Interactive Video's interactions and bookmarks start with their times.
  The tags a text holds are taken out by `stripTags` in `text.mjs`, one function for the
  generator, the layouts, `schema` and the outline, reading markup in the content check's pieces
  (`PIECE`): a tag runs from a `<` before a letter, `/` or `!` to the first `>`, and each becomes a
  space, never nothing, as CodeQL asks of a tag remover. The outline splits rich text at its tags
  (`tagsIn`) and plain text at its line breaks before it reads entities, so no encoded text can pass
  for a break.
- **The pack is pinned.** The dependency is `workspace:*`, published as the exact version
  packages/libraries has, so a release builds with the libraries it was tested with and one command
  needs no project set up; `--libraries` names another `parts/` folder. Each part is checked against
  the index's SHA-256 before it is read. `prepublishOnly` refuses while that version is not on npm
  with this checkout's index (`scripts/check-pack-published.mjs`, which checks the player it pins
  and the normalizer's `./crc32` too, and holds the normalizer's version to 1.5.0, the first with
  the `faststartPlan` the page's build imports, #218).
- **The player's library rules, not copies of them** (#106, the owner's rule: reuse what another
  package has). Which libraries content names, an addon's patterns and which parts of the pack a
  package needs are the player's: the build plans with `planPack` from the player's `./plan`. Two
  things stay here: a check that every library the content and the parts name was planned, since
  the plan leaves a gap without a word; and the order, depth first from the content type, which
  `h5p.json` and the zip's folders follow, because the runtime keeps that order between libraries
  that do not depend on each other and so decides whose stylesheet comes later (`build.test.ts`
  holds it). `./plan` is not covered by docs/compatibility.md, so the player is pinned exactly and
  published first, and `check-pack-published.mjs` refuses to publish until it is on npm and its
  `./plan`, read off jsDelivr, exports every name the package imports from it (#382). A tool beside the build takes what the build loads (`openPack`, `loadLibraries`), its
  text rules and `checkContent`. The runtime's library-name parser, content check and content
  upgrade stay out: they are GPL-3.0-only.
- **Saved content is checked as the build checks what it writes** (#107). `checkContent` runs the
  generator `saved`, for a tool that changes a saved package: files and metadata taken as saved
  and held to what the platforms keep of them (H5PContentValidator's `_validateFilelike` and
  `validateLibrary`, and the licences the core's copyright dialog looks up, `lib/metadata.mjs`);
  each part's `subContentId` kept unless H5P would not keep it or an earlier part has it, since the
  core names a part's statements by it and an LRS would otherwise count every question as new; a
  markup field's text not wrapped again. Then the layouts' `after`, the titles and the hidden
  fields nothing set. The build runs it last, on what it writes, and adds what it finds except
  where the source has that problem already or the generator refused what was written there, so
  the two hold content to one set of rules. The semantics are the package's own where it carries a
  library's major (`packageLibraries`, over the player's `ownLibraries`), the pack's otherwise; a
  field only another minor has is noted and kept, since the player upgrades content as it plays.
  Content written without its defaults comes back with them, as the editor saves it. Three things
  the editor saves for an author who never touched them are taken as such: an optional group
  holding nothing an author has to write, empty texts included; the item an optional list starts
  with; an optional select at its empty choice. A group that is sub-content gets an id in a build
  too, as the editor's `initSubContent` gives one, since Summary names a statement's statements by
  it. Of the owner's 88 real packages, 61 report nothing; the others hold what their editor let an
  author save, such as an empty alt text or styles pasted from Word.
- **A build takes what H5P's editor saves and its upload keeps** (#302, an audit against
  h5p-php-library and h5p-editor-php-library of 2026-11-20). So:
  - a select's value is stored as its text, an optional group's fields are optional written or not,
    and a number under `showWhen` is whole, as the input drawn inside it;
  - a part's licence is "U", since H5P lists each licensed part under the rights of use; H5P.Image,
    H5P.Video and H5P.Audio hide their file's copyright (`disableCopyright`), so the file's goes to
    the part's metadata;
  - a file's CC0 1.0 and CC PDM are PD with that version, and a version is one its licence takes;
  - a media name loses a leading `_`, which the upload skips; a hosted video address is a video's
    one source; a quality label (`metadata.qualityName`) is kept; a type served under another name,
    as `image/jpg`, is its own;
  - `<b>`, `<i>` and `<strike>` are written `<strong>`, `<em>` and `<s>` where the field takes those,
    and what H5P's filter changes is refused: a style not in double quotes, a hex entity of an odd
    number of digits, a word before a colon in an attribute;
  - a title and an author's name take 255 bytes and no line break, a language letters and hyphens
    up to 10, `source` a lower-case http(s) address up to 255 characters, a bare host getting
    `http://`, and a year -9999 to 9999; `licenseExtras`, `changes` and `authorComments` are fields;
  - a part whose field lists its library at another minor than the pack's is refused, and the type
    files leave it out: Moodle 4.5.15 removed such a part when it showed the content
    (`validateLibrary`), and threw while filtering one named at the listed minor it lacked. Game
    Map, AR Scavenger and KewAr Code lose Course Presentation, Interactive Video, Question Set,
    Drag and Drop and Image Hotspots by this; AR Scavenger and KewAr Code a few more.
  Left as they were: a CC licence with no version, which H5P shows as 4.0; colour values.
- **A part keeps its id from one build to the next** (#378). The core names a part's statements
  by its `subContentId`, so a new one makes an LRS count the question as new. A source may write
  a part's id, and a build keeps it unless H5P would not, or an earlier part has it, which is a
  note; a part a source gives none gets a random one, and a field's default content, which a
  source does not write (Interactive Video's summary task), one worked out from its place
  (`placeId`). A read writes each part's id in the source, and a build writes the ids it gave into
  the source it hands over (`withIds`), where the source has the part at the content's place: a
  read and a build, or a change to the source kept with the package, keep them. A model writing a
  source needs none. Every zip entry has the pack's parts' date (`ZIP_OPTIONS`), so a source with
  its ids builds the same bytes each time. Every type's example, built, read and built again, is
  the same content, every part's id too.
- **A package reads back into a source, by the generator's own rules walked back** (#236, step 3
  of #219). `readPackage` and `h5p-author read` write the source a build would take to make the
  package again, its media beside it at the paths the source names them by.
  - Its own fields are `h5p.json`'s; a package with no author reads as "Unknown". `params` are
    `content.json` as `checkContent` returns it, less what a build fills in, worked out by
    `ContentGenerator.written`: of each field, what the generator writes there with nothing
    written, at the field's own level with the saved values beside it taken as written, so a
    `showWhen` reads them as it reads a source. The libraries are loaded in the content's
    language, so an interface text equal to its translation drops out as any default does; so
    does one equal to the library's English, which an editor set to English saves in content of
    another language, and so does a group left with nothing else, with one note counting them
    (#380). A build then writes the content's language, and an English word an author kept on
    purpose there is lost with them.
  - The content first gets the three repairs H5P's core makes each time it shows it, by shape, as
    the player's trusted boot makes them (`repairContent` in security.md), each noted (#377): a
    slot left empty is left out, and a build asks for one a field requires; a path's `#tmp`, and
    its climb into another content's folder or the editor's, are cut. The file at the cut path is
    then written beside the source, and one the package lacks is named for a build to ask for.
  - Left out besides: a part's metadata but its title; a title the build gives, its
    content type's or Question Set's own (the layout's `read`); and what H5P's editor saves for an
    author who never touched it, as `checkContent` takes it: an empty text or choice, a list it
    started whose items are only an item's defaults (Interactive Video's text track with no file),
    and a default's content nobody opened (its summary task). Markup that is only the blocks a
    build wraps typing in is written as the typing (`unwrapText`, held by `wrapText`); Game Map's
    neighbours go back to numbers. Positions and sizes are kept as written.
  - The source is then built in memory, the package's files standing for themselves, and held to
    the content as checked: a text, a number, a flag or a title that comes back otherwise is
    written as stored, anything else is a note, and so is what a build of it would refuse.
  - Only content for the pack's major.minor of every library it names is read; any other is
    refused with both versions named, since moving it is the library's own upgrade, the runtime's
    (GPL). Of the owner's 88 real packages, 58 were refused so, mostly Interactive Video 1.27 and
    Course Presentation 1.25 and 1.26. Of the other 30, 27 build as read; 3 need what their notes
    name: pictures missing from the package, styles pasted from Word, and a question with one
    answer.
  - What a source has no field for is said and left out: the title for screen readers, and a
    part's own licence or authors, a build giving a part "U". A picture's, a video's or a
    recording's part's are read as its file's copyright, which a build puts back in the part.
  - An archive is untrusted: only the media the content names are written, under the folder, each
    path checked before anything is made, so that a link in the folder leading out of it stops the
    read; a file named by a path that could lead out is left out of the source, which so names no
    file outside its folder; one whose entry leads out of its folders is not read. Its
    `h5p.json` or `content/content.json`, the only JSON it parses, is refused unread where it
    declares or carries more than the player's `PARSED_MAX_SIZE`, from `./plan`, since parsing
    holds it whole (#382). Nothing is
    written over, and nothing at all where a name is taken; a read that fails takes away what it
    made. Every type file's example, built, read and built again, is the same content and media
    but for the ids, with no note (`read.test.ts`).
- **A page builds too** (#108). The package has three entries: `.` for Node, `./core` for what
  needs neither Node nor a page, and `./browser`, the core and a page's `openPack`,
  `buildPackage`, `readPackage` and `packageFiles`. They are subpaths and not the `browser` condition, which TypeScript ignores
  unless a project sets `customConditions`. One build: everything but where the pack's bytes, a
  source's files and the package are is `build.mjs`'s, and `node.mjs` is the only module that
  imports `node:`, which `page.test.ts` holds the entries' imports to.
  - **A part is read whole and hashed with `crypto.subtle`, in Node too.** SHA-256 needs every
    byte, `crypto.subtle.digest` takes no stream, and ranges fetched after the check would be
    bytes nobody checked.
  - **What a page names the pack by.** The `pack` export as the page's bundler emitted it, or the
    address of a copy of `parts/`, whose `index.json` is held to the player's shape by
    `packLibrariesIn` from `./plan`; http(s) only, as the player reads a copy.
  - **Media are given as `File`s, by the names the source gives them, and stored with their sizes
    and CRC in their local headers**, so the player reads each one's size off its header on a
    host without `Range`. The CRC is the normalizer's, through `./crc32`. An mp4 is not moved to
    start in a page: that is the normalizer's, in Node.
  - **Content made for an earlier minor is first moved to the pack's minor, by the libraries' own
    steps** (the owner's, 2026-12-13, for the app's `h5p_edit`: a card a chat keeps plays from its
    source with the libraries we serve, never with the person's file). `upgrade.mjs` runs each
    library's `upgrades.js` as the frame does (*Content written for an older minor is upgraded* in
    frame.md), written anew for this MIT package: the steps after the content's minor up to the
    pack's, lowest first, the main library's, then each part's, found by its shape, then the parts
    in what a step gave back. Each move is a note. The steps are the libraries package's
    `upgrades` export, loaded when a read needs them. A later minor, or a library the pack has
    not, is still refused, since no step moves content back; so is a read where a step fails or
    a part's steps are not known. A package's content can make a step loop for good, an object
    with a `length` of 1e12 where Memory Game's step expects a list: Node's read calls each
    step under a `vm` limit of 1 s, which stopped that one at 317 MB, and a page has no such
    place, as the frame has none for the same step when it plays the package. Where a step
    changes the title, as Interactive Video's to 1.20 takes its start screen's, a note says
    so. The first note says that a build of the source is for newer versions than the
    package's, which its own site may not take, and the core it needs (`coreNeed`, the clause
    the build's line, `coreApiLine`, is made of). The card shows no build's line, so the note
    is where a chat learns it, and it is first since the card hands a chat only the first
    4,000 characters of the notes. Of the 64 packages on the owner's computer (2026-12-13), the 8
    made for earlier minors read: 5 build again unchanged and the verifier passes them; 2
    Interactive Videos hold empty required fields as saved, and a Game Map a Drag and Drop its
    Game Map 1.5 lists at 1.14 (#396). The 2 made for later minors, and 4 of types the pack has
    not, are refused.
  - **A page reads a package back too, as Node does** (the owner's, 2026-12-12, for the app's
    `h5p_edit`: only the person's browser may open their file). `saved.mjs` holds what both reads
    do with an untrusted archive: its entries, the two JSON files under the player's limit, and
    which named files are kept. Node's adds the writing. A page's `readPackage` reads the two JSON
    files and no media, so a package of any size reads at once, and `packageFiles` takes the
    named media out as `File`s when a build needs them. Of the 64 packages on the owner's
    computer, the two reads gave the same source, files and notes for 50 and the same refusal
    for 14, and the 41 media files came out byte for byte (2026-12-13).
  - **A page can leave a video or a recording at its address, for a preview** (#263). `linked`
    names the file as the source does and gives the http(s) address it is played from: the content
    takes the address, as it takes a YouTube one, with the type its name says, and none of its
    bytes are read, so nothing of the file is checked and an Interactive Video's times are held
    to no length. The result's `linked` lists the names: such a package is not one to keep, since
    the address may stop answering, and a file given under the same name goes before the address,
    which is how the package to keep is built. Only a video or a recording can be left at an
    address: a picture or another file is refused and must be given as a file. So is an address
    on YouTube, Vimeo, Panopto or Echo360, which the source names itself, where its form is
    checked. No problem or note quotes the address, and nothing logs it: it can be one that lets
    whoever has it read the file. Measured on 2026-11-23 with a 230 MB video on a chat app's file
    store: 9 min 13 s to download and build before it played, 1.4 s to play from the address,
    which has to answer a request for a part of the file (`Range`) for a video to start at once
    and be jumped in. The Chromium test plays such a package untrusted from a server of another
    origin that sends no CORS header:
    the content check leaves the address, and the player asks it for the file in parts.

  A page needs a secure context for `crypto.subtle` and `crypto.randomUUID`, and fetches media
  named by web address under CORS, which most image hosts refuse; the build says which where it
  can. `page.test.ts` holds the page's build to Node's file for file, and the Chromium test plays
  what a page built through the verifier, untrusted, with no warning.
- **The skill's type files are partly generated.** `skills/h5p-author/references/types/<Type>.md`
  holds hand-written notes, an example, and the type's fields between two markers, written by
  `schemaOf(…, { markdown: true })`: names, kinds, defaults, options, list sizes, a markup field's
  tags, the sub-content the pack has, the editor's `important` syntax, `showWhen` conditions;
  interface texts and the fields a layout sets are left out. The monthly pack refresh runs
  `sync:skill`, and `apps/skills`' test fails on a file out of date and builds and plays every
  example. 29 content types have files, and so do the parts other content holds (Text,
  AdvancedText, Image, Video); any other type's fields are one `h5p-author schema` away. Where
  npm cannot install, `SKILL.md` names the one-file tool's command, `node h5p-author.mjs schema
  <Type> --libraries parts`: given only the `npx` form, Haiku ran the tool without `--libraries`
  and failed.
- **The editor is pinned, and watched** (the owner's call, 2026-12-08; before, it was not
  watched). Nothing the editor does decides whether a package plays: the libraries and the
  platforms' validator do. The pack is refreshed here monthly, and the content check's port of the
  validator is checked against upstream weekly and ported by hand (design/security.md). A change in a library reaches the author
  with the monthly pack refresh, which runs the author's tests and `apps/skills`' against the new
  pack, so a renamed field, a new required one or a new hidden one fails there by name. So do an
  editor the pack carries newer than the one a rule or a layout follows, and a library asking for
  a newer H5P core than the runtime vendors or than `CORE_RELEASES` names a release for
  (`libraries.test.ts`). The editor itself is in no pack: `.github/workflows/editor.yml` asks
  every Monday whether its scripts moved past the commit followed, and opens an issue with the
  diff of the scripts a rule names, the other scripts that changed and upstream's commits.
  `packages/author/editors.json` is what both read: the h5p-editor-php-library commit the rules
  were read from, the scripts they name, and the version of each editor in the pack that a rule or
  a layout follows (ShowWhen, and the editors of Interactive Video, Branching Scenario, Game Map
  and Drag and Drop). A test holds it to the code: every editor and script the code names is in
  it, and no other. `generator.mjs` and `types.mjs` say where they depart from the editor, and
  each rule's script. To move to a newer editor: diff those scripts between the pinned version and
  the new one, port what changed, move its commit and version in `editors.json` together, and run
  the author's tests and `apps/skills`'. One departure (#162): a multiple of a fractional step is taken within a
  rounding error, where the editor's `%` refuses 0.3 in steps of 0.1. Two more (#242), for what
  H5P.com's own editor writes, H5P's content check keeps and the library plays: H5P.Row's column
  widths take two decimals, and a row's column may be left empty, a spacer (a layout's `decimals`
  and `optional`); the owner's package from H5P.com builds again after a read.
- **A package installs on an H5P site** (#146). H5P core's upload check wants every library a
  package carries to have its preloaded, dynamic and editor dependencies with it at the exact
  major.minor, or installed on the site; a fresh Moodle refused 28 of 32 examples without them (see
  *The pack carries what an H5P site's upload check wants* in libraries.md). The owner's call:
  always carry them (a page may write the package again without them where its person asks:
  `withoutLibraries`, *Download may leave the libraries out* in mcp.md). They install only for a user who may update libraries (`mayUpdateLibraries`,
  in Moodle a manager, in WordPress an administrator); for any other, as a teacher, the check
  reads no library folder and wants `h5p.json`'s libraries installed at their major.minor, unless
  the site has a newer version of the main library, major or minor, which excuses every missing
  one (read in H5P core's source, 2026-12-13). Tried on 2026-12-14 with every type's example, on
  Moodle 4.5.17 and WordPress 7.2 with H5P 1.17.10: on a fresh site a teacher, editor or author
  was refused 33 of 33, and WordPress's administrator accepted 33 of 33 (Moodle 4.5.15's did in
  #146); once the site had the libraries the others were accepted 33 of 33, and every one drew.
  A Moodle administrator's content bank upload installs nothing until the item is opened
  (`save_h5p` runs at the first view); "Manage H5P content types" installs at once, and so does Moodle's task "Download available H5P content
  types from h5p.org", which brings the hub's newest versions, what a package built from an
  older pack, or needing a newer core than the site's, does not get from it. A WordPress
  administrator's upload installs at once. So the hand-over (`built-here.md`) says how a
  teacher's administrator installs them. WordPress's default PHP upload limit, 2 MB, drops the
  four biggest examples with no message. `lib/install.mjs` walks from the selected parts over the pack's index at
  exact versions (`installClosure`), and `writePackage` writes them after the content and the
  media, where nothing reads them as the package plays; `h5p.json` lists what plays, as the
  platforms' exports do. A package with media then goes through the normalizer told to write that
  run last (`last`, #148), so a host without `Range` boots before it arrives. A Question Set gains
  123 kB; the containers gain most, since their editors preload every type they can hold
  (Interactive Video 2.4 to 5.1 MB, Course Presentation 1.2 to 4.8). `missingForInstall` is the
  rule as a check. In Node the pack is read from `parts/index.json`, which names the
  `installOnly` parts the `pack` export leaves out; a page gives
  `@missing-elements/h5p-libraries/install`'s, and a build from a pack without them is refused,
  naming the first library and where the full pack is.
- **A build says the H5P core a site needs** (#245). The upload check also refuses a package if
  a library in it asks for a newer `coreApi` than the site's core, and its message names that
  library. With pack 1.1.0, 50 of the 57 runnable libraries need 1.28: 31 ask for it themselves,
  and the rest carry a library that does, such as H5P.JoubelUI 1.3 or H5P.Question 1.5. As checked
  on 2026-11-19, Moodle has 1.28 from 4.5.11, 5.0.7 and 5.1.4 (2026-04-16), and the WordPress
  plugin from 1.17. `coreApiOf` takes the newest over the parts a package carries. A build from
  the command line (not `build --check`, which writes no package) and `h5p_build` print
  `coreApiLine`, which names those releases for 1.28 and only the version for any other. It
  names neither Lumi nor H5P.com. Lumi's web app, app.lumi.education, showed and edited a fresh
  package of ours (the owner, 2026-12-13). Its desktop app is not run: its source has core 1.27
  up to its 1.0.3 (`config/h5p-config.ts`, read 2026-12-13), and `checkCoreVersion` in the
  `@lumieducation/h5p-server` 9.3.3 it pins refuses a newer `coreApi`. H5P.com is not tested,
  and is no target (the owner's, 2026-12-13): the people this is for use the free services.
- **No build for older sites** (the owner's, 2026-12-13). A site on a core before 1.28 is told
  what a package needs, and no package is built at older library versions for it. Of the 140,416
  registered sites on a Moodle with H5P built in (stats.moodle.org, read 2026-12-13), 33% are
  surely on 1.28 (5.2, 5.3, and 4.5, 5.0 and 5.1 from the releases above) and 31% surely older,
  nearly all on 4.4 or before, which never get it. The other 36% are recorded as 4.5.0, 5.0.0 or
  5.1.0, which reads as a point release not recorded. A source for such a build exists: those
  sites ask `api.h5p.org`, which still serves a bundle for 53 of 55 content types asked for, none
  needing more than 1.27 (downloaded 2026-12-13). Nothing was built from them or uploaded.
- **Where `npx` cannot install, a page builds.** ChatGPT's sandbox reaches npm only through
  OpenAI's mirror, which refuses or hangs, and nothing in the skill can fix that. So the skill
  hands over the source for the build page, `https://missing-elements.github.io/h5p/build/`,
  where the user's browser builds the package (*A page builds too*), plays it and downloads it.
  The page lives on the organisation's own site, not in this repository's demo: a domain that
  names its owner, with "H5P" only in the path, as the trademark policy allows. It builds from
  `@missing-elements/h5p-libraries/install` at the version the author package pins. It still reads a `#source=` link, which installed copies of
  the skill up to 0.10.2 print. An install that hangs counts as one that fails. Neither an
  uploaded plugin nor ChatGPT's download tool is a way round the registry: a plugin's files never
  reach its code, and the tool refused the build tool and the bundles by content type.
- **A bundle per content type, where the pack cannot be installed** (#166). The skill chooses
  the content type first, so the unit is the type. `bundleLibraries` is the build's own rules over
  the most a source of the type can name: the type and every library its library fields offer or
  default to, theirs in turn; `planPack` over all of them; `installClosure` over that. Both only
  add for more roots, so one source's libraries are within its type's bundle. `writeBundle` zips
  them as `parts/` with `libraries.txt`. A bundle carries the pack's whole index, so a build from
  it plans as from the pack and writes the same package, or names the part it lacks. No addon is
  in a bundle: H5P.MathDisplay, 2.8 MB, is fetched where text holds math. With pack 1.1.0 a
  question type's bundle is 0.6 to 1.5 MB, a Question Set's 2.6, a container's 4.3 to 8.4, and
  the 55 types' 99 MB in all, more than jsDelivr's 50 MB cap, so the organisation's site serves
  them at `/h5p/bundles/`. Where `--libraries` names a folder that holds no pack, the build looks
  where a run put it (#285): one folder down, since a bundle unzipped into a folder named `parts`
  holds `parts/parts/index.json`; then, on the command line, the `parts/` beside the tool, since
  the archive holds the two side by side, and in lab runs it was unpacked into a folder of its own,
  `tool/` or `build/`, and the build run from the folder above. Either way the build's line names the folder it read. In 6 of 31 lab
  runs on routes 1 and 3 the first build stopped at a parts folder, one nested and five beside
  the tool. The build tool beside them is the command line as one file, 756 kB,
  which builds from an unzipped bundle with nothing installed. Its version is an import the
  bundler writes into the file; where the packages are installed their `package.json` files are
  read first, since Node before 22.12 warns on a JSON import, and a `package.json` above the one
  file that is not this package's is passed over.
- **This package builds the one-file tool, and the site serves it as shipped** (#247). `prepack`
  runs `scripts/build-tool.mjs`. It bundles the command line and everything it imports with Vite
  into `dist/h5p-author.mjs`, writes `dist/h5p-author-LICENSES.txt` beside it, and checks that its
  `--version` names this package's and its pack's. Both are exported by those paths. The site's
  own Vite has built the file so far, so the site's build tools and their updates are in the path
  of every byte route 3 runs, and nothing published covers them. From the first release that ships
  the two files, the site's pin copies them instead, and the npm package covers them, with its
  provenance once publishing moves to CI (#246). Packing runs Vite 8 and needs the workspace's
  Node, 22.12 or later, and says so on an older one; the package's `engines` stays `>=22`, since
  installing it runs none of this. The skill names no hash of the file: checking one would add a command to
  every run of route 3, and copies of the skill installed earlier would stop at each release.
- **A preview inside Claude is the desktop app's browser panel, not a card.** A connector's card
  in Claude is an iframe under Claude's policy: it can register no worker, and for a server on
  the person's computer, as `h5p-mcp` is, Claude blocks every site the card would frame, so
  neither the player's page nor a YouTube frame opens in it. (A remote connector's card may frame
  its site where Claude allows it: [mcp.md](mcp.md).) The desktop app's browser panel is a real
  browser, where the verifier's preview runs as it is. The owner chose the panel, and the card
  was not built.
- **A problem says what to write, and what is in the wrong place is checked all the same** (#172).
  A chat with the skill's text alone learns a type's shape from the build's problems, and what
  costs it rounds is a type's levels: sub-content in the place of the group that holds it, a field
  a level above its group, a book's chapter with no H5P.Column around it. So the generator says
  each such thing once, by its path and with what to write there, shown whole (`write
  params.content[0] as { "content": … }`); then puts what was written where it belongs and checks
  it, naming what is wrong inside by where the source has it (`moved`). The one library a field
  takes is loaded whether or not a source names it. What the last check says of a list with a
  refused item is left out (`shortened`). A field that takes several libraries names them all, a
  scenario question with no alternatives is reported as that and not as a loop too, and a list of
  fields names those an author writes, the interface texts as one. Only an object or a list, a
  text, a number or a flag whose name one group below has, in a field an author writes that takes
  such a value, is taken to belong there; an interface text never is, and an object goes to a
  group only where it writes one of the group's fields (a Game Map's `map` is not `behaviour.map`).
- **The package carries the skill's type files** (#172, #178). With its type file handed back
  beside the first problems, a weak model writes any type right by the second round, and the
  build page, which has the package and no skill, can hand it back. So `prepack` copies all of the
  skill's `references/` (`types/`, `build/`, `authoring.md`, `change.md`) and `SKILL.md` into the
  package, each an export. They stay the skill's at the repository's root, where `npx skills add`
  looks; the copy is not in git, and `build.test.ts` holds it to the skill file for file.
- **The skill says where a container holds its sub-content.** The one thing in `SKILL.md` that
  repeats a type file, for a chat that cannot read one: an item of H5P.Column's `content` is
  `{ "content": <sub-content> }`, a slide's element is `{ "action": <sub-content> }` in
  `presentation.slides[].elements`, and a book's chapter is an H5P.Column. Without it no first
  reply for a book, a page or slides built (0 of 9); with it all 9 did.
- **A source's own fields do not hide its content, and its outer shape is taken as it is meant**
  (#174). A build reads a source with the pack's names (`sourceOf`) and takes what can only be
  meant: the content type under `contentType` or `library`, or named loosely as `type`, the same
  letters and digits in any case with or without `H5P.` (`names.mjs`); the source's own fields in
  `metadata`, and in no other object, since Question Set's `introPage` has a title too; the
  content's fields beside `type`. Each is a problem said once with what to write, and the content
  is still generated and checked in the same build, with a stand-in for what is missing. A name
  that is no type has the nearest offered: those its letters are part of, and those they end
  with, not those they begin with. A title ("Multiple Choice") is not tried, since the pack's
  index has none and reading them means fetching every part; `h5p_types`, whose list has read
  them, takes one ([mcp.md](mcp.md)). Sub-content that names its library
  under `type` or `contentType` is taken the same way, and the loader loads that library, so what
  is written for it is checked against its fields. A title beside the parameters that is no field
  of the library is the sub-content's `metadata.title`. `readSource` keeps its contract.
  `sourceType(source, names)` is exported (#176) so the build page hands back the type the build
  took and keeps no copy of the rule.
- **A source's own fields are declared once, as `sourceSchema`** (#230). `sourceOf` takes the list
  of fields from it, holds each field to it and says its message where the field was written; it is
  the `Source` type, it takes no other field, as a build does not, and it is exported so that a
  model can be shown the shape before writing a source, as the MCP server shows it for
  `h5p_build`'s source. What one field cannot say alone stays in `sourceOf`: the content type
  named loosely, a licence written with its version, a version for a licence that takes none, and
  fields in the wrong place. Every problem of an author is said at once, and an author written as
  a name alone is said with the object to write. It is zod/mini, 23 kB minified, since a build
  runs in a page too, where zod's chained API takes 93 kB; JSON Schema is made where it is shown.
- **The skill is installed, and its page lists what step 3 fetches.** A chat with a place for
  skills or plugins installs the skill from a zip, and one with neither reads the zip attached to a
  message; reading it by its link was dropped (missing-elements.github.io#42). Since the 0.10.0 pin the organisation's site serves the
  skill only as zips (missing-elements.github.io#52). Its page at `/h5p/skill/` lists the build
  tool and every bundle at full address, by the author package's `contentTypes`, because route 3
  (`references/build/two-files.md`) fetches "at the addresses
  `https://missing-elements.github.io/h5p/skill/` lists": a fetch tool that opens only addresses it
  has seen whole refuses one put together from a pattern. So the page must keep the bundles.
  Copies at 0.9.7 or older, which read the skill's text from that page, find no file there now.
- **The organisation's guide goes by what a chat has, not by its name**
  (missing-elements.github.io#80): a place for skills, plugins, projects, code that runs. What one
  chat does changes within weeks, as Grok's place for skills did in two days, so no page says what
  a product does or lacks, and each step says what to do with a thing and without it. The skill's
  routes already go by what its sandbox can do.
- **A text's own marks are said where a chat reads, and what a library cannot take apart is a
  problem** (#187). In Fill in the Blanks a gap's first colon starts its tip and what is before it
  is split at every slash (`parseSolution`, H5P.Blanks 1.14), so `*10:30*` is the answer 10 with
  the tip 30 and `*km/h*` takes km or h. In Drag the Words `lex` (H5P.DragText 1.10) takes a gap's
  tips out with one `replace` of them all, which with two takes out none. Both libraries decode an
  answer's entities, so `*10&#58;30*` and `*km&#47;h*` play as written. So:
  - `SKILL.md` says what a gap's `/` and `:` are and how an answer holds one, and that a CC BY
    licence's version is a field of its own (`CC0 1.0` is one code); the two type files say it with
    their own examples.
  - A CC BY licence written with its version is a problem that names where the version goes.
  - A backslash before a slash or a colon in a gap's answers is a problem, the gap written out as
    the library takes it (`LAYOUTS['H5P.Blanks']`); an answer that is a backslash alone is left.
  - A gap of Drag the Words whose tip or feedback pattern matches twice is a problem, with the
    word as the library would leave it (`LAYOUTS['H5P.DragText']`). A colon in the tip is none, and
    nor is one after `\+` or `\-` with no tip before it, which a build cannot tell from a colon
    meant for the feedback; the type file says feedback holds no colon.

  `*10:30*` as written is not refused: it is a tip to the library and may be one to its author.
  Over the 94 real packages of the owner's corpus and the demo, the two checks report nothing.
- **A line break a chat escaped twice is a problem, and one a change writes so is mended.** A
  chat that writes `\\n` in its JSON gives a text that holds a backslash and an n, which H5P shows
  as written: ".\nThe plates move…" (Drag the Words in ChatGPT, h5p-mcp-app 0.8.0, 2026-12-16).
  Drag the Words invites it: its feedback marks' backslash is doubled in JSON (`\\+`), `\n`'s is
  not. `escapedBreaks` (`text.mjs`) takes a text as one where it has two or more such `\n` and no
  line break of its own. Each `\n` stands at a sentence's end in any script (`\p{STerm}`, `…`, with
  up to three closing marks and a space), after a tag, or after another, and before no small letter
  (LaTeX's `\neq`, a path's `.\new`); more backslashes, an over-fix, count too. So:
  - A build refuses a written text so. The problem says how a line break is written, and how a
    text shows `\n` itself (`&#92;`), the one way for `printf("Hi.\n"); printf("Bye.\n");` on a
    line. The check of a file as saved leaves it (`checkContent`).
  - `applyChanges` makes line breaks of those a change wrote, in a text the file held no such
    breaks in there, and says each in `did`.
  - The Drag the Words notes say why `\n` takes one backslash and `\+` two.

  A source that built before is refused, so it comes in a minor (`docs/compatibility.md`): it does
  not play as written. Code that prints `\n` once or beside a real line break, a list with no
  sentence ends and lines that start with a small letter are taken, as the check cannot tell them
  from code. The demo's six packages hold none.
- **What builds and is almost surely a mistake is a note** (#241, item 4 of #219). H5P allows
  each, so none is a problem, and nothing is judged: no answer marked correct (Multiple Choice's
  answers, Multimedia Choice's options; Find the Hotspot's areas are refused already), two
  answers or statements alike as a learner reads them, without tags or entities and in any case
  (Multiple Choice, a Single Choice Set question, a Summary set), a text with no gap (Fill in the
  Blanks, Drag the Words, Mark the Words), a picture with no alt text where its field is
  optional (`ALT_TEXTS`, held to the pack's fields by `build.test.ts`; H5P.Image's is required),
  and what goes stale when a content is changed and a setting kept (#268): a number of items
  drawn at random (Question Set's `poolSize`, Memory Game's `numCardsToUse`, Crossword's
  `poolSize`) or to find (Find Multiple Hotspots' `numberHotspots`), said with both numbers below
  the list's length, since it may be meant, and at or above it as drawing nothing now; and a part
  named by what is not there: a Course Presentation button's slide, a Drag and Drop zone's right
  element or an element's zone, and an element no zone it can reach takes as right, Agamotto's
  start image, a Virtual Tour's scene id, a Personality Quiz answer's personality. Each note says
  what its library does, read in the library's script, not its field's label: Find Multiple
  Hotspots does not use a number above its hotspots, Agamotto holds a start image to those there
  are, and Personality Quiz takes a name only as its personality has it, parted at ", ". In
  ChatGPT a quiz of six questions came with `poolSize` 3 after the chat was asked to add
  questions, and showed three (2026-11-23); whether its first source had it is not known. The
  outline's first line says a draw's how many of how many. One function, `drawOf`, works
  out what each draw shows, for the notes and the outline: Question Set shuffles whenever
  `poolSize` is set, Memory Game draws pairs, at least 2, and Crossword keeps the words fixed on
  the grid and draws only among the rest. Not looked for: a select tied to the
  content, as Multiple Choice's single or multiple answers; Advanced Blanks' gaps against its
  list and its snippets by name; a Game Map restriction's stage id.
  Each says what to write. `lib/mistakes.mjs` runs in `checkContent`, so a build says them and so
  does a check of saved content, and every type file's example says none. Of the owner's 88 real
  packages, the 79 checked against their own libraries give 36 notes of a picture with no alt
  text in 8 packages, and 4 of answers alike in one, a test whose answers all read "Test"; no
  question with no answer marked correct, and no text with no gap. The notes of #268 fire in none
  of the 88, of which 18 hold a Course Presentation, 15 a Drag and Drop, 12 a Question Set, 2 a
  Virtual Tour and 1 a Crossword; none holds a Memory Game, a Personality Quiz, an Agamotto or a
  Find Multiple Hotspots, so for those four it says nothing. One Drag and Drop there names two
  elements right in a zone they cannot be dropped in, beside the one they can: left unsaid.
- **A source names the libraries it was built with, and the build writes that** (#219, #392, the
  owner's calls). A source handed over beside a package is built again later, on the build
  page or by a newer release, with a newer pack. So a build hands back the source with
  `builtWith`, every library the package plays with at its major.minor, the type first, then the
  rest as `h5p.json` lists them (`["H5P.Blanks 1.14", "H5P.Question 1.5", …]`), beside its `type`
  (`result.source`; `result.builtWith` is the type's alone, `H5P.Blanks 1.14`). A build of a source
  that names another minor of any of them says so, each that moved: a note where it builds, and one
  more line with the problems where it does not, since a field that changed since may have made
  them. Alone it is never a problem, and a list whose first is another type is the type changed
  by hand, named anew with nothing said. A player that holds the minors named plays them (*A card
  plays with the libraries it was made with* in mcp.md).
  - **Every library, not the type alone** (the owner's call, 2026-12-12). A part's type moves as
    the type does: Image Hotspots names H5P.Text, Course Presentation a dozen. So a sub-content's
    move is said, and a player can pin the whole set as `h5p.json`'s `preloadedDependencies` does.
  - **The libraries' versions, not the pack's.** Every route knows them, a build from a `parts/`
    folder too, whose index names no pack; and they say what moved, where two pack versions say
    only that something did.
  - **One name, the type, as 1.4.3 and earlier wrote it, is still taken**, as a list of one.
  - **The build writes it, since a model writes the source before there is a build.** The
    command line writes `<package>.source.json` beside the package, as the MCP server does, both
    from `result.source`; `buildPackage` itself writes the package alone. The skill's hand-over
    gives that file, not the one the chat wrote. It is never written over: a name that is taken
    stops the build before a package is made. The one exception is the file being built, the
    usual name of a source that was handed over, which is rewritten by a rename, and only where
    what it names has changed. A quiz in the quiz format has no field for it: what is kept
    beside its package, by the command line and the MCP server alike, is the source it was
    built as (`quizSource`), which builds the same package and takes the field; a quiz that is
    itself the file being built stays as written.
  - `builtWith` is a field of `sourceSchema`, described as a build's to write, and left out of
    the fields a problem lists as a source's; one that is not a list of names and versions is a
    problem saying to leave it out. A read leaves it out: the next build writes it.
  - The build page shows it once the organisation's site pins a release with it (not done yet).
- **The hand-over carries the source and one web address, the build page's plain one** (#190,
  #215, the owner's calls). Beside the package, the hand-over gives the source as a file named
  after the package with `.source.json`, and one fixed line saying to open that file on the build
  page under "Or open a file" and press Build: there the user plays the package in any browser,
  changes the source, builds it again, and says how it went at the foot of the page. The page's
  plain address in that line is the reply's one web address. No link carries the source: a model
  that copies one into its reply loses characters (Grok, ChatGPT and Haiku all did), and one wrong
  character leaves the page nothing to build. A weak model drops what it is asked to write itself,
  so the line is fixed text to copy, not an item in a list. A source that names files is asked for
  them on the page.
- **Only the build tool writes the `.h5p`.** The skill's opening says so: a chat that could not
  install the tool zipped an `h5p.json` and a `content.json` it had written, with no library in it.
- **Where nothing downloads, the person attaches the build archive** (#200). ChatGPT's sandbox
  runs Node, but nothing reaches it from outside except a file the person attaches. So the
  organisation's site writes one archive for every type, `/h5p/bundles/h5p-author-build.tar.gz`
  (missing-elements.github.io#47): the tool, every part of the pack with its index, and
  `libraries.txt`, laid out as a build from a bundle reads them, 14.9 MB with pack 1.1.0 and the
  same bytes on every rebuild. One file for every type, because the person downloads it before a
  type is chosen; a `.tar.gz`, because ChatGPT reads an attached `.zip` as a plugin. Nothing passes
  through a server of the organisation's this way, which is what the guide leads with: privacy
  first. Step 3 builds from an attached archive first. The offer of the archive
  is one fixed line in the route, but a weak model drops some of what it is asked to write, so the
  organisation's guide, not the skill, tells people whose chat hands over the source to attach it,
  or to keep it in a project where the chat has projects (missing-elements.github.io#49, #80).
  There a `path` names a file in the sandbox, since a web address cannot be downloaded.
  - **The archive kept in a chat's project builds too**, without an upload per message: seen in a
    ChatGPT Project, and in no other chat's yet.
  - **The verifier is asked for, not waited for** (#202). Step 4 asks npm for the verifier's
    version first (`npm view … --fetch-timeout=10000 --fetch-retries=0 &&`) and runs it only
    where npm answers: against a registry that never answers, it gives up after 10.5 seconds.
- **Each build route is a file of its own, every fact is written once, and one question at most
  is asked** (#204, the owner's calls). `SKILL.md` is the flow:
  - The content type, the one question the user is asked. The author and the licence are not
    asked: what the user gave stays, a name not given is the one the model knows them by or
    "Unknown", a licence not given is `U`, and the reply says which. That rule and the licence
    codes are written once, in `SOURCE_FIELDS`, under every content type's fields, since every
    chat reads its type's file before it writes a source. Only the six CC BY codes take a
    version, and a licence no code stands for, such as MIT, is `U`. A type file's example is
    `type` and `params` alone, since a name in an example is copied as the author.
  - The source, written by the brief, which keeps what the model chooses and says it chose (the
    material, who it is for, the size, the language) and asks nothing.
  - Step 3 finds one answer once, used by the route and the verifier: whether npm reaches its
    registry. With no code tool it does not; otherwise `npm view … --fetch-timeout=10000
    --fetch-retries=0` answers, run beside the first file reads. Then the first route that holds:
    the build archive attached (route 1, `references/build/archive.md`), npm (route 2, `npm.md`),
    Node (route 3, `two-files.md`), anything else (route 4, `browser.md`). Routes 1 to 3 hand over
    by `built-here.md`: the build's problems, the verifier where npm answered, and the hand-over.
  - Route 0 (`references/build/tools.md`, #280) comes before that check: where the chat has the
    tool `h5p_build` or `h5p_play`, they build, and their answer is the hand-over, with no command,
    no npm check and no step 4. Both MCP servers serve the skill, and an agent that has the skill
    installed by the skills CLI may have a server connected too, so a chat can hold the skill and
    the tools; without the tools, the skill goes on to step 3's routes. Given both, Haiku in
    Claude Code, asked for a True/False question, used the tools without opening the skill in 8
    of 8 runs, on
    the skill before route 0 and with it. Told to use the skill, the skill before route 0 ran
    `npx` and left the tools unused in 3 of 3 runs ($0.007 each); with route 0 it built with the
    tools in 9 of 9 ($0.004). Two of the first five also ran the npm check first, since the skill
    said to run it early; after "unless route 0's tools build", none of the next four did.
  - A package the user has is changed by `references/change.md` (#242), in place of steps 1 and 2,
    asking nothing: read by the tool of the first route that holds (route 3 fetches the bundle of
    the type the package's `h5p.json` names; route 4 cannot read one), the source changed as asked,
    built by the same route from the read folder, and handed over as any build. The description
    names it in its first sentence. Given a quiz.h5p and the build archive and asked for two
    harder questions, Haiku in Claude Code opened the skill in 1 of 3 runs with "or change an
    .h5p" at the description's end, and in the other 2 edited `content.json` and zipped it by
    hand; with it in the first sentence, and "never edit or zip one by hand", in 3 of 3, each
    reading, changing and building with the tool, at about $0.014 a run.

  A chat reads `SKILL.md` and its route's file, where every chat read all four routes, 18.9 KB,
  before.
- **Route 4 hands over the source as a `json` block or a file, with the build page's plain
  address** (#206, #208, the owner's calls). The reply holds the whole source once, in one `json`
  code block, which a chat's copy button copies exactly, and the line that says to paste it on the
  build page in place of the sample and press *Build*, the page asking for any files the source
  names. Where a code tool runs, it also gives the source as a `.source.json` file and the line
  offering the build archive; outside a chat the file stands in for the block. No link carries the
  source. A page the chat wrote to make the link worked but showed the person a block of HTML to
  preview; a link the model wrote as readable JSON broke in ChatGPT, whose model wrote spaces raw
  and whose renderer drops the `<…>` form that allows them. The build page still reads
  `#source={…}`, leniently, for links already written.
- **A code tool that says it has no internet still tries the two files** (#211). Nothing decides
  "no internet" but having no code tool: npm is checked wherever one runs, and route 3 holds
  wherever Node runs, whatever the tools say or npm answered. Grok's code tool, documented as
  having no external network, fetched the build tool and built. A sandbox that reaches nothing
  loses the ten-second check and one failed fetch before route 4. The skill's check takes an
  answer from npm's cache, and route 2 then builds from that cache. To measure a route, the lab
  cuts npm for real: a run root with a `package.json`, an `.npmrc` naming a dead or hanging
  registry, and a cache of its own; without them npm answers from this computer's cache or reaches
  the real registry.
- **The skill names no product** (the owner's call). Its routes say what each needs: a shell that
  reaches the npm registry, Node and a download where npm cannot install, or nothing that runs or
  fetches. What a product's name carried is kept as what an agent can observe: the registry's
  errors, a sandbox that downloads only what a browsing tool has opened, a code tool that can be
  unavailable for hours.

Not built: changing a package in place, which a tool beside it does with `checkContent` as its
check (a package is changed by reading it into a source and building that); reading content made
for a later minor of a library than the pack's, which a pack with it would read; layout for Crossword; and any
judgement of whether content is right beyond those notes, which stays the person's, in the
verifier's preview.
