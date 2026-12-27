// What the play page does with a source before h5p-author sees it, with no DOM: the source a link
// carries, the files it names, and a link back (design/mcp.md, *The play page*).

import { videoHost } from '@missing-elements/h5p-author/core'
import { PARSED_MAX_SIZE } from '@missing-elements/h5p-offline-player/plan'
import { jsonProblem, unfence } from './json-scan'
import { FOLDER, MOST_FOLDERS } from './libraries'

/** A problem or a note, as h5p-author reports them; `at` is an offset where the text is not JSON. */
export interface Problem {
  path: string
  message: string
  at?: number
}

/**
 * The source in a fragment's `#source=`, as base64url (UTF-8 or raw deflate) or as JSON written into
 * the link; `null` for none, and throws for something else, or one over the player's JSON limit.
 */
export async function sourceFromFragment(hash: string): Promise<string | null> {
  const fragment = hash.replace(/^#/, '')
  const readable = /(?:^|&)source=(?=\{|%7B)/i.exec(fragment)
  if (readable) {
    const text = percentDecoded(fragment.slice(readable.index + readable[0].length))
    // In UTF-8 bytes, as the player counts a file: text in other scripts is up to three times its length.
    if (new TextEncoder().encode(text).length > PARSED_MAX_SIZE) throw tooLarge()
    if (isJson(text)) return text
    // A link set in a sentence may end in what follows it, as `}.`: the JSON is up to its last brace.
    const upToBrace = text.slice(0, text.lastIndexOf('}') + 1)
    if (isJson(upToBrace)) return upToBrace
    const closed = withClosers(text)
    return closed !== null && isJson(closed) ? closed : text
  }
  const value = new URLSearchParams(fragment).get('source')
  if (!value) return null
  // URLSearchParams reads a "+" as a space: in base64 that space was a "+" (#130).
  const base64 = value.replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '')
  // Four characters are three bytes: refused before it is decoded, which holds it several times over.
  if (base64.length > Math.ceil(PARSED_MAX_SIZE / 3) * 4) throw tooLarge()
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = Uint8Array.from(atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4)), (char) => char.charCodeAt(0))
  } catch {
    throw new Error('The link’s #source= is not base64url')
  }
  if (bytes.length > PARSED_MAX_SIZE) throw tooLarge()
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes)
  if (isJson(text)) return text
  let inflated: string | null | undefined
  try {
    inflated = await textUpTo(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')), PARSED_MAX_SIZE)
  } catch {
    // Not deflate either; said below.
  }
  if (inflated === null) throw tooLarge()
  if (inflated !== undefined && isJson(inflated)) return inflated
  throw new Error('The link’s #source= is neither JSON nor deflated JSON in base64url')
}

/**
 * The changes h5p_edit's card put in the address, `#package&changes=`, base64url of their JSON,
 * raw-deflated where that was shorter: the list, or null where there is none or it cannot be read.
 */
export async function changesFromFragment(hash: string): Promise<unknown[] | null> {
  const value = new URLSearchParams(hash.replace(/^#/, '')).get('changes')
  if (!value) return null
  const base64 = value.replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '')
  if (base64.length > Math.ceil(PARSED_MAX_SIZE / 3) * 4) return null
  try {
    const bytes = Uint8Array.from(atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4)), (char) => char.charCodeAt(0))
    if (bytes.length > PARSED_MAX_SIZE) return null
    // A list, where a source is an object: plain JSON starts with its bracket, and deflate seldom does.
    const plain = new TextDecoder().decode(bytes)
    const text = /^\s*\[/.test(plain) ? plain : await textUpTo(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')), PARSED_MAX_SIZE)
    const list: unknown = text === null ? null : JSON.parse(text)
    return Array.isArray(list) ? list : null
  } catch {
    return null
  }
}

const tooLarge = (): Error => new Error(`The link’s #source= is a source of more than ${PARSED_MAX_SIZE} bytes, the most the page reads`)

/** A stream's text, or `null` once it holds more than `limit` bytes, read no further: a link's
 * length does not bound what it inflates to, and a few kB inflate to gigabytes (#382). */
async function textUpTo(stream: ReadableStream<Uint8Array<ArrayBuffer>>, limit: number): Promise<string | null> {
  const reader = stream.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return new Blob(chunks).text()
    size += value.length
    if (size > limit) {
      void reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
}

/** The JSON with up to three braces or brackets left open at its end closed, or `null`: a model
 * writing one line loses count of its closers (h5p-toolkit#206). */
function withClosers(text: string): string | null {
  const open: string[] = []
  let inString = false
  let escaped = false
  for (const char of text) {
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
    } else if (char === '"') inString = true
    else if (char === '{') open.push('}')
    else if (char === '[') open.push(']')
    else if (char === '}' || char === ']') {
      if (open.pop() !== char) return null
    }
  }
  if (inString || !open.length || open.length > 3) return null
  return text.trimEnd() + open.reverse().join('')
}

/** Percent-decodes JSON a model wrote into a link: each run of escapes where it is UTF-8, kept as
 * written where not, since the browser escapes some characters itself and the model a few more. */
function percentDecoded(text: string): string {
  return text.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run)
    } catch {
      return run
    }
  })
}

function isJson(text: string): boolean {
  if (!/^\s*\{/.test(text)) return false
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/** A text as base64url, and back; `null` for what is not one. */
const toBase64Url = (text: string): string => {
  let binary = ''
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const fromBase64Url = (value: string): string | null => {
  try {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
    return new TextDecoder().decode(Uint8Array.from(atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4)), (char) => char.charCodeAt(0)))
  } catch {
    return null
  }
}

/** What a link carries beside its source for a tab that saves the package: `&links=`, `&save=1` and, for the one
 * without its libraries, `&bare=1`. `rest` is the fragment without them, so no file's address stays in the history. */
export function linksFromFragment(hash: string): { links: Record<string, unknown>, save: boolean, bare: boolean, rest: string } {
  const fragment = hash.replace(/^#/, '')
  const none = { links: {}, save: false, bare: false, rest: hash }
  if (/(?:^|&)source=(?=\{|%7B)/i.test(fragment)) return none
  const params = new URLSearchParams(fragment)
  if (!params.has('links') && !params.has('save')) return none
  let links: Record<string, unknown> = {}
  try {
    const given: unknown = JSON.parse(fromBase64Url(params.get('links') ?? '') ?? '')
    if (given && typeof given === 'object' && !Array.isArray(given)) links = given as Record<string, unknown>
  } catch {
    // Not addresses: none.
  }
  const rest = fragment.split('&').filter((part) => !/^(links|save|bare)(=|$)/.test(part)).join('&')
  const save = params.get('save') === '1'
  return { links, save, bare: save && params.get('bare') === '1', rest: rest ? `#${rest}` : '' }
}

/**
 * The libraries a card says it was made with, as its `&libraries=` or its message gives them: their
 * folders, `before` for a card made before cards said, `null` for nothing or nothing that holds.
 */
export function librariesFrom(given: unknown): string[] | 'before' | null {
  if (given === 'before') return 'before'
  const folders = typeof given === 'string' ? given.split(',') : given
  if (!Array.isArray(folders) || !folders.length || folders.length > MOST_FOLDERS) return null
  return folders.every((folder) => typeof folder === 'string' && FOLDER.test(folder)) ? folders as string[] : null
}

/** The folders a source's `builtWith` names, as a build writes it: a list, the type first, or the
 * type alone, as author 1.4.3 and earlier wrote it. None led by another type: the type changed by hand. */
export function librariesOfSource(source: unknown): string[] | null {
  const { builtWith: named, type } = (source ?? {}) as { builtWith?: unknown, type?: unknown }
  const list = typeof named === 'string' ? [named] : named
  if (!Array.isArray(list) || typeof list[0] !== 'string' || typeof type !== 'string' || list[0].split(' ')[0] !== type.trim().split(/\s+/)[0]) return null
  const folders = librariesFrom(list.map((name) => (typeof name === 'string' ? name.replace(/ (\d+\.\d+)$/, '-$1') : '')))
  return folders === 'before' ? null : folders
}

/** A link's `&libraries=`, as `librariesFrom` reads it; none beside a source written as JSON. */
export function librariesFromFragment(hash: string): string[] | 'before' | null {
  const fragment = hash.replace(/^#/, '')
  if (/(?:^|&)source=(?=\{|%7B)/i.test(fragment)) return null
  return librariesFrom(new URLSearchParams(fragment).get('libraries'))
}

/** A fragment with addresses beside it, and the wish to save unless `save` is false: with `bare`, without its libraries. */
export const fragmentWithLinks = (fragment: string, links: Record<string, string>, save = true, bare = false): string => `${fragment}&links=${toBase64Url(JSON.stringify(links))}${save ? `&save=1${bare ? '&bare=1' : ''}` : ''}`

/** The source as a link carries it, on one line and out of a code fence; `''` for no text, `null`
 * for what is not a JSON object. One source has one of these, whatever its layout. */
export function compactSource(text: string): string | null {
  if (!text.trim()) return ''
  const json = unfence(text).text
  return isJson(json) ? JSON.stringify(JSON.parse(json)) : null
}

/** `#source=` and the source's JSON, as UTF-8 or raw deflate, whichever is shorter: the way back
 * from `sourceFromFragment`. Takes what `compactSource` gives. */
export async function fragmentFromSource(compact: string): Promise<string> {
  let bytes: Uint8Array<ArrayBuffer> = new TextEncoder().encode(compact)
  if (bytes.length) {
    try {
      const deflated = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))
      const smaller = new Uint8Array(await new Response(deflated).arrayBuffer())
      if (smaller.length < bytes.length) bytes = smaller
    } catch {
      // Nothing here compresses: the JSON as it is.
    }
  }
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `#source=${btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
}

/** Reads the text as a source, or says where it is not JSON, as a problem the chat can fix. */
export function parseSource(text: string): { source: unknown } | { problem: Problem } {
  if (!text.trim()) return { problem: { path: 'source', message: 'is empty: paste the JSON the chat wrote' } }
  const problem = jsonProblem(text)
  if (problem) return { problem: { path: 'source', message: `is not valid JSON ${problem.message}`, at: problem.at } }
  // A chat often hands the source inside a Markdown code fence; take what is inside it.
  return { source: JSON.parse(unfence(text).text) }
}

/** Whether a file's `path` is a web address, which the build fetches itself, rather than a file to choose. */
const isAddress = (path: string): boolean => /^(?:https?|data):/i.test(path.trim())

/** The files a source names by name rather than by web address, every `{ "path": … }`, in order. */
export function namedFiles(source: unknown): string[] {
  const found = new Set<string>()
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk)
    else if (value && typeof value === 'object') {
      const path = (value as { path?: unknown }).path
      if (typeof path === 'string' && path.trim() && !isAddress(path)) found.add(path)
      Object.values(value).forEach(walk)
    }
  }
  walk(source)
  return [...found]
}

/** A content type that shows a page in a frame, whose `source` is that frame's address: its name as a build
 * takes one, spaces around it, and as saved content writes one, its version after a space or a hyphen. */
const FRAMES = /^\s*H5P\.IFrameEmbed(?:[\s-]|$)/

/**
 * The hosts a source's or a package's videos play from, by name: each file's address H5P.Video plays
 * from one and each frame on one, `read` as its type reads it. No call of its own: content nests deep.
 */
export function videoHosts(value: unknown, read: (text: string) => string = (text) => text): string[] {
  const hosts = new Set<string>()
  const add = (host: string | undefined): void => { if (host) hosts.add(host) }
  const left: unknown[] = [value]
  while (left.length) {
    const next = left.pop()
    if (!next || typeof next !== 'object') continue
    const { path, library, type, params } = next as Record<string, unknown>
    if (typeof path === 'string') add(videoHost(path.trim()))
    // A source names its own type by `type`, and each part's by `library`, as saved content does.
    const frames = [library, type].some((name) => typeof name === 'string' && FRAMES.test(name))
    const framed = frames ? (params as { source?: unknown } | null)?.source : undefined
    if (typeof framed === 'string') add(videoHost(read(framed).trim(), true))
    for (const each of Object.values(next)) left.push(each)
  }
  return [...hosts].sort()
}

/** What a person is told of those hosts, by name: before anything is asked of them, and of the choice to always load them. */
export function beforeHosts(hosts: string[]): { named: string, heading: string, learns: string, always: string, kept: string, asks: string } {
  const named = hosts.length > 1 ? `${hosts.slice(0, -1).join(', ')} and ${hosts.at(-1)}` : hosts[0] ?? ''
  const theirs = hosts.length > 1 ? 'their own sites' : 'its own site'
  return {
    named,
    heading: `This activity plays video from ${named}`,
    learns: `${named} will see your IP address and may set cookies, as when you watch a video on ${theirs}.`,
    always: `Always load videos from ${named} in this browser`,
    kept: `Videos from ${named} load without asking in this browser.`,
    asks: `You will be asked before the next video from ${named} loads.`
  }
}

/** The hosts a browser kept as always loaded, from what it stored: names alone, and none from anything else. */
export function hostsKept(stored: string | null): string[] {
  try {
    const list: unknown = JSON.parse(stored ?? '[]')
    return Array.isArray(list) ? [...new Set(list.filter((each): each is string => typeof each === 'string' && each !== '' && each.length <= 300))].slice(0, 100) : []
  } catch {
    return []
  }
}

/** A path's last part, which is what a file chosen from a computer is called. */
export const baseName = (path: string): string => path.slice(path.replace(/\\/g, '/').lastIndexOf('/') + 1)

/** A file's kind, by the ending of its name. */
export const kindOf = (name: string): string => name.slice(name.lastIndexOf('.') + 1).toLowerCase()

/** Whether two names are of files of one kind: the same ending, a `.jpeg` being a `.jpg`. */
export const sameKind = (one: string, other: string): boolean => kindOf(one).replace(/^jpeg$/, 'jpg') === kindOf(other).replace(/^jpeg$/, 'jpg')

/** Each path matched to a thing given under a name: by name, then the one left of a kind to the one
 * path of that kind left, since a chat and a camera name a file their own ways. */
export function matchNamed<T>(paths: string[], given: (readonly [name: string, thing: T])[]): { matched: Record<string, T>, missing: string[], unused: T[] } {
  const byName = new Map(given)
  const matched: Record<string, T> = {}
  const unnamed: string[] = []
  const taken = new Set<string>()
  for (const path of paths) {
    const name = baseName(path)
    if (byName.has(name)) {
      matched[path] = byName.get(name)!
      taken.add(name)
    } else unnamed.push(path)
  }
  const left = [...byName.keys()].filter((name) => !taken.has(name))
  const missing: string[] = []
  for (const path of unnamed) {
    const fits = left.filter((name) => sameKind(name, path) && !taken.has(name))
    const [name] = fits
    if (name !== undefined && fits.length === 1 && unnamed.filter((other) => sameKind(other, path)).length === 1) {
      matched[path] = byName.get(name)!
      taken.add(name)
    } else missing.push(path)
  }
  return { matched, missing, unused: [...byName].filter(([name]) => !taken.has(name)).map(([, thing]) => thing) }
}

/** The files to build with, keyed by the path as the source writes it: `matchNamed`, of the chosen files. */
export function matchFiles(paths: string[], chosen: File[]): { files: Record<string, File>, missing: string[], unused: File[] } {
  const { matched, missing, unused } = matchNamed(paths, chosen.map((file) => [file.name, file] as const))
  return { files: matched, missing, unused }
}

/** A file name from the title: its letters, marks and digits in any script, hyphened, at most 60,
 * so "Die größten Ereignisse" is `die-größten-ereignisse.h5p`. */
export function packageName(title: unknown): string {
  const words = String(title ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  const short = Array.from(words).slice(0, 60).join('').replace(/-+$/, '')
  return `${short || 'activity'}.h5p`
}

/** The name a package is saved under without its libraries, so that the two are told apart in a folder. */
export const bareName = (name: string): string => `${name.replace(/\.h5p$/i, '')}-without-libraries.h5p`

/** A size in kilobytes below a megabyte, in megabytes above. */
export const sized = (bytes: number): string => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} kB` : `${(bytes / 1_000_000).toFixed(1)} MB`)
