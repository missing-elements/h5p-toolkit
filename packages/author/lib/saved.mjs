import { BlobReader, ERR_UNSAFE_FILENAME, TextWriter, ZipReader } from '@zip.js/zip.js'
import { PARSED_MAX_SIZE } from '@missing-elements/h5p-offline-player/plan'

/**
 * A package opened to be read back (#236), the same in Node and in a page: an untrusted archive's
 * entries, its two JSON files, and which of the files its content names a read keeps.
 */

/**
 * @typedef {import('@zip.js/zip.js').FileEntry} FileEntry
 * @typedef {{ reader: ZipReader<Blob>, entries: Map<string, FileEntry>, saved: { manifest: unknown, content: unknown } }} Opened
 *   `reader`, to close once the entries are read; `saved`, `h5p.json` and `content/content.json`, parsed
 */

/**
 * A package's entries by name, and its `h5p.json` and `content/content.json`, parsed. Close its
 * `reader`. A JSON file past what the player parses is refused unread (#382).
 * @param {Blob} blob
 * @param {string} named what the package is called in what is said of it: its path, or its name
 * @returns {Promise<Opened>}
 */
export async function openSaved(blob, named) {
  const reader = new ZipReader(new BlobReader(blob))
  try {
    /** @type {Map<string, FileEntry>} */
    const entries = new Map()
    try {
      for (const entry of await reader.getEntries()) if (!entry.directory) entries.set(entry.filename, entry)
    } catch (error) {
      // zip.js refuses a name that leads out of the archive's folders, as `../` does.
      if (error instanceof Error && error.message === ERR_UNSAFE_FILENAME) {
        throw new Error(`${named} has an entry named ${JSON.stringify(/** @type {{ filename?: unknown }} */ (error).filename)}, which leads out of its folders: an archive like that is not read`)
      }
      throw new Error(`${named} is not a zip, as a .h5p is`, { cause: error })
    }
    const json = async (/** @type {string} */ name) => {
      const entry = entries.get(name)
      if (!entry) throw new Error(`${named} has no ${name}: it is not an H5P package`)
      // Refused unread, as the player does (#382): parsing holds it whole, and a few kB inflate to gigabytes.
      const bytes = Math.max(entry.uncompressedSize, entry.compressedSize)
      if (bytes > PARSED_MAX_SIZE) throw new Error(`${name} in ${named} is ${bytes} bytes, and a read parses a JSON file of at most ${PARSED_MAX_SIZE}`)
      try {
        return JSON.parse(await entry.getData(new TextWriter()))
      } catch (error) {
        throw new Error(`${name} in ${named} is not JSON`, { cause: error })
      }
    }
    return { reader, entries, saved: { manifest: await json('h5p.json'), content: await json('content/content.json') } }
  } catch (error) {
    await reader.close()
    throw error
  }
}

/**
 * Whether a media path from an untrusted archive is one a read keeps a file at: names joined by
 * `/`, none empty, `.` or `..`, none with a character a file name cannot have anywhere.
 * @param {string} path
 */
function writable(path) {
  return path.split('/').every((name) => name !== '' && name !== '.' && name !== '..' && !/[\\:*?"<>|\u0000-\u001f]/.test(name))
}

/**
 * The entry of a file the content names, by its path in `content/`, as written or decoded.
 * @param {Map<string, FileEntry>} entries
 * @param {string} path
 */
export function entryOf(entries, path) {
  let decoded = path
  try {
    decoded = decodeURIComponent(path)
  } catch {
    // Not encoded: the name as it is.
  }
  return entries.get(`content/${path}`) ?? entries.get(`content/${decoded}`)
}

/**
 * What a read keeps of the files a package's content names: each one in the archive at a path a
 * file is kept at. One at no such path leaves the source, since it may lead anywhere; both are noted.
 * @param {import('./read.mjs').ReadContent} read
 * @param {Map<string, FileEntry>} entries
 * @returns {{ source: import('./build.mjs').Source, media: { entry: FileEntry, path: string }[], notes: import('./build.mjs').Problem[] }}
 */
export function keptFiles(read, entries) {
  const notes = [...read.notes]
  /** @type {{ entry: FileEntry, path: string }[]} */
  const media = []
  /** @type {Set<string>} */
  const unwritable = new Set()
  for (const path of read.files) {
    if (!writable(path)) {
      // Such a path may lead anywhere, which a build of the source would read from.
      unwritable.add(path)
      notes.push({ path: 'params', message: `names the file ${JSON.stringify(path)}, which is no path a read writes a file at: left out of the source` })
      continue
    }
    const entry = entryOf(entries, path)
    if (!entry) notes.push({ path: 'params', message: `names the file ${path}, which is not in the package: a build of this source asks for it` })
    else media.push({ entry, path })
  }
  const source = unwritable.size ? /** @type {import('./build.mjs').Source} */ (withoutFiles(read.source, unwritable)) : read.source
  return { source, media, notes }
}

/**
 * A source without the files at `paths`: one in a list is taken out of it, any other left unwritten.
 * @param {unknown} value
 * @param {Set<string>} paths
 * @returns {unknown}
 */
function withoutFiles(value, paths) {
  /** @param {unknown} each */
  const named = (each) => each !== null && typeof each === 'object' && typeof (/** @type {any} */ (each).path) === 'string' && paths.has(/** @type {any} */ (each).path)
  if (Array.isArray(value)) return value.filter((each) => !named(each)).map((each) => withoutFiles(each, paths))
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).filter(([, each]) => !named(each)).map(([key, each]) => [key, withoutFiles(each, paths)]))
}
