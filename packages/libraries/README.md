# @missing-elements/h5p-libraries

The H5P hub's runtime libraries for every content type it serves, each at the newest minor of its
major, for [`<h5p-player>`](https://www.npmjs.com/package/@missing-elements/h5p-offline-player)'s
`libraries="pack"`. With it, an export that carries only `content/` (common from h5p.com and
h5p.org) plays, and an older export plays the newer versions of its libraries. It also carries the
libraries an H5P site asks for when a package is uploaded, the editor's among them, which
[h5p-author](https://www.npmjs.com/package/@missing-elements/h5p-author) copies into a package and
the player never serves.

## What is in it

- `parts/`: one `.h5p` per library folder, and `index.json`, which gives each library's version,
  dependencies and addon patterns, and its archive's size and SHA-256. The player downloads only
  the archives a package needs and checks each against its hash. A library marked `installOnly`
  is carried for an H5P site's upload check, which wants every library a package carries to have
  its dependencies with it at the exact version, editor dependencies included: the editor
  libraries, and an older minor of a library that another names exactly.
- `index.js`: the `pack` export, the index of the libraries the player serves, with a static
  `new URL` for each archive, so a bundler emits them as assets of your site.
- `install.js`, imported as `@missing-elements/h5p-libraries/install`: the `pack` export with the
  `installOnly` libraries too, for a page that writes packages with
  `@missing-elements/h5p-author/browser`. A bundler emits every archive a module names, 1.9 MB
  more here, so a page that only plays imports `index.js`.
- `earlier/` and `earlier.js`, imported as `@missing-elements/h5p-libraries/earlier`: the library
  folders earlier releases of the pack had and this one has not, each at the patch it left with,
  and the `earlier` export that lists them as `pack` lists its own. For content made with one and
  played with it as it was made, as h5p-mcp-app plays a card a chat kept. The player asks for one
  only where the pack a page gives it names it, as h5p-mcp-app's does for such a card, never
  through the `pack` export. None is marked `installOnly`.
- `upgrades.js`, imported as `@missing-elements/h5p-libraries/upgrades`: each part's `upgrades.js`
  by folder, as a function that runs it and gives back the steps H5P runs to move content made for
  an earlier minor to the part's; `null` for a part with none. For a page whose policy runs no
  text as code, as h5p-author's read does in one.
- `libraries.h5p`: the whole pack as one archive, `installOnly` libraries included (15.5 MB), for
  a `libraries` URL that takes it as any bundle.
- `libraries.txt`: each library's version, licence and authors.

## Use

The element names this pack itself, and uses it unless the page sets `trusted`: `libraries="pack"`
fetches the archives a package needs from jsDelivr, at the version its release pins.

```html
<h5p-player src="stripped.h5p" libraries="pack"></h5p-player>
```

To keep the requests on your own site, serve a copy of `parts/` and name its folder:

```html
<h5p-player src="stripped.h5p" libraries="pack" pack-base="/h5p-libraries/"></h5p-player>
```

Or, with a bundler, hand over the `pack` export:

```js
import { pack } from '@missing-elements/h5p-libraries'

player.pack = pack
player.setAttribute('libraries', 'pack')
```

Every archive is at least 8 kB, padded with the archive's comment where a library is smaller, so
that a bundler emits it as a file rather than inlining it as a `data:` URL, which a page's policy
would refuse to fetch.

## Licences

Each library keeps its own licence, named here word for word as `libraries.txt` names it: mostly
MIT; also MPL (H5P.ImageJuxtaposition), MPL2 (TimelineJS), pd (public domain: H5P.TextUtilities
and H5P.Timer), GPL3 (H5P.MaterialDesignIcons) and GPL-3.0 (flowplayer). H5P.MathDisplay is MIT
and bundles MathJax, Speech Rule Engine and mhchem, all Apache-2.0.
[`libraries.txt`](libraries.txt) lists each one's version, licence and authors; serve it beside
the pack.

`pnpm libraries` in the repository rebuilds the pack from the hub, its parts and `libraries.txt`;
`pnpm parts` in this package splits the committed `libraries.h5p` again.
