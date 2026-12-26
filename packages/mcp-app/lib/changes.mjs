/**
 * The changes a chat asks for in a person's .h5p (h5p_edit), checked for their form by the server and
 * applied in the browser to `h5p.json` and `content/content.json`, seen as `{ h5p, content }`: design/mcp.md.
 *
 * @typedef {{ manifest: Record<string, unknown>, content: Record<string, unknown> }} Saved
 * @typedef {string | number} Key a field's name, or a place in a list; `-` past a list's end
 * @typedef {{ op: 'replace', path?: string, old?: string, new: string, all?: boolean }
 *   | { op: 'set', path: string, value: unknown }
 *   | { op: 'add', path: string, value: unknown }
 *   | { op: 'remove', path: string }} Change
 * @typedef {{ path: string, message: string }} Problem
 * @typedef {Parameters<typeof loadLibraries>[0]} Libraries the pack a check loads libraries from
 * @typedef {{ holder: Record<string, unknown> | unknown[], key: Key, path: string, keys: Key[] }} Place its path as `asGiven` writes it, with that path's keys
 */

import { brokenLines, checkContent, escapedBreaks, librariesIn, loadLibraries } from '@missing-elements/h5p-author/core'

/** Changes in one call: each call carries every change for the file, so a long session adds up. */
export const CHANGES_MOST = 200

/** The changes of one call written out, at most: the card reads the chat a file of 60,000 characters. */
export const CHANGES_SIZE = 256 * 1024

/** How deep a change's value nests, at most: an H5P content nests far less. */
const DEPTH_MOST = 32

/**
 * How far the changes found by their words may walk the file's texts in a call, in characters, each text
 * counted 100 more: each walks every text, so a short file takes every change, and a long one fewer.
 */
const WALKED_MOST = 32 * 1024 * 1024

/**
 * How many changes found by their words alone, each of a text's whole words, make a list a rewrite of the
 * file's texts, as a translation is: with fewer, a word is renamed, and what that alters in part was asked for.
 */
const WHOLE_LEAST = 5

/** The texts changed in part said in one call, as many as the card lists: the rest are counted. */
const IN_PART_MOST = 15

/** How much longer a change makes the file's texts, at most: a replace in every text multiplies what it puts. */
const TEXT_MOST = 1048576

/** A path longer than any an H5P content nests to. */
const PATH_MOST = 1000

/** The fields of `h5p.json` a source writes at its top, which a path may name without `h5p.`. */
const OWN = new Set(['title', 'language', 'license', 'licenseVersion', 'authors', 'source', 'yearFrom', 'yearTo', 'changes', 'authorComments', 'defaultLanguage', 'extraTitle'])

/** The fields of h5p.json a chat is shown: what names the activity and its licence, not its people, notes or libraries. */
const SHOWN = new Set(['title', 'mainLibrary', 'language', 'defaultLanguage', 'license', 'licenseVersion', 'licenseExtras', 'yearFrom', 'yearTo', 'extraTitle'])

/** Keys no person reads and no change needs, left out of what a chat is shown and kept in the file. */
const UNSHOWN = new Set(['subContentId', 'copyright', 'mime', 'mimeType'])

/** Keys that name what H5P runs and finds, not what a person reads: a text found by its words is never one. */
const WIRING = new Set(['library', 'path', 'mime', 'mimeType', 'subContentId', 'machineName', 'contentType'])

/** Keys no path takes: on a plain object they reach its prototype, not a field. */
const BARRED = new Set(['__proto__', 'constructor', 'prototype'])

const OPS = new Set(['replace', 'set', 'add', 'remove'])

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/** A text quoted in a message, cut short where long: a failed change is said, not echoed whole. @param {string} text */
const quote = (text) => JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}…` : text)

/**
 * A path as its keys, the first `h5p` or `content`: `content.a[19].label`, a JSON Pointer, a check's
 * `params.…`, or a field of `h5p.json` alone, as `title`. Null for one that names neither file, or a prototype's key.
 * @param {unknown} path
 * @returns {Key[] | null}
 */
export function pathOf(path) {
  if (typeof path !== 'string' || !path.trim() || path.length > PATH_MOST) return null
  /** @type {Key[]} */
  let keys = []
  const text = path.trim()
  if (text.startsWith('/')) {
    // A place in a list as a number; one with a leading zero is a field's name, as a pointer has it.
    keys = text.slice(1).split('/').map((key) => /^(?:0|[1-9]\d*)$/.test(key) ? Number(key) : key.replace(/~1/g, '/').replace(/~0/g, '~'))
  } else {
    const token = /(?:^|\.)([^.[\]]+)|\[(\d+|-)\]|\[(["'])(.*?)\3\]/gy
    let at = 0
    for (let match = token.exec(text); match; match = token.exec(text)) {
      keys.push(match[1] ?? (match[2] === undefined ? match[4] : match[2] === '-' ? '-' : Number(match[2])))
      at = token.lastIndex
    }
    if (at !== text.length) return null
  }
  if (keys.some((key) => typeof key === 'string' && BARRED.has(key))) return null
  const [first, ...rest] = keys
  // `h5p.json.title` as the file's name and a field, not a field `json`.
  const inFile = rest[0] === 'json' ? rest.slice(1) : rest
  if (first === 'h5p' || first === 'h5p.json') return ['h5p', ...(first === 'h5p' ? inFile : rest)]
  if (first === 'content' || first === 'content.json' || first === 'params') return ['content', ...(first === 'content' ? inFile : rest)]
  if (typeof first === 'string' && OWN.has(first)) return ['h5p', first, ...rest]
  return null
}

/**
 * A path written back as the chat reads it, `content.a.b[3].c`, and as `pathOf` reads it again: a name a
 * dot path cannot hold in brackets, and one with a quote, which brackets cannot hold, as a JSON Pointer.
 * @param {Key[]} keys
 */
export const pathText = (keys) => keys.some((key) => typeof key === 'string' && /["']/.test(key))
  ? keys.map((key) => `/${String(key).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('')
  : keys.map((key, i) => typeof key === 'number' || key === '-'
    ? `[${key}]`
    : !key || /[.[\]]/.test(key) ? `["${key}"]` : i ? `.${key}` : key).join('')

/**
 * A check's path, `params.…` of the content as saved, as the document's: `content.…`; a field of
 * the source's top as `h5p.json`'s.
 * @param {string} path
 */
export const documentPath = (path) => {
  const keys = pathOf(path)
  return keys ? pathText(keys) : path
}

/**
 * What is wrong with a value's nesting, walked without recursion, as a value from a hostile call
 * may nest deeper than a stack: too deep, or a key that reaches a prototype. Empty where nothing is.
 * @param {unknown} value
 * @param {number} most
 */
function tooDeep(value, most) {
  /** @type {[unknown, number][]} */
  const left = [[value, 0]]
  while (left.length) {
    const [each, depth] = /** @type {[unknown, number]} */ (left.pop())
    if (each === null || typeof each !== 'object') continue
    if (depth > most) return `nests deeper than ${most - 2} levels`
    for (const [key, inner] of Object.entries(each)) {
      if (BARRED.has(key)) return `holds the key ${key}, which no H5P content has`
      left.push([inner, depth + 1])
    }
  }
  return ''
}

/**
 * The changes a call carried, in their form alone, since what is in the file is not known here. A field
 * given as null is one left out, as a model writes an optional one.
 * @param {unknown} changes
 * @returns {{ changes: Change[], problems: Problem[] }}
 */
export function checkChanges(changes) {
  /** @type {Problem[]} */
  const problems = []
  if (!Array.isArray(changes)) return { changes: [], problems: [{ path: 'changes', message: 'is not a list of changes' }] }
  if (!changes.length) return { changes: [], problems: [{ path: 'changes', message: 'is empty: give at least one change' }] }
  if (changes.length > CHANGES_MOST) return { changes: [], problems: [{ path: 'changes', message: `holds ${changes.length} changes, and a call takes at most ${CHANGES_MOST}` }] }
  const deep = tooDeep(changes, DEPTH_MOST + 2)
  if (deep) return { changes: [], problems: [{ path: 'changes', message: deep }] }
  const size = JSON.stringify(changes).length
  if (size > CHANGES_SIZE) return { changes: [], problems: [{ path: 'changes', message: `is ${size.toLocaleString('en-GB')} characters written out, and a call takes at most ${CHANGES_SIZE.toLocaleString('en-GB')}: change less at once` }] }
  /** @type {Change[]} */
  const kept = []
  changes.forEach((change, i) => {
    const at = `changes[${i}]`
    const report = (/** @type {string} */ where, /** @type {string} */ message) => problems.push({ path: where ? `${at}.${where}` : at, message })
    if (!isObject(change)) return report('', 'is not a change: an object with op and path')
    const op = change.op
    if (typeof op !== 'string' || !OPS.has(op)) return report('op', `is ${JSON.stringify(op) ?? 'missing'}: one of replace, set, add, remove`)
    const path = change.path ?? undefined
    const old = change.old ?? undefined
    const keys = path === undefined ? null : pathOf(path)
    if (path !== undefined && !keys) return report('path', `is ${JSON.stringify(path)}, which names no place in h5p or content: write it as content.a.b[2].c or h5p.title`)
    if (keys && keys.length < 2) return report('path', 'names a whole file: name a field in it')
    if (op === 'replace') {
      if (typeof change.new !== 'string') return report('new', 'is not text: replace puts text in place of text; set puts any other value')
      if (old !== undefined && (typeof old !== 'string' || !old)) return report('old', 'is not text: give the text to replace, or leave it out to replace the whole value')
      if (!keys && !(change.all === true && typeof old === 'string')) return report('path', 'is missing: name the text\'s place, or give old with all: true to replace it everywhere')
      if (keys?.at(-1) === '-') return report('path', 'ends past a list\'s end, where there is no text to replace')
      return void kept.push({ op: 'replace', ...(keys ? { path: pathText(keys) } : {}), ...(old === undefined ? {} : { old }), new: change.new, ...(change.all === true ? { all: true } : {}) })
    }
    if (!keys) return report('path', 'is missing')
    if (op === 'remove') {
      if (keys.at(-1) === '-') return report('path', 'ends past a list\'s end, where there is nothing to remove')
      return void kept.push({ op: 'remove', path: pathText(keys) })
    }
    if (change.value === undefined || change.value === null) return report('value', `is missing: ${op} needs the value to put there`)
    if (op === 'add' && typeof keys.at(-1) !== 'number' && keys.at(-1) !== '-') return report('path', 'does not end in a place in a list, as [2], or [-] for after the last: add inserts into a list; set sets a field')
    kept.push({ op: op === 'add' ? 'add' : 'set', path: pathText(keys), value: change.value })
  })
  return { changes: problems.length ? [] : kept, problems }
}

/**
 * The document as the changes change it, each path counted in it as the chat was given it, which it never
 * sees changed: each list keeps, per item, the place it had then, or -1 for one a change put there.
 * @param {Saved} saved
 */
function changing(saved) {
  const document = structuredClone({ h5p: saved.manifest, content: saved.content })
  /** @type {WeakMap<unknown[], number[]>} */
  const origins = new WeakMap()
  /** How long each list was as the chat was given it, which a removal does not shorten. @type {WeakMap<unknown[], number>} */
  const lengths = new WeakMap()
  /** @param {unknown[]} list */
  const originOf = (list) => {
    let origin = origins.get(list)
    if (!origin) {
      origins.set(list, origin = list.map((_, i) => i))
      lengths.set(list, list.length)
    }
    return origin
  }
  /** A key as a place in a list, `0` as [0] is; NaN for one that is none, as `01`. @param {Key} key */
  const placeIn = (key) => typeof key === 'number' ? key : /^(?:0|[1-9]\d*)$/.test(key) ? Number(key) : NaN
  /** A place in a list as the chat counts it, where that item is now; -1 where it is not there. @param {unknown[]} list @param {Key} key */
  const now = (list, key) => {
    const at = placeIn(key)
    return Number.isInteger(at) ? originOf(list).indexOf(at) : -1
  }
  return {
    document,
    /**
     * Where a path leads: the holder of its last key, and that key as the holder takes it, a list's
     * place where the item is now. Null where a key before the last is not there.
     * @param {Key[]} keys
     * @returns {Place | null}
     */
    placeOf(keys) {
      /** @type {unknown} */
      let holder = document
      /** Each key as the document has it: `.0` of a list is its `[0]`. @type {Key[]} */
      const named = []
      for (const [i, raw] of keys.entries()) {
        const last = i === keys.length - 1
        named.push(Array.isArray(holder) && Number.isInteger(placeIn(raw)) ? placeIn(raw) : String(raw))
        if (last && (Array.isArray(holder) || isObject(holder))) return { holder, key: Array.isArray(holder) ? raw : String(raw), path: pathText(named), keys: named }
        if (Array.isArray(holder)) {
          const at = now(holder, raw)
          if (at < 0) return null
          holder = holder[at]
        } else if (isObject(holder)) {
          const key = String(raw)
          if (!Object.hasOwn(holder, key)) return null
          holder = holder[key]
        } else return null
      }
      return null
    },
    /** The value at a place. @param {Place} place */
    valueIn({ holder, key }) {
      if (!Array.isArray(holder)) return typeof key === 'string' && Object.hasOwn(holder, key) ? holder[key] : undefined
      const at = now(holder, key)
      return at < 0 ? undefined : holder[at]
    },
    /** A value put at a place, a field made where it is not there; false for a place a list has not. @param {Place} place @param {unknown} value */
    put({ holder, key }, value) {
      if (!Array.isArray(holder)) {
        holder[String(key)] = value
        return true
      }
      const at = now(holder, key)
      if (at < 0) return false
      holder[at] = value
      return true
    },
    /** Whether a place is past a list's end as the chat was given it, or `-`. @param {unknown[]} list @param {Key} key */
    past(list, key) {
      originOf(list)
      return key === '-' || (typeof key === 'number' && key >= (lengths.get(list) ?? list.length))
    },
    /** An item of a list taken out, by the place the chat counts; false where it is not there. @param {unknown[]} list @param {Key} key */
    remove(list, key) {
      const at = now(list, key)
      if (at < 0) return false
      list.splice(at, 1)
      originOf(list).splice(at, 1)
      return true
    },
    /**
     * An item put in a list before the one the chat counts at that place, after any put there
     * already; at the end for `-`, or for a place past the list as it came.
     * @param {unknown[]} list @param {Key} key @param {unknown} value
     */
    add(list, key, value) {
      const origin = originOf(list)
      const length = lengths.get(list) ?? list.length
      const k = key === '-' ? Infinity : Number(key)
      if (k !== Infinity && k > length) return length
      const at = origin.findIndex((place) => place >= k)
      const there = at < 0 ? list.length : at
      list.splice(there, 0, value)
      origin.splice(there, 0, -1)
      return -1
    },
    /** A path the walk found, as the chat counts it; an item a change put there is said as `[+]`. @param {Key[]} keys */
    asGiven(keys) {
      /** @type {unknown} */
      let holder = document
      return pathText(keys.map((key) => {
        if (!Array.isArray(holder)) {
          holder = isObject(holder) ? holder[String(key)] : undefined
          return key
        }
        const list = holder
        holder = list[Number(key)]
        const place = originOf(list)[Number(key)]
        return place < 0 ? '+' : place
      }))
    }
  }
}

/** How many times a text holds another. @param {string} text @param {string} part */
const count = (text, part) => text.split(part).length - 1

/**
 * A text cut at each of `whole`, those that overlap as one: the parts a replace may change at even places,
 * and at odd ones what it leaves as it is. @param {string} text @param {string[]} whole
 */
function cut(text, whole) {
  if (!whole.length) return [text]
  const left = new Uint8Array(text.length)
  for (const each of whole) {
    for (let at = text.indexOf(each); at >= 0; at = text.indexOf(each, at + each.length)) left.fill(1, at, at + each.length)
  }
  const parts = []
  let from = 0
  for (let at = 0; at <= text.length; at++) {
    if (at < text.length && left[at] === parts.length % 2) continue
    parts.push(text.slice(from, at))
    from = at
  }
  return parts
}

/** How many times a text holds another outside each of `whole`. @param {string} text @param {string} part @param {string[]} whole */
const timesOutside = (text, part, whole) => cut(text, whole).reduce((sum, free, i) => i % 2 ? sum : sum + count(free, part), 0)

/**
 * Every text in a value with its path, in order, as walked now: of what the chat is shown (`shown`), and not
 * what names a library or a file. A metadata's title alone: its people and notes the chat never saw.
 * @param {unknown} value
 * @param {Key[]} keys
 * @returns {{ keys: Key[], text: string }[]}
 */
function textsIn(value, keys) {
  if (typeof value === 'string') return [{ keys, text: value }]
  if (Array.isArray(value)) return value.flatMap((each, i) => textsIn(each, [...keys, i]))
  if (!isObject(value)) return []
  return Object.entries(value).flatMap(([key, each]) => WIRING.has(key) || UNSHOWN.has(key)
    ? []
    : key === 'metadata' ? (isObject(each) && typeof each.title === 'string' ? [{ keys: [...keys, key, 'title'], text: each.title }] : []) : textsIn(each, [...keys, key]))
}

/**
 * The texts a change found by its words may change: those a person reads of what the chat is shown, the
 * content's and `h5p.json`'s own fields but its people and notes, which a name replaced everywhere rewrote.
 * @param {{ h5p: Record<string, unknown>, content: Record<string, unknown> }} document
 */
const readTexts = (document) => [
  ...Object.entries(document.h5p).flatMap(([key, value]) => OWN.has(key) && SHOWN.has(key) ? textsIn(value, ['h5p', key]) : []),
  ...textsIn(document.content, ['content'])
]

/**
 * A text written as JSON escapes it, as the chat is shown the file, read as it reads; null where it holds no
 * escape, one JSON has not, or a control character but the line's end, as a backslash before LaTeX's \theta makes.
 * @param {string} text
 */
function unescaped(text) {
  if (!text.includes('\\')) return null
  try {
    const read = JSON.parse(`"${text}"`)
    return typeof read === 'string' && read !== text && !/(?!\n)\p{Cc}/u.test(read) ? read : null
  } catch {
    return null
  }
}

/** A removed value's first words, so the chat sees which it removed. @param {unknown} value */
const wordsOf = (value) => {
  const text = textsIn(value, []).map(({ text }) => text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()).find(Boolean)
  return text ? `, which held ${quote(text)}` : ''
}

/** A text's words as a person reads them: less its tags, and what H5P fills in, as @score, :num, %d and {total}. @param {string} text */
const wordsRead = (text) => text.replace(/<[^<>]*>|&#?\w+;/g, ' ').replace(/[@:%]\w+|\{\w+\}/g, ' ').replace(/\s+/g, ' ').trim()

/** Whether a text has words a person reads outside each of `parts`, the longest first, as one may hold another. @param {string} text @param {string[]} parts */
const wordsBeside = (text, parts) => /\p{L}/u.test(wordsRead([...parts].sort((a, b) => b.length - a.length).reduce((rest, part) => rest.split(part).join(' '), text)))

/** Keys as one text no other keys write, each with its length before it: a key may hold any character. @param {Key[]} keys */
const keysId = (keys) => keys.map((key) => `${String(key).length}:${key}`).join('')

/**
 * The changes applied in order to a copy of the two files; one that does not is said by its place in the
 * list. `did` is what the chat should check it meant, as a text found elsewhere or a change mended; `inPart`: design/mcp.md.
 * @param {Saved} saved
 * @param {Change[]} changes as `checkChanges` kept them
 * @returns {{ saved: Saved, applied: number, failed: Problem[], did: Problem[], inPart: Problem[], inPartMore: number }}
 */
export function applyChanges(saved, changes) {
  const { document, placeOf, valueIn, put, past, remove, add, asGiven } = changing(saved)
  /** @type {Problem[]} */
  const failed = []
  /** @type {Problem[]} */
  const did = []
  let applied = 0
  let walked = 0
  /** Walked for the longer texts of later changes, up to as much again: an ordinary list loses none of its own. */
  let looked = 0
  /** Each replace applied, by what it says, with its place in the list: a list of every change for the file may say one twice. */
  const replaced = new Map()
  /** The places each old and new were written at, with the first change of the list that did. @type {Map<string, { first: string, places: Set<string> }>} */
  const written = new Map()
  /** Changes left to later ones, which fail where one of those does. @type {{ note: Problem, by: Set<string> }[]} */
  const left = []
  /** The file's texts as it came. */
  const before = readTexts({ h5p: saved.manifest, content: saved.content })
  /** The places of the texts a change names, or whose whole words one changed: the chat has seen to those. @type {Set<string>} */
  const named = new Set()
  /** The places `set` put a value at, as `keysId` writes them: the chat has seen to every text in one. @type {Set<string>} */
  const setAt = new Set()
  /** What changes with no path altered at each place, other words beside it. @type {Map<string, { old: string, by: string, whole: boolean }[]>} */
  const altered = new Map()
  /** The changes with no path whose words are a text's whole words, which a translation's list is full of. @type {Set<string>} */
  const wholeBy = new Set()
  /** Whether words are a whole text of the file as it came, asked once for each. @type {Map<string, boolean>} */
  const wholeOf = new Map()
  /** @type {Set<string> | undefined} */
  let wholeTexts
  const isWhole = (/** @type {string} */ part) => {
    const known = wholeOf.get(part)
    if (known !== undefined) return known
    // Words, not tags or what H5P fills in alone: a file's empty text would make every tag one.
    wholeTexts ??= new Set(before.map(({ text }) => wordsRead(text)).filter((words) => /\p{L}/u.test(words)))
    const whole = wholeTexts.has(wordsRead(part))
    wholeOf.set(part, whole)
    return whole
  }
  /** Every text a person reads, for a change found by its words; null once a call has walked its most. */
  const walk = () => {
    if (walked > WALKED_MOST) return null
    const texts = readTexts(document)
    walked += texts.reduce((sum, { text }) => sum + text.length, texts.length * 100)
    return texts
  }
  changes.forEach((change, i) => {
    const at = `changes[${i}]`
    const keys = change.path === undefined ? null : pathOf(change.path)
    const place = keys ? placeOf(keys) : null
    const fail = (/** @type {string} */ message) => failed.push({ path: at, message })
    if (change.op === 'replace') {
      const { old } = change
      if (old === undefined) {
        if (!place || typeof valueIn(place) !== 'string' || !put(place, change.new)) return fail(`${change.path} is no text in the file`)
        named.add(place.path)
        return void applied++
      }
      // Said again, as a list of every change for the file may: done where its text is gone from its place, not
      // looked for in another text; one a later change put back there is done again.
      const said = JSON.stringify([change.path ?? null, old, change.new, change.all === true])
      const words = JSON.stringify([old, change.new])
      const done = () => {
        did.push({ path: at, message: `is ${replaced.get(said) ?? written.get(words)?.first} again, which is done: nothing more changed` })
        if (place) named.add(place.path)
        applied++
      }
      const held = place ? valueIn(place) : undefined
      const wroteAt = (/** @type {string} */ path) => written.get(words)?.places.has(path) ?? false
      // The new text the same words put at a place before, which may hold the old too, as "black cat" does "cat".
      const keptAt = (/** @type {string} */ path) => change.new.includes(old) && wroteAt(path) ? [change.new] : []
      /** @param {string} path @param {{ part: string, text: string, now: string }} [found] what a change with no path changed there */
      const wrote = (path, found) => {
        if (!written.has(words)) written.set(words, { first: at, places: new Set() })
        written.get(words)?.places.add(path)
        if (!found) return void named.add(path)
        // The same text put back changed nothing; a place seen to already has no more to say.
        if (found.now === found.text || named.has(path)) return
        const whole = isWhole(found.part)
        if (whole) wholeBy.add(at)
        if (found.text === found.part || !wordsBeside(found.text, [found.part])) return void named.add(path)
        const parts = altered.get(path) ?? []
        if (!parts.length) altered.set(path, parts)
        parts.push({ old: found.part, by: at, whole })
      }
      if (keys && replaced.has(said) && !(place && typeof held === 'string' && timesOutside(held, old, keptAt(place.path)))) return done()
      // Made here by the same words said otherwise, as for every text and then for this one: not looked for elsewhere.
      if (place && wroteAt(place.path) && !(typeof held === 'string' && timesOutside(held, old, keptAt(place.path)))) return done()
      // Written as JSON escapes it, as the chat is shown the file: read as it reads, and new so.
      const readOld = unescaped(old)
      const readNew = readOld === null ? null : change.new.includes('\\') ? unescaped(change.new) : change.new
      const mend = readOld === null || readNew === null ? null : () => {
        const again = replace(readOld, readNew, wrote)
        if (!again) did.push({ path: at, message: `${quote(old)} is written as JSON escapes it: read as the text reads, and new so` })
        return again
      }
      // Read so at its place, mended there, before a text elsewhere that holds it as written is looked for.
      const here = mend && readOld !== null && typeof held === 'string' && !held.includes(old) && held.includes(readOld)
      let missed = here ? mend() : replace(old, change.new, wrote, keptAt)
      if (missed?.absent && (replaced.has(said) || !keys && written.has(words))) return done()
      if (missed?.absent && mend) {
        const again = mend()
        missed = again && again.absent ? missed : again
      }
      if (missed) return fail(missed.absent && /\\["n]/.test(old) ? `${missed.message} (write old and new as the text reads, " and a new line, not as JSON escapes them)` : missed.message)
      replaced.set(said, at)
      return void applied++
    }
    /**
     * A text replaced, but inside `kept`: at its path, where it is once or all is asked; elsewhere, in the one text
     * alone that holds it; or, with no path, everywhere. What kept it from that, else null; `absent` for a text in no text.
     * @param {string} old @param {string} into
     * @param {(path: string, found?: { part: string, text: string, now: string }) => void} wrote hears each place changed, and what in it where no path named it
     * @param {(path: string) => string[]} [keptAt] what is `kept` at a place
     * @returns {{ message: string, absent?: boolean } | null}
     */
    function replace(old, into, wrote, keptAt = () => []) {
      const changed = (/** @type {string} */ text, /** @type {string[]} */ whole) => cut(text, whole).map((part, n) => n % 2 ? part : part.split(old).join(into)).join('')
      // The longer texts later changes name, "Check the answers" after "Check", at their place or in any text:
      // each is left whole to its own change, which else found it in no text and left it half translated.
      const longerOnes = () => changes.slice(i + 1).flatMap((each, n) => {
        if (each.op !== 'replace' || each.old === undefined) return []
        const texts = [each.old, unescaped(each.old)].filter((text) => text !== null).filter((text) => text !== old && text.includes(old))
        const where = texts.length && each.path !== undefined ? placeOf(pathOf(each.path) ?? []) : null
        const there = where ? valueIn(where) : undefined
        const path = typeof there === 'string' && texts.some((text) => there.includes(text)) ? where?.path : undefined
        return texts.map((text) => ({ text, by: `changes[${i + 1 + n}]`, path }))
      })
      /**
       * The texts that hold the old, with how many times outside what is left whole; null once looking for
       * that has walked a call's most. @param {{ keys: Key[], text: string }[]} texts
       */
      const holdingIn = (texts, longer = longerOnes()) => {
        const holding = texts.filter(({ text }) => text.includes(old))
        looked += longer.length * holding.reduce((sum, { text }) => sum + text.length, 0)
        return longer.length && looked > WALKED_MOST ? null : holding.map((each) => {
          const path = asGiven(each.keys)
          const kept = keptAt(path)
          const theirs = longer.filter((one) => (one.path === undefined || one.path === path) && each.text.includes(one.text))
          const whole = [...kept, ...theirs.map(({ text }) => text)]
          return { ...each, path, whole, by: theirs.map(({ by }) => by), times: timesOutside(each.text, old, whole), held: timesOutside(each.text, old, kept) }
        }).filter(({ held }) => held)
      }
      // Reckoned before a text is made: one made first may be longer than a string can be.
      const tooLong = (/** @type {number} */ times) => {
        const more = times * (into.length - old.length)
        return more > TEXT_MOST ? { message: `would add ${more.toLocaleString('en-GB')} characters to the file's texts: replace less` } : null
      }
      // Everywhere, where no path is given: every text a person reads that holds it.
      if (!keys) {
        const texts = walk()
        const found = texts && holdingIn(texts)
        if (!found) return { message: 'is one of more changes found by their words alone than a file this long takes: give each a path' }
        const holding = found.filter(({ times }) => times)
        if (!holding.length && found.length) {
          const note = { path: at, message: `${quote(old)} is only in texts later changes name whole: left to them` }
          left.push({ note, by: new Set(found.flatMap(({ by }) => by)) })
          did.push(note)
          return null
        }
        if (!holding.length) return { message: `${quote(old)} is in no text of the file`, absent: true }
        const times = holding.reduce((sum, each) => sum + each.times, 0)
        const long = tooLong(times)
        if (long) return long
        for (const { keys: where, path, text, whole } of holding) {
          const next = changed(text, whole)
          putFound(where, next)
          wrote(path, { part: old, text, now: next })
        }
        did.push({ path: at, message: `replaced ${quote(old)} ${times} time${times === 1 ? '' : 's'}, in ${holding.length} text${holding.length === 1 ? '' : 's'}` })
        return null
      }
      const value = place ? valueIn(place) : undefined
      const kept = place ? keptAt(place.path) : []
      const times = typeof value === 'string' ? timesOutside(value, old, kept) : 0
      if (place && typeof value === 'string' && times && (times === 1 || change.op === 'replace' && change.all)) {
        const long = tooLong(times)
        if (long) return long
        put(place, changed(value, kept))
        wrote(place.path)
        return null
      }
      if (times > 1) return { message: `${quote(old)} is ${times} times in ${change.path}: give more of the text around it, or all: true for each` }
      // Not at its path: where it is in one text alone, there, since a model counts a list's places wrong.
      const texts = walk()
      const found = texts && holdingIn(texts)
      if (!found) return { message: `${quote(old)} is not in ${change.path}, and the file is too long to look for it elsewhere in this call: name its place` }
      const holding = found.filter(({ times }) => times)
      if (holding.length === 1 && holding[0].times === 1) {
        const where = holding[0].path
        putFound(holding[0].keys, changed(holding[0].text, holding[0].whole))
        wrote(where)
        did.push({ path: at, message: `${quote(old)} was not in ${change.path}: replaced in ${where}, the one text that holds it` })
        return null
      }
      if (!found.length) return { message: `${quote(old)} is in no text of the file`, absent: true }
      return holding.length
        ? { message: `${quote(old)} is not in ${change.path}, and ${found.length} text${found.length === 1 ? ' elsewhere holds' : 's elsewhere hold'} it: name the one` }
        : { message: `${quote(old)} is not in ${change.path}, and elsewhere only in texts later changes name whole`, absent: true }
    }
    if (!place) return fail(`${change.path}: the place before its last key is not in the file`)
    const { holder, key } = place
    if (change.op === 'remove') {
      const value = valueIn(place)
      if (Array.isArray(holder) ? !remove(holder, key) : !(typeof key === 'string' && Object.hasOwn(holder, key) && delete holder[key])) return fail(`${change.path} is not in the file`)
      did.push({ path: at, message: `removed ${change.path}${wordsOf(value)}` })
      return void applied++
    }
    // Past the list's end as the card gave it, add's or set's: at its end, the one place there is past the last.
    const atEnd = (/** @type {unknown[]} */ list) => {
      add(list, '-', structuredClone(change.value))
      did.push({ path: at, message: `${change.path} is past the list's end as the card gave it: added at its end` })
      applied++
    }
    if (change.op === 'add') {
      if (!Array.isArray(holder)) return fail(`${change.path}: what holds it is not a list`)
      if (add(holder, key, structuredClone(change.value)) >= 0) return atEnd(holder)
      return void applied++
    }
    // set: a field, made where it is not there, or a place already in a list.
    if (put(place, structuredClone(change.value))) {
      setAt.add(keysId(place.keys))
      return void applied++
    }
    if (Array.isArray(holder) && past(holder, key)) return atEnd(holder)
    fail(`${change.path}: the list has no such place; add puts a new one in a list`)
  })
  // Left to a later change that failed: not made either, and said so, the last first, as one may be left to another.
  for (const { note, by } of left.reverse()) {
    const lost = failed.filter(({ path }) => by.has(path)).map(({ path }) => path)
    if (!lost.length) continue
    did.splice(did.indexOf(note), 1)
    failed.push({ path: note.path, message: `was left to ${lost.join(', ')}, which failed: made once that is mended` })
    applied--
  }
  /** A text found by its words, put back where the walk found it. @param {Key[]} where @param {string} text */
  function putFound(where, text) {
    /** @type {any} */
    let holder = document
    for (const key of where.slice(0, -1)) holder = holder[key]
    holder[/** @type {any} */ (where.at(-1))] = text
  }
  // Line breaks a change wrote as a chat escapes them twice, which H5P shows as "\n", made line breaks: a text
  // the file already held so, there or anywhere, is the file's own, as the check of a file as saved leaves it.
  const held = new Set(before.map(({ text }) => text))
  const brokenThere = new Set(before.filter(({ text }) => escapedBreaks(text)).map(({ keys }) => JSON.stringify(keys)))
  for (const { keys, text } of readTexts(document)) {
    if (held.has(text) || brokenThere.has(JSON.stringify(keys)) || !escapedBreaks(text)) continue
    putFound(keys, brokenLines(text))
    did.push({ path: asGiven(keys), message: 'had \\n as a backslash and an n where its lines break, as JSON escapes a line break twice: written as line breaks' })
  }
  const { inPart, more } = changedInPart()
  return { saved: { manifest: document.h5p, content: document.content }, applied, failed, did, inPart, inPartMore: more }

  /**
   * The texts a change of another's whole words left with words no change is for, as "Question 1 of 5" once
   * "Question" is changed everywhere, in a list that rewrites the file's texts; `more` counts those past the most said.
   * @returns {{ inPart: Problem[], more: number }}
   */
  function changedInPart() {
    /** @type {Problem[]} */
    const inPart = []
    let more = 0
    if (!altered.size || wholeBy.size < WHOLE_LEAST) return { inPart, more }
    /** Whether a `set` put a value at a place or at what holds it. @param {Key[]} keys */
    const inSet = (keys) => {
      let id = ''
      return setAt.size > 0 && keys.some((key) => setAt.has(id += keysId([key])))
    }
    /** @type {Map<string, string> | undefined} */
    let now
    for (const { keys, text } of before) {
      const path = pathText(keys)
      const parts = altered.get(path)
      if (!parts?.some(({ whole }) => whole) || named.has(path) || inSet(keys) || !wordsBeside(text, parts.map(({ old }) => old))) continue
      now ??= new Map(readTexts(document).map((each) => [asGiven(each.keys), each.text]))
      const reads = now.get(path)
      if (reads === undefined || reads === text) continue
      if (inPart.length === IN_PART_MOST) {
        more++
        continue
      }
      // The first changes of many: each is quoted, and a text every change of a list altered would say 200.
      const said = parts.slice(0, 3)
      const others = parts.length > said.length ? ` and ${parts.length - said.length} more` : ''
      inPart.push({ path, message: `is now ${quote(reads)}, where ${said.map(({ by }) => by).join(', ')}${others} changed only ${said.map(({ old }) => quote(old)).join(', ')}` })
    }
    return { inPart, more }
  }
}

/** The document of a package: its two files, as the changes name them. @param {Saved} saved */
export const documentOf = (saved) => ({ h5p: saved.manifest, content: saved.content })

/**
 * A value as a chat is shown it: less the keys above and metadata but an object's title, every number
 * as it is, so a value copied back writes the same. A list keeps every item: each place is the file's.
 * @param {unknown} value
 * @param {string} key
 * @returns {unknown}
 */
function shown(value, key) {
  if (key === 'metadata') return isObject(value) && typeof value.title === 'string' ? { title: value.title } : undefined
  if (Array.isArray(value)) return value.map((each) => shown(each, ''))
  if (!isObject(value)) return value
  return Object.fromEntries(Object.entries(value).filter(([each]) => !UNSHOWN.has(each)).map(([each, held]) => [each, shown(held, each)]).filter(([, held]) => held !== undefined))
}

/**
 * What a chat is shown of a package, nearly a third smaller for a Drag and Drop: its two files, less what no
 * person reads and the names of its people (`shown`). Its paths are the file's: design/mcp.md.
 * @param {Saved} saved
 */
export const viewOf = (saved) => ({
  h5p: Object.fromEntries(Object.entries(saved.manifest).filter(([key]) => SHOWN.has(key)).map(([key, value]) => [key, shown(value, key)])),
  content: shown(saved.content, '')
})

/**
 * A short mark of the text a chat is shown, FNV-1a of its UTF-16 units in 8 hex digits, which the card
 * writes too: changes name it, so none apply to another file. A mistake's guard, not a forger's.
 * @param {string} text
 * @returns {string}
 */
export function markOf(text) {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** A fingerprint as `markOf` writes one. */
export const MARK = /^[0-9a-f]{8}$/

/**
 * The main library as `h5p.json` names it with its saved version, `H5P.DragQuestion 1.14`, or null.
 * @param {Record<string, unknown>} manifest
 */
function mainOf(manifest) {
  const main = manifest.mainLibrary
  const named = (Array.isArray(manifest.preloadedDependencies) ? manifest.preloadedDependencies : []).find((each) => isObject(each) && each.machineName === main)
  return typeof main === 'string' && named && /^\d+$/.test(String(named.majorVersion)) && /^\d+$/.test(String(named.minorVersion)) ? `${main} ${named.majorVersion}.${named.minorVersion}` : null
}

/**
 * A finding as compared with the file's own, its numbers left out as a list's places move. Cut short, with
 * no backreference: a finding quotes the file's own keys, which a hostile file makes long.
 * @param {Problem} problem
 */
const shapeOf = ({ path, message }) => `${path.slice(0, 300)}\u0000${message.slice(0, 300)}`.replace(/\d+/g, '#').replace(/#(?:, #)+/g, '#…')

/**
 * The findings the file's own had not: those it had word for word left out, then as many of each shape as
 * it had, so a second of a kind the file had once is said.
 * @param {Problem[]} was
 * @param {Problem[]} now
 */
function newIn(was, now) {
  const exact = new Map()
  for (const each of was) exact.set(`${each.path}\u0000${each.message}`, (exact.get(`${each.path}\u0000${each.message}`) ?? 0) + 1)
  const left = now.filter((each) => {
    const key = `${each.path}\u0000${each.message}`
    const times = exact.get(key) ?? 0
    if (times) exact.set(key, times - 1)
    return !times
  })
  const shapes = new Map()
  for (const [key, times] of exact) {
    const [path, message] = key.split('\u0000')
    shapes.set(shapeOf({ path, message }), (shapes.get(shapeOf({ path, message })) ?? 0) + times)
  }
  return left.filter((each) => {
    const shape = shapeOf(each)
    const times = shapes.get(shape) ?? 0
    if (times) shapes.set(shape, times - 1)
    return !times
  })
}

/**
 * Each file the changed content names by its path that the package does not hold, nor named
 * before: a change cannot add one. An address on the web is not one.
 * @param {unknown} value
 * @param {Key[]} keys
 * @returns {{ keys: Key[], path: string }[]}
 */
function filesIn(value, keys) {
  if (Array.isArray(value)) return value.flatMap((each, i) => filesIn(each, [...keys, i]))
  if (!isObject(value)) return []
  const own = typeof value.path === 'string' && value.path && !/^[a-z][\w+.-]*:/i.test(value.path) ? [{ keys: [...keys, 'path'], path: value.path.replace(/#tmp$/, '') }] : []
  return [...own, ...Object.entries(value).flatMap(([key, each]) => filesIn(each, [...keys, key]))]
}

/** Every text in a value, what names a file or a library too. @param {unknown} value @returns {string[]} */
const allTexts = (value) => typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(allTexts) : isObject(value) ? Object.values(value).flatMap(allTexts) : []

/** The web addresses in a document, each once: in its texts, and as a file's path. @param {Saved} saved */
const linksIn = (saved) => new Set([...allTexts(saved.content), ...allTexts(saved.manifest)].flatMap((text) => text.match(/\bhttps?:\/\/[^\s"'<>)\]]+/gi) ?? []))

/**
 * What the changed content has that the file had not, by the author package's check of saved content, with
 * each file, library and web address it adds; `checked` is false for a type the pack has not: design/mcp.md.
 * @param {Libraries} pack
 * @param {Saved} before the file's own
 * @param {Saved} after with the changes
 * @param {string[]} names the file's entries
 * @returns {Promise<{ checked: boolean, problems: Problem[], notes: Problem[], libraries: string[], links: string[], versions: string[] }>}
 */
export async function findingsOf(pack, before, after, names) {
  /** @param {Saved} saved @returns {Promise<{ problems: Problem[], notes: Problem[], versions: string[] } | null>} */
  const check = async (saved) => {
    const type = mainOf(saved.manifest)
    if (!type) return null
    const tags = [saved.manifest.defaultLanguage, saved.manifest.language].filter((each) => typeof each === 'string' && each.trim())
    try {
      const libraries = await loadLibraries(pack, { type, language: String(tags[0] ?? 'en'), params: saved.content })
      const { problems, notes } = checkContent(libraries, { type, params: saved.content })
      // Each library checked at another minor than the file's: a field that minor does not name goes unchecked.
      const loaded = [...libraries.entries.values()].map(({ library }) => library)
      const versions = [type, ...librariesIn(saved.content)].flatMap((named) => {
        const [, name, major, minor] = /^(\S+) (\d+)\.(\d+)$/.exec(named) ?? []
        const at = loaded.find((library) => library.machineName === name && library.majorVersion === Number(major))
        return at && at.minorVersion !== Number(minor) ? [`${named}, checked as ${major}.${at.minorVersion}`] : []
      })
      return { problems, notes, versions: [...new Set(versions)] }
    } catch {
      return null
    }
  }
  const [was, now] = await Promise.all([check(before), check(after)])
  const at = (/** @type {Problem[]} */ found) => found.map(({ path, message }) => ({ path: documentPath(path), message }))
  /** @type {Problem[]} */
  const problems = now ? at(newIn(was?.problems ?? [], now.problems)) : []
  const notes = now ? at(newIn(was?.notes ?? [], now.notes)) : []
  const held = new Set(names)
  const had = new Set(filesIn(before.content, []).map(({ path }) => path))
  for (const { keys, path } of filesIn(after.content, ['content'])) {
    if (!held.has(`content/${path}`) && !had.has(path)) problems.push({ path: pathText(keys), message: `names the file ${quote(path)}, which the package does not hold: a change cannot add a file` })
  }
  // A library the content names now that the file does not hold: it plays here, with the pack's. A folder
  // with no version in its name holds its library at whatever version, which only its library.json says.
  const folders = new Set(names.map((name) => /^([^/]+)-(\d+\.\d+)\/library\.json$/.exec(name)).filter((match) => match !== null).map((match) => `${match[1]} ${match[2]}`))
  const bare = new Set(names.map((name) => /^([^/-]+)\/library\.json$/.exec(name)?.[1]).filter((name) => name !== undefined))
  const named = new Set([mainOf(before.manifest), ...librariesIn(before.content)])
  const libraries = [...new Set([mainOf(after.manifest), ...librariesIn(after.content)])].filter((library) => library !== null).filter((library) => !folders.has(library) && !bare.has(library.split(' ')[0]) && !named.has(library))
  const linked = linksIn(before)
  const links = [...linksIn(after)].filter((link) => !linked.has(link))
  return { checked: now !== null, problems: alike(problems), notes: alike(notes), libraries, links, versions: now?.versions ?? [] }
}

/**
 * Findings alike but for their places said once, with how many more there are: a list item removed
 * leaves a reference to it in each of the 34 others.
 * @param {Problem[]} findings
 * @returns {Problem[]}
 */
function alike(findings) {
  /** @type {Map<string, { first: Problem, more: number }>} */
  const by = new Map()
  for (const finding of findings) {
    const key = shapeOf(finding)
    const seen = by.get(key)
    if (seen) seen.more++
    else by.set(key, { first: finding, more: 0 })
  }
  return [...by.values()].map(({ first, more }) => more ? { path: first.path, message: `${first.message} (and in ${more} more place${more === 1 ? '' : 's'} like it)` } : first)
}
