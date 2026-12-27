// The person's own files, kept in this browser between cards (#454). Each card is a page of its
// own and remembers nothing, so without a copy every card asks for the same file again. The copy is
// in this origin's Cache, which no server reads. A framed page has one per site on top of it, and a
// browser may give it none or drop it: every way in here fails quietly, and the page asks as before.

const CACHE = 'h5p-play-kept-files-v1'
const SWITCH = 'h5p-play-keep-files'
/** How many days a file is kept since a card last used it. */
export const KEPT_DAYS = 30
/** The most bytes kept in all: the files used longest ago go first. */
const MOST = 500_000_000
const DAY = 86_400_000

/** Whether files are kept here: where the browser gives this page a Cache, until the person unticks it. */
export function keeps(): boolean {
  try {
    return 'caches' in globalThis && localStorage.getItem(SWITCH) !== 'no'
  } catch {
    return false
  }
}

/** Whether there is anywhere to keep them, so that the tick is offered. */
export const canKeep = (): boolean => {
  try {
    return 'caches' in globalThis && localStorage.length >= 0
  } catch {
    return false
  }
}

/** The person's tick: off is remembered, on is how it starts. */
export function setKeeps(on: boolean): void {
  try {
    if (on) localStorage.removeItem(SWITCH)
    else localStorage.setItem(SWITCH, 'no')
  } catch { /* nowhere to remember it: it is asked again */ }
}

// An entry's address: this origin's, and never fetched. `file`: the bytes, by what the file is;
// `used`: when a card last used them; `built`: the files a source was built with, by its key;
// `name`: the file last given under a name; `package`: the one last opened with a fingerprint.
type Kind = 'file' | 'used' | 'built' | 'name' | 'package'
const at = (kind: Kind, key: string): string => new URL(`kept/${kind}/${encodeURIComponent(key)}`, location.href).href
const kindAt = (address: string): { kind: string, key: string } => {
  const [, kind = '', key = ''] = /\/kept\/([a-z]+)\/([^/]*)$/.exec(address) ?? []
  return { kind, key: decodeURIComponent(key) }
}

/** What a file is, without reading it: its name, its size and when it was last changed. */
const idOf = (file: File): string => `${file.name}|${file.size}|${file.lastModified}`

const word = (text: string): Response => new Response(text, { headers: { 'x-kept': String(Date.now()) } })

/** A key for a source: the same text, the same key. */
export async function keyOf(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(hash).subarray(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** A file's bytes, written once: a card that uses it again writes only when. */
async function put(cache: Cache, file: File): Promise<string> {
  const id = idOf(file)
  if (!await cache.match(at('file', id))) {
    await cache.put(at('file', id), new Response(file, { headers: { 'content-type': file.type || 'application/octet-stream', 'x-name': encodeURIComponent(file.name), 'x-size': String(file.size), 'x-modified': String(file.lastModified) } }))
  }
  await cache.put(at('used', id), word(String(Date.now())))
  return id
}

async function get(cache: Cache, id: string | undefined): Promise<File | null> {
  const response = id ? await cache.match(at('file', id)) : undefined
  if (!response) return null
  const name = decodeURIComponent(response.headers.get('x-name') ?? '')
  return new File([await response.blob()], name, { type: response.headers.get('content-type') ?? '', lastModified: Number(response.headers.get('x-modified')) || 0 })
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

/** Keeps the files a source was built with, by the path it names each: found again for that source, and each under its name for another. Whether they are kept. */
export async function keepBuilt(key: string, files: Record<string, File>, nameOf: (path: string) => string): Promise<boolean> {
  if (!keeps() || !Object.keys(files).length) return false
  try {
    const cache = await caches.open(CACHE)
    const ids: Record<string, string> = {}
    for (const [path, file] of Object.entries(files)) {
      ids[path] = await put(cache, file)
      await cache.put(at('name', nameOf(path)), word(ids[path]))
    }
    await cache.put(at('built', key), word(JSON.stringify(ids)))
    await trim(cache)
    // A file heavier than all that is kept went with the trim: said as not kept.
    return Boolean(await cache.match(at('file', Object.values(ids)[0]!)))
  } catch {
    return false
  }
}

/** The files this very source was built with before, for the paths asked, where they are still here. */
export async function keptFor(key: string, paths: string[]): Promise<Record<string, File>> {
  const found: Record<string, File> = {}
  if (!keeps()) return found
  try {
    const cache = await caches.open(CACHE)
    const ids = JSON.parse(await (await cache.match(at('built', key)))?.text() ?? '{}') as Record<string, unknown>
    for (const path of paths) {
      const file = await get(cache, typeof ids[path] === 'string' ? ids[path] : undefined)
      if (file) found[path] = file
    }
  } catch { /* none */ }
  return found
}

/** The file last kept under the name each path has, whatever source it was given for. */
export async function keptNamed(paths: string[], nameOf: (path: string) => string): Promise<Record<string, File>> {
  const found: Record<string, File> = {}
  if (!keeps()) return found
  try {
    const cache = await caches.open(CACHE)
    for (const path of paths) {
      const file = await get(cache, await (await cache.match(at('name', nameOf(path))))?.text())
      if (file) found[path] = file
    }
  } catch { /* none */ }
  return found
}

/** Keeps a package the person opened, by the fingerprint of its text, which a later card's changes name. */
export async function keepPackage(mark: string, file: File): Promise<boolean> {
  if (!keeps()) return false
  try {
    const cache = await caches.open(CACHE)
    const id = await put(cache, file)
    await cache.put(at('package', mark), word(id))
    await trim(cache)
    return Boolean(await cache.match(at('file', id)))
  } catch {
    return false
  }
}

/** The package last opened with that fingerprint, where it is still here. */
export async function keptPackage(mark: string): Promise<File | null> {
  if (!keeps()) return null
  try {
    const cache = await caches.open(CACHE)
    return await get(cache, await (await cache.match(at('package', mark)))?.text())
  } catch {
    return null
  }
}

/** Drops every file kept here. Whether it is done. */
export async function forgetKept(): Promise<boolean> {
  try {
    await caches.delete(CACHE)
    return true
  } catch {
    return false
  }
}
