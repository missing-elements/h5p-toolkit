// The person's own files, kept in this browser between cards (#454): in this origin's Cache, which no server
// reads. A browser may give the page none, or drop it: every way in here fails quietly, and the page asks.

const CACHE = 'h5p-play-kept-files-v1'
const SWITCH = 'h5p-play-keep-files'
/** How many days a file is kept since a card last used it. */
export const KEPT_DAYS = 30
/** The most bytes kept in all: the files used longest ago go first. */
const MOST = 500_000_000
const DAY = 86_400_000
/** How much of a file is read at once for its hash: a large video is not read whole for it. */
const PART = 8_000_000

/** The person's tick where the browser could not remember it: it holds for this page. */
let ticked: boolean | undefined
/** How often the copy was dropped: a keep begun before a drop has kept nothing. */
let forgets = 0

/** Whether the browser has a Cache and lets this page have none of it, as it may a page in a frame. */
let refused = false

/** Asks the browser for its Cache, and writes nothing. Whether it gives one: where not, no tick is offered. */
export async function askCopy(): Promise<boolean> {
  try {
    await caches.has(CACHE)
  } catch {
    refused = true
  }
  return !refused
}

/** Whether files are kept here: where the browser gives this page a Cache, until the person unticks it. */
export function keeps(): boolean {
  try {
    return !refused && 'caches' in globalThis && (ticked ?? localStorage.getItem(SWITCH) !== 'no')
  } catch {
    return false
  }
}

/** Whether there is anywhere to keep them, so that the tick is offered. */
export const canKeep = (): boolean => {
  try {
    return !refused && 'caches' in globalThis && localStorage.length >= 0
  } catch {
    return false
  }
}

/** The person's tick: off is remembered, on is how it starts. */
export function setKeeps(on: boolean): void {
  try {
    if (on) localStorage.removeItem(SWITCH)
    else localStorage.setItem(SWITCH, 'no')
    ticked = undefined
  } catch {
    ticked = on
  }
}

// An entry's address, never fetched. `file`: the bytes; `used`: when a card last used them; `built`: a source's
// files, by its key; `name`: the file last given under a name; `package`: the one last opened, by its fingerprint.
type Kind = 'file' | 'used' | 'built' | 'name' | 'package'
const at = (kind: Kind, key: string): string => new URL(`kept/${kind}/${encodeURIComponent(key)}`, location.href).href
const kindAt = (address: string): { kind: string, key: string } => {
  const [, kind = '', key = ''] = /\/kept\/([a-z]+)\/([^/]*)$/.exec(address) ?? []
  return { kind, key: decodeURIComponent(key) }
}

const hex = (hash: ArrayBuffer): string => [...new Uint8Array(hash).subarray(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('')

/** A key for a source: the same text, the same key. */
export async function keyOf(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

/** What each file read from here is: one a card uses again is not read again for it. */
const known = new WeakMap<File, string>()

/** What a file is: its name and its bytes, as a hash of its parts' hashes. Two of one name, size and date are two. */
async function idOf(file: File): Promise<string> {
  const before = known.get(file)
  if (before) return before
  const hashes = new Uint8Array(Math.ceil(file.size / PART) * 32)
  for (let part = 0; part * PART < file.size; part++) {
    hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.slice(part * PART, (part + 1) * PART).arrayBuffer())), part * 32)
  }
  const id = `${hex(await crypto.subtle.digest('SHA-256', hashes))}|${file.size}|${file.name}`
  known.set(file, id)
  return id
}

const word = (text: string): Response => new Response(text, { headers: { 'x-kept': String(Date.now()) } })

/** What an entry says, where it was written within `KEPT_DAYS`: one older is as none. */
async function said(cache: Cache, kind: Kind, key: string): Promise<string | undefined> {
  const response = await cache.match(at(kind, key))
  if (!response || Date.now() - (Number(response.headers.get('x-kept')) || 0) > KEPT_DAYS * DAY) return undefined
  return response.text()
}

/** What takes one write back. */
type Undo = () => Promise<unknown>

/** A file's bytes, written once: a card that uses it again writes only when. `undo`: what takes back a file that was not here before. */
async function put(cache: Cache, file: File, undo: Undo[]): Promise<string> {
  const id = await idOf(file)
  if (!await cache.match(at('file', id))) {
    undo.push(() => cache.delete(at('file', id)), () => cache.delete(at('used', id)))
    await cache.put(at('file', id), new Response(file, { headers: { 'content-type': file.type || 'application/octet-stream', 'x-name': encodeURIComponent(file.name), 'x-size': String(file.size), 'x-modified': String(file.lastModified) } }))
  }
  await cache.put(at('used', id), word(String(Date.now())))
  return id
}

/** The file of that id, where a card used it within `KEPT_DAYS`. */
async function get(cache: Cache, id: string | undefined): Promise<File | null> {
  const response = id ? await cache.match(at('file', id)) : undefined
  if (!id || !response || await said(cache, 'used', id) === undefined) return null
  const name = decodeURIComponent(response.headers.get('x-name') ?? '')
  const file = new File([await response.blob()], name, { type: response.headers.get('content-type') ?? '', lastModified: Number(response.headers.get('x-modified')) || 0 })
  known.set(file, id)
  return file
}

/** Drops what no card used for `KEPT_DAYS`, then the files used longest ago while more than `MOST` is kept. */
async function trim(cache: Cache): Promise<void> {
  const now = Date.now()
  const files: { id: string, size: number, used: number }[] = []
  for (const request of await cache.keys()) {
    const { kind, key } = kindAt(request.url)
    const response = await cache.match(request)
    if (!response) continue
    if (kind === 'file') {
      const used = Number(await (await cache.match(at('used', key)))?.text()) || 0
      files.push({ id: key, size: Number(response.headers.get('x-size')) || 0, used })
    } else if (kind !== 'used' && now - (Number(response.headers.get('x-kept')) || 0) > KEPT_DAYS * DAY) await cache.delete(request)
  }
  files.sort((one, other) => one.used - other.used)
  let total = files.reduce((sum, file) => sum + file.size, 0)
  for (const file of files) {
    if (now - file.used <= KEPT_DAYS * DAY && total <= MOST) continue
    await cache.delete(at('file', file.id))
    await cache.delete(at('used', file.id))
    total -= file.size
  }
}

/** Writes a reference, and gives what takes it back: to what it said before, where that is not forgotten since.
 * One that says another thing by then is another keep's, or was never written, and is left. */
async function refer(cache: Cache, address: string, text: string, holds: () => boolean): Promise<Undo> {
  const before = await cache.match(address)
  await cache.put(address, word(text))
  return async () => {
    if (await (await cache.match(address))?.text() !== text) return
    await (before && holds() ? cache.put(address, before) : cache.delete(address))
  }
}

/** What `read` finds in the copy, with what is past its days dropped first: a card that only reads holds it to them
 * too. `none` where it cannot be read, or the person unticked or forgot meanwhile: a file read before is not given after. */
async function look<T>(none: T, read: (cache: Cache) => Promise<T>): Promise<T> {
  if (!keeps()) return none
  const turn = forgets
  try {
    const cache = await caches.open(CACHE)
    await trim(cache)
    const found = await read(cache)
    return keeps() && turn === forgets ? found : none
  } catch {
    return none
  }
}

/** Runs one keep at a time in all the cards that share the copy: one taken back would drop a file another has just
 * found or written. A browser with no locks runs it at once, and the worst is a file asked for again. */
const alone = (run: () => Promise<boolean>): Promise<boolean> =>
  navigator.locks ? navigator.locks.request(CACHE, run).then((kept) => kept, () => false) : run()

/** One keep: the files' bytes, then what `refs` says of their ids. All of it or none: where the person unticked
 * or forgot meanwhile, or the browser had no room, what it wrote is taken back. Whether it is kept. */
async function keep(files: File[], refs: (ids: string[]) => [kind: Kind, key: string, text: string][]): Promise<boolean> {
  // More than is kept in all: none of it is written, since the trim would drop it at once.
  if (!keeps() || !files.length || files.reduce((sum, file) => sum + file.size, 0) > MOST) return false
  const turn = forgets
  return alone(() => keepNow(files, refs, turn))
}

/** The keep itself. `turn`: the count of forgets as it was asked for. */
async function keepNow(files: File[], refs: (ids: string[]) => [kind: Kind, key: string, text: string][], turn: number): Promise<boolean> {
  const still = (): boolean => keeps() && turn === forgets
  let cache: Cache | undefined
  const undo: Undo[] = []
  try {
    cache = await caches.open(CACHE)
    const ids: string[] = []
    for (const file of files) if (still()) ids.push(await put(cache, file, undo))
    for (const [kind, key, text] of still() ? refs(ids) : []) undo.push(await refer(cache, at(kind, key), text, () => turn === forgets))
    if (still()) {
      await trim(cache)
      // Asked of the copy as it is now: one dropped meanwhile, in this card or another, holds none of this.
      const now = await caches.open(CACHE)
      const here = await Promise.all(ids.map((id) => now.match(at('file', id))))
      if (still() && here.every(Boolean)) return true
    }
  } catch { /* no room, or no Cache after all: taken back below */ }
  // The files' bytes go first, so there is room to write again what was here; one that fails does not stop the rest.
  for (const each of undo) await each().catch(() => {})
  // What stays is held to the most that is kept, which a write that failed half way may have passed.
  if (cache && turn === forgets) await trim(cache).catch(() => {})
  return false
}

/** Keeps the files a source was built with, by the path it names each: found again for that source, and each under its name for another. Whether they are kept. */
export function keepBuilt(key: string, files: Record<string, File>, nameOf: (path: string) => string): Promise<boolean> {
  const paths = Object.keys(files)
  return keep(paths.map((path) => files[path]!), (ids) => [
    ...paths.map((path, index): [Kind, string, string] => ['name', nameOf(path), ids[index]!]),
    ['built', key, JSON.stringify(Object.fromEntries(paths.map((path, index) => [path, ids[index]])))]
  ])
}

/** The files of those ids, by path, that are still here. */
async function filesAt(cache: Cache, paths: string[], idAt: (path: string) => Promise<string | undefined>): Promise<Record<string, File>> {
  const found: Record<string, File> = {}
  for (const path of paths) {
    const file = await get(cache, await idAt(path))
    if (file) found[path] = file
  }
  return found
}

/** The files this very source was built with before, for the paths asked, where they are still here. */
export const keptFor = (key: string, paths: string[]): Promise<Record<string, File>> => look({}, async (cache) => {
  const ids = JSON.parse(await said(cache, 'built', key) ?? '{}') as Record<string, unknown>
  return filesAt(cache, paths, async (path) => typeof ids[path] === 'string' ? ids[path] : undefined)
})

/** The file last kept under the name each path has, whatever source it was given for. */
export const keptNamed = (paths: string[], nameOf: (path: string) => string): Promise<Record<string, File>> =>
  look({}, (cache) => filesAt(cache, paths, (path) => said(cache, 'name', nameOf(path))))

/** Keeps a package the person opened, by the fingerprint of its text, which a later card's changes name. */
export const keepPackage = (mark: string, file: File): Promise<boolean> => keep([file], ([id]) => [['package', mark, id!]])

/** The package last opened with that fingerprint, where it is still here. */
export const keptPackage = (mark: string): Promise<File | null> => look<File | null>(null, async (cache) => get(cache, await said(cache, 'package', mark)))

/** Drops every file kept here. Whether it is done. */
export async function forgetKept(): Promise<boolean> {
  forgets++
  try {
    await caches.delete(CACHE)
    return true
  } catch {
    return false
  }
}
