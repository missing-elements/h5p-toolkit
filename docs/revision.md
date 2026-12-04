# Which build a learner completed

Every `xapi` and `finished` statement about an Activity carries two xAPI fields, filled in unless
the content set them itself:

```json
"context": {
  "revision": "sha256:500da158…",
  "platform": "h5p-offline-player 2.0.0"
}
```

On a host without `Range`, statements wait for the archive's index to be read, and go out without
`revision` if the load ends or the page is hidden first, rather than be lost with the tab.

`revision` is a SHA-256 over the archive's index: each entry's name, CRC, sizes and compression
method, in archive order. A change to any of those, or to the order, gives a new value; a change to an entry's date alone
does not. The same file always gives the same one. When `libraries` supplied libraries, what supplied them follows:
`sha256:…; libraries sha256:…`. That is a `.h5p` bundle's own index fingerprint, or, for the
library pack, one SHA-256 over the fingerprints of the archives the package played with, one per
library, sorted and a line each. So the libraries a package carries but played at the pack's newer
version count, and a pack release that changes none of a package's libraries leaves its revision
as it was. The element's `revision` property holds it once the package is indexed.

**At release**, record it: the normalizer prints the file's own part, the one before
`; libraries`. Keep the published `.h5p`, from which anyone can recompute it.

The recipe does not change within a major version of the player, and a major that changes it
gives the new value a prefix of its own ([Compatibility](https://github.com/missing-elements/h5p-toolkit/blob/main/docs/compatibility.md)).

It identifies a build; it does not seal one, since a CRC can be forged on purpose. It also cannot
say *when* a build was current: that belongs in your LMS, LRS or document control, against which
an audit compares each statement's `revision` and timestamp. For a major change, publish at a new
URL, which gives a new xAPI activity id unless `activity-id` names one.
