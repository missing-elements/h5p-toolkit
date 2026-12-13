# H5P Toolkit

Play, build, check and package H5P content right in your browser, no H5P server needed.

[H5P](https://h5p.org) is an open-source framework for interactive learning content (quizzes, interactive videos,
presentations), shipped as `.h5p` files. Playing one usually takes Moodle, WordPress or Drupal with
the H5P plugin, an h5p.com account, or Lumi on a desktop. This toolkit does those jobs with static
files on your own site, command-line tools on your computer, skills for your AI agent or MCP for your AI chat.

![A course presentation playing in the h5p-player element: a question answered, then words dragged into a sentence, from one .h5p file on a static host](docs/media/player.webp)

<!-- Each card is a table floated left: in a row on a wide screen, stacked on a phone. The 1 px
     image between two is the gap, as GitHub pads an image floated left 20 px on its right. -->

<table align="left">
  <tr>
    <td valign="top">
      <a href="https://h5p-offline-player.vercel.app/">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset="docs/media/card-demo-dark.png">
          <img alt="A question answered in a package played from its URL" src="docs/media/card-demo-light.png" width="230">
        </picture>
      </a>
      <h3>Live player demo</h3>
      <p>Paste a link to a .h5p, or<br>pick one from your disk, and<br>it plays on the page.</p>
      <p><a href="https://h5p-offline-player.vercel.app/"><b>Open the demo →</b></a></p>
      <p></p>
    </td>
  </tr>
</table>

<img align="left" width="1" height="1" alt="" src="docs/media/gap.png">

<table align="left">
  <tr>
    <td valign="top">
      <a href="https://missing-elements.github.io/h5p/build/">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset="docs/media/card-ai-dark.png">
          <img alt="A chat's reply playing an activity, with a button that saves it as a .h5p" src="docs/media/card-ai-light.png" width="230">
        </picture>
      </a>
      <h3>Build with AI</h3>
      <p>Describe a lesson to a chat,<br>and get an activity to play<br>and save as a .h5p.</p>
      <p><a href="https://missing-elements.github.io/h5p/build/"><b>Build an activity →</b></a></p>
      <p></p>
    </td>
  </tr>
</table>

<img align="left" width="1" height="1" alt="" src="docs/media/gap.png">

<table align="left">
  <tr>
    <td valign="top">
      <a href="https://h5p-offline-player.vercel.app/demo/scorm.html">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset="docs/media/card-scorm-dark.png">
          <img alt="A .h5p file turned into a SCORM zip, ready to download" src="docs/media/card-scorm-light.png" width="230">
        </picture>
      </a>
      <h3>H5P to SCORM</h3>
      <p>Turn .h5p files into SCORM<br>zips for your LMS, in your<br>browser, with no upload.</p>
      <p><a href="https://h5p-offline-player.vercel.app/demo/scorm.html"><b>Make a SCORM zip →</b></a></p>
      <p></p>
    </td>
  </tr>
</table>

<br clear="all">

## Play a package on your site

The player combines a Service Worker, Cache and IndexedDB browser Web APIs with library pack and runtime to play H5P file on the fly.

![How a .h5p plays with no server: a Jobs worker downloads it into a chunk store, and a Service Worker serves the zip's entries to the H5P runtime as files](docs/media/playback.svg)

A package, a `.h5p` file, plays from a URL or from disk. With Vite or webpack 5:

```bash
npm install @missing-elements/h5p-offline-player @missing-elements/h5p-runtime
```

```html
<h5p-player src="https://host.example/course.h5p"></h5p-player>
```

```js
import '@missing-elements/h5p-offline-player'
import { runtime } from '@missing-elements/h5p-runtime'

const player = document.querySelector('h5p-player')
player.runtime = runtime
player.addEventListener('xapi', (e) => console.log(e.detail.statement)) // results arrive as events
```

- The page must be on `https://` or `localhost`, and a package on another origin needs CORS
  headers on its host.
- **Packages play safely by default,** whoever made them: none of their own code runs. Add
  `trusted` only for a package you made, to play it with its own code. On a site with signed-in
  users, keep `trusted` off, or embed the player from a separate domain with
  [`h5p-embed`](packages/embed/README.md).

Guides:

- [Setting up the player](docs/setup.md) covers pages without a bundler, other bundlers, and the
  choice between installing and embedding.
- [The element's API](docs/api.md) lists every attribute, property and event.
- [Frameworks](docs/frameworks/README.md) shows each step in React, Next.js, Vue, Nuxt, SvelteKit,
  Angular, Astro and WordPress.

## Build an activity with AI

**In a chat app**, ask for an activity: the reply plays it, and its `.h5p` is saved from there.

<table align="left">
  <tr>
    <td valign="top">
      <a href="https://claude.ai/">
        <img alt="Claude, asked for a quiz on the water cycle: the reply plays it in a card with a Download .h5p button" src="docs/media/chat-claude.png" width="230">
      </a>
      <h3>Claude</h3>
      <p>Asked for a quiz on the<br>water cycle: the reply plays<br>it, with Download .h5p.</p>
      <p><a href="https://claude.ai/"><b>Open Claude →</b></a></p>
      <p></p>
    </td>
  </tr>
</table>

<img align="left" width="1" height="1" alt="" src="docs/media/gap.png">

<table align="left">
  <tr>
    <td valign="top">
      <a href="https://chatgpt.com/">
        <img alt="ChatGPT: a drag and drop activity on capitals playing in the reply" src="docs/media/chat-chatgpt.png" width="230">
      </a>
      <h3>ChatGPT</h3>
      <p>A drag and drop activity<br>on capitals, playing in<br>the reply.</p>
      <p><a href="https://chatgpt.com/"><b>Open ChatGPT →</b></a></p>
      <p></p>
    </td>
  </tr>
</table>

<img align="left" width="1" height="1" alt="" src="docs/media/gap.png">

<table align="left">
  <tr>
    <td valign="top">
      <a href="https://grok.com/">
        <img alt="Grok: a Course Presentation playing in the reply" src="docs/media/chat-grok.jpg" width="230">
      </a>
      <h3>Grok</h3>
      <p>A course presentation<br>playing in the reply; the<br>free web plan takes it.</p>
      <p><a href="https://grok.com/"><b>Open Grok →</b></a></p>
      <p></p>
    </td>
  </tr>
</table>

<br clear="all">

For that, the chat needs [`h5p-mcp-app`](packages/mcp-app/README.md) added as a custom connector:
no chat comes with it. It is a server you host at a public https address. The activity is built
and played in the person's browser. To try the server on your computer, run it and a tunnel, here
Cloudflare's (`brew install cloudflared` on a Mac), in two terminals:

```bash
npx -y @missing-elements/h5p-mcp-app --port 8787
cloudflared tunnel --url http://127.0.0.1:8787
```

The tunnel prints an address like `https://abc-def.trycloudflare.com`: add it with `/mcp` after it
as the chat's custom connector. A chat never reaches `127.0.0.1`, as it calls from its own servers.

**In a coding agent**, Claude Code or another that runs commands, there is no connector to add.
Install the skill:

```bash
npx skills add missing-elements/h5p-toolkit --skill h5p-author
```

Then ask for an activity, such as "a five-question quiz on the water cycle, as H5P". The skill
asks which content type, builds the `.h5p`, checks it and opens it for you to play.

**With neither**, [`h5p-mcp`](packages/mcp/README.md) builds the file onto your disk from Claude
Desktop or another MCP app, and [the build page](https://missing-elements.github.io/h5p/build/)
turns what a chat app wrote into the file, in your browser.

## Check a package, and put it into an LMS

```bash
npx @missing-elements/h5p-verify@latest course.h5p              # does it play? exit code 0 yes, 1 no, 2 could not run
npx @missing-elements/h5p-verify@latest course.h5p --preview    # play it in your own browser
npx @missing-elements/h5p-embed@latest --scorm course.h5p       # write course.scorm.zip for an LMS
npx @missing-elements/h5p-normalize@latest course.h5p           # write course.normalized.h5p, which streams
npx @missing-elements/h5p-author@latest build quiz.json quiz.h5p  # build a package from a JSON source
```

They need Node 22 or later, and `h5p-verify` a Chromium-based browser such as Chrome or Edge. Keep
`@latest`: without it, npm on an older Node quietly installs an old release.

<p>
  <img src="docs/media/scorm.png" width="70%" alt="The H5P to SCORM page with a quiz chosen, showing what its zip will hold">
</p>

[H5P to SCORM](https://h5p-offline-player.vercel.app/demo/scorm.html) builds the same zip in your
browser, and nothing is uploaded. The LMS records the score, each question's result and the
learner's place, as far as the content and SCORM allow
([what is recorded](packages/embed/README.md#a-scorm-package-for-an-lms)). For a cmi5 unit, there
is [`h5p-cmi5`](packages/cmi5/README.md).

## Play offline, and in your editor

<table align="left">
  <tr>
    <td valign="top">
      <a href="https://h5p-offline-player.vercel.app/app/">
        <img alt="The offline app playing an interactive video from a .h5p file" src="apps/demo/app/screenshots/wide-video.jpg" width="360">
      </a>
      <h3>Offline app</h3>
      <p>Installs from the browser and plays<br>.h5p files with no network.</p>
      <p><a href="https://h5p-offline-player.vercel.app/app/"><b>Open the app →</b></a></p>
      <p></p>
    </td>
  </tr>
</table>

<img align="left" width="1" height="1" alt="" src="docs/media/gap.png">

<table align="left">
  <tr>
    <td valign="top">
      <a href="https://marketplace.visualstudio.com/items?itemName=MissingElements.h5p-preview">
        <img alt="H5P Preview: a quiz playing in a VS Code editor tab, with the Explorer beside it" src="packages/vscode/images/preview.png" width="360">
      </a>
      <h3>H5P Preview</h3>
      <p>Plays .h5p files in a VS Code<br>tab, and in Cursor and VSCodium.</p>
      <p><a href="https://marketplace.visualstudio.com/items?itemName=MissingElements.h5p-preview"><b>VS Code Marketplace →</b></a><br><a href="https://open-vsx.org/extension/MissingElements/h5p-preview"><b>Open VSX →</b></a></p>
      <p></p>
    </td>
  </tr>
</table>

<br clear="all">

## The tools
The toolkit provides a set of tools, with the player as a key one among them.

![Six packages build on h5p-offline-player; mcp and mcp-app build on author and verify.](docs/media/toolchain.svg)

| Tool | What it does | Agent skill | Version |
|---|---|---|---|
| [`h5p-offline-player`](packages/player/README.md) | The `<h5p-player>` web component | [`h5p-player-setup`](skills/h5p-player-setup/SKILL.md) | [![h5p-offline-player on npm](https://img.shields.io/npm/v/@missing-elements/h5p-offline-player)](https://www.npmjs.com/package/@missing-elements/h5p-offline-player) |
| [`h5p-runtime`](packages/runtime/README.md) | The H5P core, which runs the content in the player's frame. GPL-3.0, so a package of its own | | [![h5p-runtime on npm](https://img.shields.io/npm/v/@missing-elements/h5p-runtime)](https://www.npmjs.com/package/@missing-elements/h5p-runtime) |
| [`h5p-libraries`](packages/libraries/README.md) | The library pack: the libraries of every content type the H5P hub serves, for exports that lack theirs | | [![h5p-libraries on npm](https://img.shields.io/npm/v/@missing-elements/h5p-libraries)](https://www.npmjs.com/package/@missing-elements/h5p-libraries) |
| [`h5p-embed`](packages/embed/README.md) | The player as a site for a separate domain, embedded by iframe; `--scorm` writes a SCORM zip | [`h5p-player-setup`](skills/h5p-player-setup/SKILL.md), [`h5p-to-scorm`](skills/h5p-to-scorm/SKILL.md) | [![h5p-embed on npm](https://img.shields.io/npm/v/@missing-elements/h5p-embed)](https://www.npmjs.com/package/@missing-elements/h5p-embed) |
| [`h5p-cmi5`](packages/cmi5/README.md) | A page holding the player as a cmi5 unit | | [![h5p-cmi5 on npm](https://img.shields.io/npm/v/@missing-elements/h5p-cmi5)](https://www.npmjs.com/package/@missing-elements/h5p-cmi5) |
| [`h5p-author`](packages/author/README.md) | A package from a short JSON source, and a package back to one | [`h5p-author`](skills/h5p-author/SKILL.md) | [![h5p-author on npm](https://img.shields.io/npm/v/@missing-elements/h5p-author)](https://www.npmjs.com/package/@missing-elements/h5p-author) |
| [`h5p-mcp`](packages/mcp/README.md) | Builds, reads and checks packages from Claude Desktop and other MCP apps on your computer | | [![h5p-mcp on npm](https://img.shields.io/npm/v/@missing-elements/h5p-mcp)](https://www.npmjs.com/package/@missing-elements/h5p-mcp) |
| [`h5p-mcp-app`](packages/mcp-app/README.md) | Plays an activity in a chat app's reply | | [![h5p-mcp-app on npm](https://img.shields.io/npm/v/@missing-elements/h5p-mcp-app)](https://www.npmjs.com/package/@missing-elements/h5p-mcp-app) |
| [`h5p-verify`](packages/verify/README.md) | Checks that a package plays, or previews it in your browser | [`h5p-verify`](skills/h5p-verify/SKILL.md) | [![h5p-verify on npm](https://img.shields.io/npm/v/@missing-elements/h5p-verify)](https://www.npmjs.com/package/@missing-elements/h5p-verify) |
| [`h5p-normalize`](packages/normalize/README.md) | Rewrites a package so that its video can start at once, not after a full download | [`h5p-normalize`](skills/h5p-normalize/SKILL.md) | [![h5p-normalize on npm](https://img.shields.io/npm/v/@missing-elements/h5p-normalize)](https://www.npmjs.com/package/@missing-elements/h5p-normalize) |
| [H5P Preview](packages/vscode/README.md) | Plays a `.h5p` in a VS Code editor tab | | [![H5P Preview on the VS Code Marketplace](https://vsmarketplacebadges.dev/version/MissingElements.h5p-preview.svg?label=marketplace&color=007ec6)](https://marketplace.visualstudio.com/items?itemName=MissingElements.h5p-preview) [![H5P Preview on Open VSX](https://img.shields.io/open-vsx/v/MissingElements/h5p-preview?color=007ec6)](https://open-vsx.org/extension/MissingElements/h5p-preview) |

The tools named `h5p-…` are on npm as `@missing-elements/h5p-…`. The skills are for Claude Code
and other agents that read files and run commands, installed with [skills](https://skills.sh/);
add `--skill <name>` for one. None needs a provider API key or an H5P server.

```bash
npx skills add missing-elements/h5p-toolkit
```

A chat app takes `h5p-author` as a zip to upload instead:
[download it](https://missing-elements.github.io/h5p/create-with-ai/#install) from the page that
says where it goes in each app.

## Why this one

- **Safe by default.** Every package plays as data by default: none of its own code runs on your site, and its
  content is checked as an H5P plugin checks an upload. Adding [`trusted`](docs/untrusted.md) plays package with its own libs, use it carefully.
- **No H5P server.** A `.h5p` plays from a URL on static hosting, with nothing unzipped
  and no backend. [The comparison](https://h5p-offline-player.vercel.app/demo/compare.html) goes
  through h5p-standalone, Lumi, h5p.com and the H5P plugins.
- **It plays the files people actually have:** exports without their libraries, against the
  [library pack](docs/libraries.md), and packages you did not make.
- **What a model builds is checked.** `h5p-author` writes a package that carries its libraries,
  which Moodle accepts as an upload, and `h5p-verify` plays it in the real H5P runtime in a
  headless browser before anyone hands it over.
- **Nothing you play passes through a server of ours.** The packages have no account, cookies or
  telemetry. The library pack comes from jsDelivr unless you serve a copy, and the hosted demo
  counts page views, with no cookies ([privacy](docs/privacy.md)).
- **Kept current.** On the 1st of each month, as Moodle takes the H5P hub's content types, CI
  rebuilds the library pack from the hub, plays every content type in it, trusted and untrusted,
  and opens a pull request when a library changed. Every week it takes H5P's interface strings
  from Moodle's translations, and opens a pull request when one changed. The player, `h5p-embed` and `h5p-verify` are at
  version 2 and the other npm packages at 1, except `h5p-mcp`, `h5p-mcp-app` and H5P Preview, which
  are 0.x; [Compatibility](docs/compatibility.md) says what a version number promises.

It is not an editor, so content comes from the tools above or from an H5P site. It stores no
results either: the player raises xAPI events, and your page decides where they go.

## Documentation

- **Set up:** [Setting up the player](docs/setup.md) ·
  [The element's API](docs/api.md) ·
  [Troubleshooting](docs/troubleshooting.md) ·
  [Single-worker hosts and upgrades](docs/single-worker.md) ·
  [Coming from h5p-standalone](docs/h5p-standalone.md)
- **Frameworks:** [React](docs/frameworks/react.md) ·
  [Next.js](docs/frameworks/nextjs.md) ·
  [Vue](docs/frameworks/vue.md) ·
  [Nuxt](docs/frameworks/nuxt.md) ·
  [SvelteKit](docs/frameworks/sveltekit.md) ·
  [Angular](docs/frameworks/angular.md) ·
  [Astro](docs/frameworks/astro.md) ·
  [WordPress](docs/frameworks/wordpress.md)
- **`.h5p` packages:** [Libraries](docs/libraries.md) ·
  [Packages you did not make](docs/untrusted.md) ·
  [Video that cannot stream](docs/streaming-video.md) ·
  [Verifying a package](docs/verify.md) ·
  [h5p-author's API](docs/author-api.md) ·
  [The frame's CSP](docs/frame-csp.md)
- **Results:** [Resume](docs/resume.md) ·
  [Which build a learner completed](docs/revision.md) ·
  [cmi5](docs/cmi5.md) ·
  [A SCORM package](packages/embed/README.md#a-scorm-package-for-an-lms)
- **Policies:** [Compatibility](docs/compatibility.md) ·
  [Privacy and data protection](docs/privacy.md) ·
  [Accessibility](ACCESSIBILITY.md) ·
  [Security](SECURITY.md)

## Contributing

A pnpm workspace: see [CONTRIBUTING.md](CONTRIBUTING.md) and
[docs/development.md](docs/development.md). [AGENTS.md](AGENTS.md) and [design/](design) hold the
design and the reasons behind it. Report vulnerabilities privately, as [SECURITY.md](SECURITY.md)
describes.

## Licence

Everything is MIT ([LICENSE](LICENSE)) except two npm packages:

- **[`h5p-runtime`](https://www.npmjs.com/package/@missing-elements/h5p-runtime) is GPL-3.0.** It
  holds the H5P core from [h5p-php-library](https://github.com/h5p/h5p-php-library) and the script
  that boots it. The player talks to it only over HTTP and `postMessage`, and its
  [NOTICE.md](packages/runtime/NOTICE.md) says what serving it entails.
- **`h5p-libraries` holds H5P's own libraries,** each under its own licence, most of them MIT, as
  [`libraries.txt`](packages/libraries/libraries.txt) lists.

Bundled third-party code keeps its licence too: the player's Service Worker carries
[zip.js](https://github.com/gildas-lormeau/zip.js), BSD-3-Clause
([NOTICE.md](packages/player/NOTICE.md)). Whether the GPL's copyleft reaches the page around the
player is a legal question this README does not answer.

H5P is a trademark of H5P Group. This toolkit is made by Missing Elements and is not affiliated
with or endorsed by H5P Group.
