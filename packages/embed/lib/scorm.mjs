import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, openAsBlob } from 'node:fs'
import { readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'
import { Writable } from 'node:stream'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ZipWriter } from '@zip.js/zip.js'
import { installed } from './build.mjs'
import { addScormEntries, buildStamp, readPackage, scormEntries, scormOptions, scormTitle } from './scorm-core.mjs'
import { EmbedError, PLAYER_FILES } from './shared.mjs'

/**
 * Writes a SCORM zip that plays one `.h5p` in an LMS, from the LMS's own origin, where a package's
 * code would run as the LMS: so it plays untrusted unless written trusted. Node's side of `scorm-core.mjs`.
 */

const SCORM = fileURLToPath(new URL('../scorm', import.meta.url))
const SITE = fileURLToPath(new URL('../site', import.meta.url))

/**
 * The library pack's index, `parts/index.json`, as the plan takes it: each record, which the zip's
 * index repeats as `record`, with the part's file as `url`. A malformed record is left out.
 * @param {unknown} index
 * @param {string} packDir the folder holding the index and the parts
 * @returns {import('./scorm-core.mjs').PackPart[]}
 */
function packLibraries(index, packDir) {
  const list = /** @type {{ libraries?: unknown } | null} */ (index)?.libraries
  return (Array.isArray(list) ? list : []).flatMap((record) => {
    const { folder, machineName, majorVersion, minorVersion, patchVersion, size, sha256 } = record ?? {}
    if (typeof folder !== 'string' || typeof machineName !== 'string' || ![majorVersion, minorVersion, patchVersion, size].every(Number.isInteger) || typeof sha256 !== 'string') return []
    const library = /** @type {import('@missing-elements/h5p-offline-player/plan').PackLibrary} */ (record)
    return [{ ...library, url: pathToFileURL(join(packDir, `${folder}.h5p`)).href, record: library }]
  })
}

/**
 * A file's SHA-256, read as a stream.
 * @param {string} file
 */
function sha256(file) {
  return new Promise((done, fail) => {
    const hash = createHash('sha256')
    createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', fail)
      .on('end', () => done(hash.digest('hex')))
  })
}

/**
 * Every file under a folder, as zip paths relative to it, sorted.
 * @param {string} dir
 */
async function filesUnder(dir) {
  const files = []
  for (const name of await readdir(dir, { recursive: true })) {
    if ((await stat(join(dir, name))).isFile()) files.push(name.split(sep).join('/'))
  }
  return files.sort()
}

/**
 * What `buildScorm` wrote, for a summary.
 * @typedef {object} BuiltScorm
 * @property {string} out the zip, as an absolute path
 * @property {string} title the title the LMS lists the zip by: the one chosen, else `h5p.json`'s, else
 *   the file's name
 * @property {string} version the player's version, as its `dist/VERSION` says
 * @property {string[]} libraries the folders of the libraries the zip carries from the library
 *   pack: every one it plays with, untrusted; trusted, those the package does not carry
 * @property {'1.2' | '2004'} scormVersion the SCORM version it was written for
 * @property {number | null} passMark the pass mark it holds a score to, out of 100 and kept to the
 *   hundredth; `null` for the content's own result
 * @property {boolean} completionScore whether content that finishes without a score counts as 100
 * @property {boolean} completionOnly whether every finish reports completed, never passed or failed
 * @property {string | null} themeColor the content's colour, `#rrggbb`, or `null` for H5P's own
 * @property {boolean} trusted whether it plays with the package's own code
 * @property {import('./scorm-core.mjs').DowngradedLibrary[]} downgraded the libraries it plays at an
 *   older minor than the content names, since the pack has no newer: `library`, `from`, `to`
 * @property {string} build the first 16 hex digits of the package's SHA-256, or of one over it and
 *   the pack parts': a learner's saved place is kept against it
 * @property {number} size the zip's size in bytes
 */

/**
 * Writes a SCORM zip that plays `h5p` in an LMS, with the pack parts it plays with. Refuses a
 * library the zip would not have, an unknown option, and a file already at `out` unless `force`.
 *
 * @param {object} options
 * @param {string} options.h5p the package to wrap
 * @param {string} options.out the zip to write
 * @param {boolean} [options.force] replace a file already at `out`
 * @param {string} [options.title] the title the LMS lists the zip by, in place of `h5p.json`'s;
 *   an empty one leaves that
 * @param {'1.2' | '2004'} [options.scormVersion] SCORM 1.2, the default, or 2004 4th Edition
 * @param {number | null} [options.passMark] a pass mark from 0 to 100, which a score is held to in
 *   place of the content's own pass or fail; none by default
 * @param {boolean} [options.completionScore] count content that finishes without a score as 100;
 *   off by default
 * @param {boolean} [options.completionOnly] report every finish as completed, never passed or
 *   failed, the score still sent; off by default, and refused beside a pass mark
 * @param {string | null} [options.themeColor] a hex colour for the content's buttons and links, as
 *   the element's `theme-color`; H5P's own by default
 * @param {boolean} [options.trusted] play the package's own code, for a package you made or trust;
 *   off by default. A refusal that only this would avoid has `carried` set
 * @returns {Promise<BuiltScorm>}
 */
export async function buildScorm({ h5p, out, force = false, title: chosen, scormVersion, passMark, completionScore, completionOnly, themeColor, trusted = false }) {
  if (!h5p) throw new EmbedError('No package given.')
  if (!out) throw new EmbedError('No output file given.')
  const options = scormOptions({ scormVersion, passMark, completionScore, completionOnly, themeColor })
  const source = resolve(h5p)
  const target = resolve(out)
  if (source === target) throw new EmbedError(`${out} is the package itself. Name another file to write.`)
  const sourceInfo = await stat(source).catch(() => null)
  if (!sourceInfo?.isFile()) throw new EmbedError(`No such file: ${h5p}`)
  const targetInfo = await stat(target).catch(() => null)
  if (targetInfo?.isDirectory()) throw new EmbedError(`${out} is a folder. Name the zip to write.`)
  if (targetInfo && !force) throw new EmbedError(`${out} exists. Pass --force to replace it.`)
  // Before any work: the zip is written beside its place, and a folder that is not there
  // failed late, uncaught (#290).
  const folder = await stat(dirname(target)).catch((error) => {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return null
    throw new EmbedError(`${dirname(out)} cannot be read: ${error?.message ?? error}`)
  })
  if (!folder) throw new EmbedError(`No such folder: ${dirname(out)}. Create it, or name a zip in a folder that exists.`)
  if (!folder.isDirectory()) throw new EmbedError(`${dirname(out)} is a file, not a folder. Name a zip in a folder that exists.`)

  const packDir = dirname(installed('@missing-elements/h5p-libraries/parts/index.json', 'Reinstall this package.'))
  const pack = packLibraries(JSON.parse(await readFile(join(packDir, 'index.json'), 'utf8')), packDir)

  // What the package declares and carries, and what the pack adds, read before anything is written.
  const { manifest, parts, downgraded } = await readPackage(await openAsBlob(source), basename(h5p), pack, { trusted })
  const title = scormTitle(manifest, basename(h5p, extname(h5p)), chosen)
  // The learner's saved place is kept against the libraries too, as the player keeps it against
  // the revision: a zip written with others starts learners over, as a refreshed package does.
  const build = await buildStamp(await sha256(source), parts)
  const player = dirname(installed('@missing-elements/h5p-offline-player/dist/h5p-player.js', 'Run `pnpm build` in the workspace, or reinstall this package.'))
  const runtime = dirname(installed('@missing-elements/h5p-runtime/dist/h5p.css', 'Run `pnpm build` in the workspace, or reinstall this package.'))
  const version = (await readFile(join(player, 'VERSION'), 'utf8').catch(() => 'unknown')).trim()
  const packVersion = parts.length > 0 ? String(JSON.parse(await readFile(join(dirname(packDir), 'package.json'), 'utf8')).version) : null

  /** @param {string[]} names @param {(name: string) => string} at */
  const blobs = async (names, at) => new Map(await Promise.all(names.map(async (name) => /** @type {[string, Blob]} */ ([name, await openAsBlob(at(name))]))))
  const { entries, xml } = scormEntries({
    manifest,
    source: basename(h5p),
    title,
    build,
    version,
    packVersion,
    parts,
    trusted,
    options,
    files: {
      launch: await readFile(join(SCORM, 'index.html'), 'utf8'),
      bridge: await openAsBlob(join(SCORM, 'scorm.js')),
      lz: await openAsBlob(join(SCORM, 'lz-string.js')),
      css: await openAsBlob(join(SITE, 'embed.css')),
      player: await blobs(PLAYER_FILES, (name) => join(player, name)),
      runtime: await blobs(await filesUnder(runtime), (name) => join(runtime, name)),
      pkg: await openAsBlob(source),
      parts: await blobs(parts.map((part) => part.folder), (folder) => join(packDir, `${folder}.h5p`)),
      librariesText: parts.length > 0 ? await openAsBlob(join(dirname(packDir), 'libraries.txt')) : null
    }
  })

  // Written beside the target and renamed into place, so a failure leaves no half-written zip.
  const partial = `${target}.${process.pid}.partial`
  try {
    const zip = new ZipWriter(Writable.toWeb(createWriteStream(partial)), { useWebWorkers: false })
    await addScormEntries(zip, { entries, xml })
    await zip.close()
    await rename(partial, target)
  } catch (error) {
    await rm(partial, { force: true })
    throw error
  }

  return { out: target, title, version, libraries: parts.map((part) => part.folder), ...options, trusted, downgraded, build, size: (await stat(target)).size }
}
