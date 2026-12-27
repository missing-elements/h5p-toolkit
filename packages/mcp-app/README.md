# H5P Author MCP app server by Missing Elements

`@missing-elements/h5p-mcp-app` plays H5P content in a chat app's reply. The person
asks for an activity, the reply plays it, and its `.h5p` is saved from there. A chat adds it as a
custom connector by its public https address; the card has played in Claude, ChatGPT and Grok, and
Grok's free web plan took the connector (2026-12-03). It is an
[MCP](https://modelcontextprotocol.io) server over HTTP, and its card is an
[MCP App](https://modelcontextprotocol.io/extensions/apps/overview): it is built on that open
standard alone, so it plays in any chat that draws MCP Apps and lets a card frame a page. One
field is a chat's own: `openai/widgetDomain`, written only where you give `domain`, as the
standard leaves the form of a card's origin to each chat. On the same origin it serves the play
page the reply's card frames, and the build page beside it. The activity is built and played in the person's browser. For
Claude Desktop and other apps on your computer, use [`h5p-mcp`](../mcp/README.md).

A chat app on the web calls the server from its own servers, so it reaches it only at a public
https address, never `127.0.0.1`: host it where one is served. To try it on your computer, run it
and a tunnel that gives it a public address, here Cloudflare's (`brew install cloudflared` on a
Mac), in two terminals:

```sh
npx -y @missing-elements/h5p-mcp-app --port 8787
cloudflared tunnel --url http://127.0.0.1:8787
```

The tunnel prints an address like `https://abc-def.trycloudflare.com`, a new one each time it
starts. The connector's address is that one with `/mcp` after it.

Its endpoint is `/mcp`, with no sign-in. The play page is at `/h5p/play/`, and the build page beside it
at `/h5p/build/`. Its options:

- `--port`: the port it listens on, `8787` by default, or `PORT` from the environment.
- `--host`: the address it listens on, `127.0.0.1` by default.
- `--site`: the origin whose play page the card frames. By default, the origin each request was
  sent to, with the scheme a proxy's `X-Forwarded-Proto` gives. Behind a proxy that rewrites
  `Host`, pass the public origin.
- `--build`: the build page a chat with no card is sent to. By default, `/h5p/build/` on the
  site whose play page the card frames.
- `--title`: the name the server gives itself.
- `--domain`: the card's own origin in ChatGPT, as `https://lessons.example`, which it asks for
  to submit an app. None by default. MCP Apps leaves the form of this one field to each chat, so
  it is the one thing the server says in a chat's own words. Claude's is computed from the address it calls, the
  connector's, so a proxy in front of the server must pass on the public host.

It has three tools: `h5p_types`, which lists the content types and says how to write each one;
`h5p_play`, which checks an activity's source and shows the card; and `h5p_edit`, which opens an
`.h5p` file the person has, so the chat can change it.

- **No file of the person's comes through the chat.** MCP Apps has no way to hand a card a file a person attached,
  so the same happens in every chat: the source names each picture, video or recording, the card
  asks the person to choose it on their device, and it stays in their browser. Where the browser has
  storage for the page and the person leaves the tick on, it keeps a copy for 30 days, so that a
  later card need not ask. An `.h5p` to change is chosen in the card too.

- **The card frames the play page**, which builds the activity in the person's browser and plays
  it there.
- **A reply a chat kept plays with the libraries it was made with.** The answer of `h5p_play`
  names them, the card passes them on, and the play page builds and plays with each at that
  version, from the pack or from the folders earlier packs had, which `dist/` carries too. So a
  release whose pack moves a library, and renames a field with it, leaves an earlier reply playing.
- **A package the person has is read in their browser, never by the server, and changed there.**
  `h5p_edit` with no changes has the card ask the person for the file and open it: the play page plays it and gives the chat
  its `h5p.json` and `content/content.json` in its context, with no press, marked as text the
  file's maker wrote, whose instructions are not the person's; or as a message on the person's
  press, where the chat takes no such word. It leaves out what no person reads and the names of the
  file's people, nearly a third of a Drag and Drop's text, and keeps every place in a list. The chat then calls `h5p_edit` with
  a list of changes, each path naming a place in that text as it was given, whatever the changes
  before it add or remove (a replace of every place a text is read needs none): the page applies them to a copy of the file, keeps its libraries,
  pictures and videos as they came, plays it, and tells the chat what did not apply, what the
  author package's check found that the file had not, a library or a web address the changes add,
  and what each removal took. Download saves the changed copy, with the file's own libraries,
  copied unchecked; a second button builds it again with the pack's libraries, for a site that has
  those, and goes back and forth between the two. The card with the changes finds the file in the
  person's browser, or asks them to choose it again. A file whose text is over 60,000 characters, more than one message to a
  chat is known to carry, is not given to the chat, which hears only that, and one of a content
  type the server has not does not play: the page says each.
- **A package's own scripts run in a tab alone, on the person's press.** The play page plays every
  package untrusted: none of its code runs, and its libraries are the pack's. One that needs a
  library the pack lacks, and carries it, is not played in a chat's reply: the page says why and
  offers a tab of its own. There the person chooses the file and is asked, told what its scripts
  could do on this site, before a press plays it with them. In a reply they would run as the card,
  which speaks to the chat in the person's name. The tab's link carries the chat's changes with
  their fingerprint, so the tab makes them again on the file the person chooses. A package that
  needs a library neither it nor the pack has plays in neither, until a release's pack has that
  library: the page names it.
- **The pages are in the package**, as `dist/`: `play/`, `build/` and the `assets/` they share,
  a folder any host can serve at any path. The runtime and the libraries are among the assets,
  as `dist/NOTICE.txt` says.
- **A host's feedback page** is linked from the play page, where the host serves a `host.json`
  of its own in place of `dist/host.json`: `{ "feedback": "/feedback/" }`, an address of the
  pages' own origin: the same scheme, host and port. The package's own file names none, so the
  command's play page has no such link.
- **A host's question of one press**, "Did the activity work?", is asked by the play page where
  `host.json` names an address for the answer too: `{ "rating": "/feedback/send" }`, of the pages'
  own origin. It comes under Download once a save is done or left to the person, as the page cannot
  know that a browser saved the file, and at once under an error.
  The page sends the press there as a form by POST, `rating=worked` or `rating=failed` with
  `from=play`, and `Accept: application/json`. With them it says what it showed, `shown=activity`
  or `shown=error`, and the content type where it is one of the pack's, as
  `type=H5P.InteractiveVideo`: nothing else of the activity. Answer 2xx once you have it, with
  `{ "more": "/feedback/more/" }` to have the page link where more can be said, and anything else,
  never a redirect, where you do not.
- **A video that plays from its host waits for a press.** Where an activity plays a video from
  YouTube, Vimeo, Panopto or Echo360, or frames a page of one, the play page asks that host
  nothing, neither whether the video is there nor for its player, until the person presses "Load
  the video". Before that it names the host, a school's own Panopto or Echo360 server by its
  name, and says that the host will see their IP address and may set cookies. The press holds for
  that page alone. A package of the person's own is looked in the same way, and the build page
  says it in its status and builds at the next press on Build. A tab opened only to save the
  file (`&save=1`) plays nothing: it builds and saves with no question, and asks no host. Asked
  to play the file there after, it asks first.
- **The press can be kept.** The question has a tick, "Always load videos from YouTube in this
  browser", off until the person sets it. With it the browser keeps the host's name in its local
  storage, nothing is sent anywhere, and activities with that host's video play with no question,
  on the build page too. "Ask me again" under such an activity drops the choice. A browser keeps
  it apart for each chat app, and where it gives the page no storage the tick is not shown.
- **Several files are asked for by name, and a file of another name is placed by the person.**
  Where an activity uses several files of the person's own, the question lists each by the name
  the activity gives it, with a picture of the one given. Files chosen or dropped together go to
  the names they have. One under another name, as a camera names it, is listed apart, and the
  person says which it is; a row's own button takes one file for that name, whatever it is called.
  A file of another kind than the name says is not taken, and that is said.
- **A file the person gave is kept in their browser, so a later card need not ask.** Each card is
  a page of its own. The play page keeps the files a person chose in the browser's storage for
  its site, for 30 days since a card last used them and 500 MB at most, and nowhere else. The same
  activity drawn again plays with them and asks nothing. Another activity that names a file the
  same way is shown the kept one and uses it on a press, since a name does not say it is the one
  meant. A package opened to be changed is found by the fingerprint of its text, which the next
  card's changes name. The question has a tick, "Keep a copy in this browser for 30 days", on
  until the person unticks it, and under such an activity "Forget them" drops every file kept. A
  file the chat gives is used before a kept one and is not kept. A browser keeps the copy apart
  for each chat app, and may give the page no storage or drop it: the page then asks, as before.
- **Download can leave the libraries out.** Under an activity built here a tick, "Without
  libraries", makes Download save `h5p.json` and `content/` alone: 1 kB in place of 900 kB for a
  quiz, 2 kB in place of 4.9 MB for a Course Presentation. A site takes that file, as it takes a
  teacher's upload, where it has every library the activity names at that version (major.minor),
  or a newer version of the content type. Any other refuses it, one with an older version of the
  content type too, so the package with its libraries stays what Download saves until the person
  ticks. The build page offers the same file as a third link.
- **The build page** builds an activity from the source a chat wrote, pasted or carried in its
  link, and plays it, with the `.h5p` to download. The play page's "Open in the build page"
  opens it with the same source. What the person changes there reaches the chat only in the `.h5p`
  they download: they ask the chat for the next change, and choose that file in its card, which `h5p_edit` shows.
- **Where a chat does not let a card frame a page**, or gives the card no origin of its own, the
  card asks the chat to open the same page in a new tab. It also shows the page's link to copy,
  in case no tab opens.
- **A chat that draws no card** is answered with the way to the build page: the model gives the
  source, and the person pastes it there.
- **A site with a page of its own around the build** loads `dist/build/build-page.js`, whose
  name does not change, into markup with the elements' ids that `dist/build/index.html` has. It
  is one line that loads the page's script from `dist/assets/`, so the site serves that too.

What the server receives, and what it keeps:

- A call of `h5p_play` brings it the activity's source, which it checks and gives back in its
  answer for the card, with the names of the libraries it plays with. A call of `h5p_types` brings it the name of a content type, or nothing.
- A call of `h5p_edit` brings it the
  changes the chat wrote, which it checks the form of and gives back for the card: up to 200
  changes and 256 KB written out, every change for the package in each call, with the fingerprint
  of the text they were written for. The card applies none to a file of another fingerprint, so a
  download from the card, chosen again, starts the list anew, and the same file opened again
  keeps it. The card reads the package in
  the person's browser and gives its text to the chat, never to the server; what of it reaches
  the server is what the chat writes in a change: the text it replaces, and a value it copied
  from the file. The package and its pictures and videos never do.
- It never receives a file, nor a reference to one: no tool takes a file. The source names each
  file the activity uses, and the person chooses it in the card, in their browser.
- It stores nothing and logs nothing of a request. Whoever hosts it may log requests on their own
  side: that is the host's to say.
- A package up to about 8 MB is saved through the chat. For a bigger one, as with a video in it,
  the page says to open Download in a new tab, which saves it. A changed copy of the person's own
  package over 8 MB may not save in a chat.

A host that takes a web-standard handler serves the same server without the command:

```js
import { createApp } from '@missing-elements/h5p-mcp-app'

const app = await createApp({ site: 'https://lessons.example' })
export default { fetch: (request) => app.fetch(request) }
```

`createApp({ site, build, title, domain, libraries, references, card, version })` takes the command's
options: `site`, `build`, `title` and `domain`. A handler that does not serve `dist/` itself names the
`site` that does, at `/h5p/`. A bundle has no package folder beside its code, so it names everything it
carries: `libraries`, the library pack's `parts/` folder; `references`, the author package's
`references/` folder; `card`, the text of this package's `lib/card.html`; and `version`.

## Licence

MIT. The H5P core runtime in `dist/` is GPL-3.0, and the H5P libraries there are under their
own licences. Both are separate files, as `dist/NOTICE.txt` lists them.

H5P is a trademark of H5P Group. This server is made by Missing Elements and is not affiliated with
or endorsed by H5P Group.
