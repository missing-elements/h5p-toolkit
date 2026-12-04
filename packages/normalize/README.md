# @missing-elements/h5p-normalize

Rewrites an `.h5p` package once, where it is published, so that it streams well through
[h5p-offline-player](https://github.com/missing-elements/h5p-toolkit). Only the zip
container changes: media is stored rather than deflated, an mp4 with its index at the end is
remuxed (not re-encoded) to put it first, content media goes last, and stored text (scripts,
styles, JSON, HTML) is deflated where that makes it smaller, up to 64 MiB an entry. Directory
entries, duplicates and names the player would refuse (such as `../x`) are dropped, and an
encrypted entry stops the run. Everything else is copied byte for byte.

## Usage

Needs Node 22 or later. Write `@latest`: without it, npm on an older Node quietly installs the
last version that supported it.

```bash
npx @missing-elements/h5p-normalize@latest course.h5p               # writes course.normalized.h5p
npx @missing-elements/h5p-normalize@latest course.h5p --dry-run     # report only
npx @missing-elements/h5p-normalize@latest https://host.example/course.h5p -o course.h5p
```

Installed (`npm install --save-dev @missing-elements/h5p-normalize`), the command is
`h5p-normalize`.

| Option | |
|---|---|
| `-o, --output <file>` | default `<name>.normalized.h5p` beside the input, or in the current directory for a URL |
| `-n, --dry-run` | inspect and report, write nothing |
| `-q, --quiet` | only the summary |
| `-h, --help` | |

An entry the run rewrites whose bytes do not match their CRC stops it with the entry's name; one
copied as it is goes unread, and a dry run reads fewer still. An encrypted entry is refused.
`unzip -t` is an independent check of the output.

The summary's `revision` line is what the player puts in `context.revision` on the xAPI
statements for the written file (for a dry run, the input), unless the content set its own,
before `; libraries` and their fingerprint where the page's `libraries` supplied any. Record it
at release ([Which build a learner completed](https://github.com/missing-elements/h5p-toolkit/blob/main/docs/revision.md)).
`archiveFingerprint(path)` returns the same from code.

## From code

```js
import { normalizeArchive, formatBytes } from '@missing-elements/h5p-normalize'

const report = await normalizeArchive({
  input: 'course.h5p',
  output: 'course.normalized.h5p', // omit for a dry run
  last: ['H5PEditor.Wizard-1.2'], // library folders to write after everything else, the media too
  onEntry: (result) => console.log(result.name, result.action)
})
```

`last` names library folders a package carries and nothing reads as it plays, such as the editor
libraries an H5P site's upload check asks for. They are written whole after the media, so a host
that ignores `Range` does not wait for them before the frame boots; without `last`, every library
folder comes before `content/`. `content` is never moved, a name the archive has no folder for is
ignored, and the command has no flag for it: only the package's author knows which folders those
are.

TypeScript declarations ship with the package: `Report` and `EntryResult` describe what it returns.

`normalizeArchive()` is Node only. `crc32(bytes, previous)` from
`@missing-elements/h5p-normalize/crc32` is the CRC-32 it writes entries with, for code that writes
zips beside it, in a page too: zlib's in Node 22.2 and later, a table elsewhere.

`mp4Info(read, size)` from `@missing-elements/h5p-normalize/mp4` says what an mp4's index holds:
its length in seconds, and each track's kind and codec (`null` for a file with no readable index).
`read(offset, length)` gives the file's bytes, fewer at its end, so it runs on a file in Node or a
`Blob` in a page. It reads atoms' headers and a few small atoms, never the media.

`faststartPlan(read, size)`, from the same module, is how the normalizer moves an mp4's index in
front of its media: `{ status, detail, pieces, size }`, `status` `moved`, `already` or `skipped`,
and `pieces` the output in order, each a range of the file (`{ start, end }`) or the rewritten index
(`{ bytes }`). Only the index is read whole. On a page, a `Blob` of the pieces, the ranges as
slices, is the file laid out to stream; the media are never copied. A file it does not understand
is `skipped`, its one piece the whole file.

Why deflated video cannot stream: the demo's
[normalize page](https://github.com/missing-elements/h5p-toolkit/blob/main/apps/demo/demo/normalize.html).

## Licence

MIT. Its one dependency, [zip.js](https://github.com/gildas-lormeau/zip.js), is BSD-3-Clause and
is installed alongside it, not bundled.
