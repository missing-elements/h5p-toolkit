/**
 * Which libraries a package's `h5p.json`, `library.json` files and content parameters name, and
 * which addons go with the content. Pure, no zip.js, so `./plan` shares them without the reader.
 */

export interface LibraryDependency {
  machineName: string
  majorVersion: string | number
  minorVersion: string | number
}

/** The parts of `h5p.json` the player needs. Everything in it comes from an untrusted archive. */
export interface PackageManifest {
  title?: string
  mainLibrary?: string
  preloadedDependencies?: LibraryDependency[]
}

/**
 * Every library a content's parameters name, as sub-content does: an object whose `library` is
 * `"<machineName> <major>.<minor>"` anywhere in the tree, each once, in first-seen order. The parameters are untrusted.
 */
export function librariesNamedIn(params: unknown): LibraryDependency[] {
  const found = new Map<string, LibraryDependency>()
  const walk = (value: unknown, depth: number) => {
    if (depth > 64 || !value || typeof value !== 'object') return
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1)
      return
    }
    const library = (value as { library?: unknown }).library
    if (typeof library === 'string') {
      const match = /^([A-Za-z0-9_.-]+) (\d+)\.(\d+)$/.exec(library)
      if (match && !found.has(match[1])) {
        found.set(match[1], { machineName: match[1], majorVersion: Number(match[2]), minorVersion: Number(match[3]) })
      }
    }
    for (const child of Object.values(value)) walk(child, depth + 1)
  }
  walk(params, 0)
  return [...found.values()]
}

/**
 * The patterns an addon's `library.json` gives under `addTo.content.types[].text.regex`, PHP's
 * `/…/flags` made JavaScript's. A pattern JavaScript cannot read, or with a flag it lacks, is left out.
 */
export function addonPatterns(library: unknown): RegExp[] {
  const types = (library as { addTo?: { content?: { types?: unknown } } } | null)?.addTo?.content?.types
  if (!Array.isArray(types)) return []

  const patterns: RegExp[] = []
  for (const type of types) {
    const source = (type as { text?: { regex?: unknown } } | null)?.text?.regex
    if (typeof source !== 'string' || source.length < 2) continue
    // PCRE takes any delimiter that is not a letter, a digit, a backslash or a space; the
    // bracket pairs are left out, as no addon uses them.
    const delimiter = source[0]
    if (/[\p{L}\p{N}\\\s([{<]/u.test(delimiter)) continue
    const end = source.lastIndexOf(delimiter)
    const flags = source.slice(end + 1)
    if (end < 1 || /[^imsu]/.test(flags)) continue
    try {
      patterns.push(new RegExp(source.slice(1, end), flags))
    } catch {
      // PCRE that JavaScript does not read.
    }
  }
  return patterns
}

const LINE_ENDS = /[\n\r\u2028\u2029]/

/** A part of a pattern's source that is only literal characters, as the text they match. */
function literalOf(source: string): string | null {
  let text = ''
  for (let at = 0; at < source.length; at++) {
    const char = source[at]
    if (char === '\\') {
      const escaped = source[++at]
      // `\d`, `\b`, `\1` and the like are classes, anchors and references, not characters.
      if (escaped === undefined || /[\p{L}\p{N}]/u.test(escaped)) return null
      text += escaped
    } else if ('^$.|?*+()[]{}'.includes(char)) return null
    else text += char
  }
  return text
}

/** What `i` without `u` compares: each code unit upper-cased, unless that lengthens it or makes ASCII of it. */
function folded(text: string): string {
  let out = ''
  for (let at = 0; at < text.length; at++) {
    const unit = text[at]
    const upper = unit.toUpperCase()
    out += upper.length === 1 && !(unit.charCodeAt(0) >= 128 && upper.charCodeAt(0) < 128) ? upper : unit
  }
  return out
}

/**
 * The pattern as a scan, for the one shape addons give, `<literal>.+<literal>` branches: a regex
 * backtracks over every opener in a line with no closer, which on untrusted text is its square.
 */
function scanOf(pattern: RegExp): ((text: string) => boolean) | null {
  // `u` matches by code point, which a scan by code unit would not; `m` changes nothing here.
  if (!/^[ims]*$/.test(pattern.flags)) return null
  const fold = pattern.ignoreCase ? folded : (text: string) => text
  const branches: Array<[string, string]> = []
  // Each branch's source up to its `|`, an escaped one kept: a group or a class fails `literalOf`.
  for (const branch of pattern.source.match(/(?:\\.|[^\\|])+|(?<=^|\|)(?=\||$)/gs) ?? []) {
    const dot = /^((?:\\.|[^\\.])*)\.\+/s.exec(branch)
    const open = dot && literalOf(dot[1])
    const close = dot && literalOf(branch.slice(dot[0].length))
    if (open === null || close === null) return null
    branches.push([fold(open), fold(close)])
  }
  const lines = (text: string) => (pattern.dotAll ? [fold(text)] : fold(text).split(LINE_ENDS))
  return (text) =>
    lines(text).some((line) =>
      branches.some(([open, close]) => {
        const at = line.indexOf(open)
        return at !== -1 && line.lastIndexOf(close) > at + open.length
      })
    )
}

const scans = new WeakMap<RegExp, (text: string) => boolean>()

function tester(pattern: RegExp): (text: string) => boolean {
  let test = scans.get(pattern)
  if (!test) {
    test = scanOf(pattern) ?? ((text) => pattern.test(text))
    scans.set(pattern, test)
  }
  return test
}

/**
 * Whether a string anywhere in the parameters matches one of the patterns: upstream's
 * `textAddonMatches`. The parameters are untrusted, so the walk is bounded in depth.
 */
export function textMatches(params: unknown, patterns: RegExp[]): boolean {
  const tests = patterns.map(tester)
  const walk = (value: unknown, depth: number): boolean => {
    if (typeof value === 'string') return tests.some((test) => test(value))
    if (depth > 64 || !value || typeof value !== 'object') return false
    return Object.values(value).some((child) => walk(child, depth + 1))
  }
  return patterns.length > 0 && walk(params, 0)
}

/** The well-formed entries of a manifest's or a `library.json`'s `preloadedDependencies`. */
export function dependenciesIn(value: unknown): LibraryDependency[] {
  const dependencies = (value as { preloadedDependencies?: unknown } | null)?.preloadedDependencies
  if (!Array.isArray(dependencies)) return []
  const version = (part: unknown) => typeof part === 'number' || (typeof part === 'string' && /^\d+$/.test(part))
  return dependencies.filter(
    (dependency): dependency is LibraryDependency =>
      typeof dependency?.machineName === 'string' && version(dependency.majorVersion) && version(dependency.minorVersion)
  )
}
