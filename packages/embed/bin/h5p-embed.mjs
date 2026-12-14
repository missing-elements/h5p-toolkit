#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { basename, extname, relative } from 'node:path'
import { parseArgs } from 'node:util'
import { EmbedError, buildSite } from '../lib/build.mjs'
import { buildScorm } from '../lib/scorm.mjs'

const USAGE = `Usage: h5p-embed [folder] [options]
       h5p-embed --scorm <package.h5p> [zip] [--title <text>] [--scorm-version 2004]
                 [--pass-mark <0-100> | --completion-only] [--completion-score]
                 [--theme-color <hex>] [--trusted] [--force]

Writes the H5P embed page as a static site, ready to deploy to a player domain of your own.
The folder defaults to ./h5p-player.

With --scorm, writes a SCORM package of one .h5p instead, for an LMS to play and grade: the
player, the package and the libraries it plays with, from the library pack, in one zip. It plays
untrusted, none of its own code running. The zip defaults to ./<package>.scorm.zip; SCORM 1.2,
graded by the content's own result, unless the options below say otherwise.

Options:
  --scorm <package.h5p>  write a SCORM package of this .h5p rather than the site
  --title <text>         with --scorm, the title the LMS lists the package by. Default: the
                         title in its h5p.json
  --scorm-version <v>    with --scorm, 1.2 (the default) or 2004, for SCORM 2004 4th Edition
  --pass-mark <0-100>    with --scorm, the score out of 100 that passes, in place of the
                         content's own pass or fail; the LMS gets it as the mastery score
  --completion-only      with --scorm, report every finish as completed, never failed, for
                         practice; the score is still sent. Not with --pass-mark
  --completion-score     with --scorm, count content that finishes without a score, such as a
                         questionnaire, as 100
  --theme-color <hex>    with --scorm, the colour of the content's buttons and links, such as
                         b00020; a pale one is darkened until text reads. Default: H5P's blue
  --trusted              with --scorm, play the package's own code, and take from the pack only
                         the libraries it does not carry: for a package you made or trust
  --packages <origins>   play packages, and fetch library bundles, only from these origins
                         (comma or space separated; this site's own is always allowed). Add
                         any host a package URL redirects to, and https://cdn.jsdelivr.net for
                         libraries=pack on a site built with --no-libraries. Default: any https host.
  --trusted <origins>    play packages from these origins with their own code; self is this
                         site's own. Every other package plays untrusted, with this site's
                         libraries, and a button plays it with its own code when it needs that.
                         Default: none
  --ancestors <origins>  only these sites may frame the page (frame-ancestors, sent as a header).
                         Default: any site.
  --default-libraries <sources>
                         where libraries come from: pack or URLs, as the libraries= parameter.
                         An untrusted package plays with these in place of the pack; a trusted
                         origin's, when its address names none. Default: the pack for an untrusted
                         package, none for a trusted one
  --no-libraries         leave out the 13.8 MB library pack; libraries=pack then fetches it from jsDelivr
  --force                write into a folder that is not empty, replacing only this tool's files;
                         with --scorm, replace the zip
  -h, --help             show this
  -v, --version          print the version`

// `--trusted` names origins for a site and nothing for a zip, so --scorm decides which it is.
const scormMode = process.argv.slice(2).some((arg) => arg === '--scorm' || arg.startsWith('--scorm='))

let args
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      scorm: { type: 'string' },
      title: { type: 'string' },
      'scorm-version': { type: 'string' },
      'pass-mark': { type: 'string' },
      'completion-score': { type: 'boolean' },
      'completion-only': { type: 'boolean' },
      'theme-color': { type: 'string' },
      trusted: scormMode ? { type: 'boolean' } : { type: 'string', multiple: true },
      packages: { type: 'string', multiple: true },
      ancestors: { type: 'string', multiple: true },
      'default-libraries': { type: 'string' },
      'no-libraries': { type: 'boolean' },
      force: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' }
    }
  })
} catch (error) {
  console.error(`h5p-embed: ${error instanceof Error ? error.message : error}\n\n${USAGE}`)
  process.exit(2)
}

const { values, positionals } = args
if (values.help) {
  console.log(USAGE)
  process.exit(0)
}
if (values.version) {
  console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version)
  process.exit(0)
}
if (positionals.length > 1) {
  console.error(`h5p-embed: one ${values.scorm !== undefined ? 'zip' : 'folder'} at most, got ${positionals.length}\n\n${USAGE}`)
  process.exit(2)
}

const megabytes = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

/** Where a written file or folder is, said from here when it is below here. */
const shown = (path) => {
  const below = relative(process.cwd(), path)
  return below === '' ? '.' : below.startsWith('..') ? path : below
}

// The zip's own options shape a SCORM package, and nothing in a site.
const scormOnly = ['title', 'scorm-version', 'pass-mark', 'completion-score', 'completion-only', 'theme-color'].filter((name) => values[name] !== undefined)
if (scormOnly.length > 0 && values.scorm === undefined) {
  console.error(`h5p-embed: ${scormOnly.map((name) => `--${name}`).join(', ')} only with --scorm, which names the package\n\n${USAGE}`)
  process.exit(2)
}
// A pass mark written as a number is one; anything else goes on as text, which the writer refuses
// in its words, rather than read as no mark or as 0.
const passMarkText = values['pass-mark']
const passMark = passMarkText === undefined ? undefined : /^\s*\d+(?:\.\d+)?\s*$/.test(passMarkText) ? Number(passMarkText) : passMarkText

// `--scorm=` with no package still means a SCORM package, refused for naming none.
if (values.scorm !== undefined) {
  // The site's options shape a site; a SCORM package has no hosts, framers or library sources.
  const siteOnly = ['packages', 'ancestors', 'default-libraries', 'no-libraries'].filter((name) => values[name] !== undefined)
  if (siteOnly.length > 0) {
    console.error(`h5p-embed: ${siteOnly.map((name) => `--${name}`).join(', ')} not with --scorm, which writes a package, not a site\n\n${USAGE}`)
    process.exit(2)
  }
  // The site's form, `--trusted <origins>`: here its value would be taken for the zip's name.
  if (values.trusted === true && (positionals[0] === 'self' || /^https?:\/\//.test(positionals[0] ?? ''))) {
    console.error(`h5p-embed: --trusted names no origin with --scorm, where it plays the package's own code\n\n${USAGE}`)
    process.exit(2)
  }
  try {
    const zip = await buildScorm({
      h5p: values.scorm,
      out: positionals[0] ?? `${basename(values.scorm, extname(values.scorm))}.scorm.zip`,
      force: values.force ?? false,
      title: values.title,
      scormVersion: values['scorm-version'],
      passMark,
      completionScore: values['completion-score'] ?? false,
      completionOnly: values['completion-only'] ?? false,
      themeColor: values['theme-color'],
      trusted: values.trusted === true
    })
    const count = zip.libraries.length
    const from = zip.trusted ? 'which it does not carry' : 'in place of its own: it plays untrusted, as data'
    const supplied = count > 0 ? `, the H5P runtime and ${count} ${count === 1 ? 'library' : 'libraries'} from the library pack, ${from}` : ' and the H5P runtime'
    // The options as written into the zip, the mark kept to the hundredth, not as typed.
    const graded = [
      zip.passMark !== null ? `pass mark ${zip.passMark}` : null,
      zip.completionOnly ? 'completion only, never failed' : null,
      zip.completionScore ? 'completion counts as 100' : null,
      zip.themeColor ? `colour ${zip.themeColor}` : null
    ].filter(Boolean)
    // As the element says it when it plays one so: the content was made for a newer version.
    const older = zip.downgraded.length
      ? `\nPlays at an older version than the content names, since the library pack has no newer: ${zip.downgraded.map(({ library, from, to }) => `${library} ${from} → ${to}`).join(', ')}.\nWhat the newer version added is left out.\n`
      : ''
    console.log(`Wrote ${shown(zip.out)} (${megabytes(zip.size)}): "${zip.title}" as a SCORM ${zip.scormVersion === '2004' ? '2004 4th Edition' : '1.2'} package${graded.length ? ` (${graded.join(', ')})` : ''},
with the player ${zip.version}${supplied}.
${older}
Add it to a course as a SCORM package. The LMS gets the content's score${zip.completionOnly ? ' and that it was completed' : ' and whether it passed'},
when the content reports them, each question's answer, and the time spent; the learner's place is
kept between sessions.
The LMS must be served over https, as the player's Service Worker needs.`)
  } catch (error) {
    if (error instanceof EmbedError) {
      const trust = error.carried ? ' Pass --trusted to play its own copy, if you made the package or trust where it came from.' : ''
      console.error(`h5p-embed: ${error.message}${trust}`)
      process.exit(1)
    }
    throw error
  }
  process.exit(0)
}

try {
  const site = await buildSite({
    out: positionals[0] ?? 'h5p-player',
    libraries: !values['no-libraries'],
    packages: values.packages ?? null,
    trusted: /** @type {string[] | undefined} */ (values.trusted) ?? null,
    ancestors: values.ancestors ?? null,
    defaultLibraries: values['default-libraries'] ?? null,
    force: values.force ?? false
  })
  const folder = shown(site.out)
  const parts = [`the player ${site.version}`, 'the H5P runtime', site.libraries ? 'the library pack' : null].filter(Boolean)
  console.log(`Wrote ${folder}/ (${megabytes(site.size)}): the embed page, ${parts.join(', ')}.`)
  console.log(`Packages from: ${site.packages ? `this site, ${site.packages.join(', ')}` : 'any https host'}.`)
  console.log(`With their own code: ${site.trusted ? site.trusted.join(', ') : 'none; every package plays untrusted'}.`)
  console.log(`Framed by: ${site.ancestors ? site.ancestors.join(', ') : 'any site'}.`)
  console.log(`Libraries: ${site.defaultLibraries ? `${site.defaultLibraries}, for an untrusted package and an address that names none` : "the pack for an untrusted package; a trusted one's own, or what its address names"}.`)
  console.log(`
Deploy the folder to a domain that holds nothing else — a separate registrable domain, not a
subdomain of your site — then embed a package:

  <iframe src="https://<player domain>/?src=<package url>" allow="fullscreen; microphone; camera"
          style="width: 100%; border: 0"></iframe>
  <script src="https://<player domain>/resizer.js"></script>

The page carries its policy; the headers beside it are written for five kinds of host:
Caddyfile, nginx.conf and .htaccess for a server of your own, _headers for Netlify and
Cloudflare Pages, vercel.json for Vercel. Object storage and GitHub Pages serve the page's own
policy and no headers${site.ancestors ? ' — there --ancestors has no effect, since only a header\ncan carry it' : ''}.`)
} catch (error) {
  if (error instanceof EmbedError) {
    console.error(`h5p-embed: ${error.message}`)
    process.exit(1)
  }
  throw error
}
