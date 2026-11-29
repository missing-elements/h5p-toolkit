// JSON read once, as strictly as JSON.parse, for where a mistake is: browsers say it differently,
// Safari not at all, and in words for programmers.

/** Where a text stops being JSON, and what is wrong there, in words for someone who does not write JSON. */
export interface JsonError {
  offset: number
  message: string
}

/** A stretch of the text, as offsets. */
export interface Range {
  from: number
  to: number
}

interface Member {
  key: Range
  value: Node
}

type Node =
  | { kind: 'object'; from: number; to: number; members: Map<string, Member> }
  | { kind: 'array'; from: number; to: number; items: Node[] }
  | { kind: 'scalar'; from: number; to: number }

class Stop extends Error {
  constructor(readonly offset: number, message: string) {
    super(message)
  }
}

/** Deeper than a source goes, and a stack that a text cannot be allowed to fill. */
const MAX_DEPTH = 200
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y
const WORD = /[A-Za-z]+/y
const ESCAPES: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }

function read(text: string): Node {
  let pos = 0

  const fail = (message: string, at = pos): Stop => new Stop(at, message)
  const skip = (): void => {
    while (pos < text.length && ' \t\n\r'.includes(text[pos])) pos++
  }
  /** What is at the position, for a message. */
  const found = (): string => {
    if (pos >= text.length) return 'the end of the text'
    const char = text[pos]
    return char === '\n' || char === '\r' ? 'a line break' : `"${char}"`
  }
  const ended = (): Stop => fail('The text ends before the JSON is complete: a closing bracket or quote is missing', text.length)

  function string(): { range: Range; value: string } {
    const from = pos
    pos++
    let value = ''
    for (;;) {
      if (pos >= text.length) throw fail('This text in quotes is not closed: a closing " is missing', from)
      const char = text[pos]
      if (char === '"') {
        pos++
        return { range: { from, to: pos }, value }
      }
      if (char === '\\') {
        const next = text[pos + 1]
        if (next === 'u') {
          const hex = text.slice(pos + 2, pos + 6)
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw fail('A \\u must be followed by four hexadecimal digits, as in \\u00e9')
          value += String.fromCharCode(parseInt(hex, 16))
          pos += 6
        } else if (next !== undefined && Object.hasOwn(ESCAPES, next)) {
          value += ESCAPES[next]
          pos += 2
        } else {
          throw fail('A backslash starts an escape: write \\\\ for a backslash, \\" for a quote or \\n for a line break')
        }
        continue
      }
      if (char < ' ') {
        throw fail(char === '\n' || char === '\r'
          ? 'A line break inside text in quotes: write \\n for one, or close the quote first'
          : 'A tab or other control character inside text in quotes: write \\t, or remove it')
      }
      value += char
      pos++
    }
  }

  function number(): Range {
    const from = pos
    NUMBER.lastIndex = pos
    const match = NUMBER.exec(text)
    if (!match) throw fail('This is not a number')
    pos += match[0].length
    if (/[0-9.eE+-]/.test(text[pos] ?? '')) throw fail('This is not a valid number: JSON has none with a leading zero, a "+" or a lone "."', from)
    return { from, to: pos }
  }

  function literal(): Range {
    const from = pos
    WORD.lastIndex = pos
    const word = WORD.exec(text)?.[0] ?? ''
    if (word !== 'true' && word !== 'false' && word !== 'null') {
      throw fail(`"${word}" is not JSON: it has true, false and null, in lower case, and other text goes in "double quotes"`)
    }
    pos += word.length
    return { from, to: pos }
  }

  function value(depth: number): Node {
    if (depth > MAX_DEPTH) throw fail('This is nested too deeply to read')
    skip()
    if (pos >= text.length) throw ended()
    const char = text[pos]
    if (char === '{') return object(depth)
    if (char === '[') return array(depth)
    if (char === '"') return { kind: 'scalar', ...string().range }
    if (char === '-' || (char >= '0' && char <= '9')) return { kind: 'scalar', ...number() }
    if (/[A-Za-z]/.test(char)) return { kind: 'scalar', ...literal() }
    if (char === "'") throw fail('Text goes in "double quotes" in JSON, not in \'single quotes\'')
    if (char === '/') throw fail('JSON has no comments: remove this')
    throw fail(`Expected a value here, but found ${found()}`)
  }

  function object(depth: number): Node {
    const from = pos
    pos++
    const members = new Map<string, Member>()
    skip()
    if (text[pos] === '}') {
      pos++
      return { kind: 'object', from, to: pos, members }
    }
    let comma = -1
    for (;;) {
      skip()
      if (pos >= text.length) throw ended()
      if (text[pos] === '}' && comma >= 0) throw fail('A comma right before a closing bracket is not allowed: remove it', comma)
      if (text[pos] !== '"') {
        throw fail(text[pos] === "'"
          ? 'Names go in "double quotes" in JSON, not in \'single quotes\''
          : `Expected a name in "double quotes" here, but found ${found()}`)
      }
      const key = string()
      skip()
      if (pos >= text.length) throw ended()
      if (text[pos] !== ':') throw fail(`Expected ":" after the name, but found ${found()}`)
      pos++
      members.set(key.value, { key: key.range, value: value(depth + 1) })
      skip()
      if (text[pos] === ',') {
        comma = pos
        pos++
        continue
      }
      if (text[pos] === '}') {
        pos++
        return { kind: 'object', from, to: pos, members }
      }
      if (pos >= text.length) throw ended()
      throw fail(text[pos] === '"' ? 'A comma is missing here, after the value before it' : `Expected "," or "}" here, but found ${found()}`)
    }
  }

  function array(depth: number): Node {
    const from = pos
    pos++
    const items: Node[] = []
    skip()
    if (text[pos] === ']') {
      pos++
      return { kind: 'array', from, to: pos, items }
    }
    let comma = -1
    for (;;) {
      skip()
      if (pos >= text.length) throw ended()
      if (text[pos] === ']' && comma >= 0) throw fail('A comma right before a closing bracket is not allowed: remove it', comma)
      items.push(value(depth + 1))
      skip()
      if (text[pos] === ',') {
        comma = pos
        pos++
        continue
      }
      if (text[pos] === ']') {
        pos++
        return { kind: 'array', from, to: pos, items }
      }
      if (pos >= text.length) throw ended()
      throw fail(/["{[\-0-9A-Za-z]/.test(text[pos]) ? 'A comma is missing here, after the value before it' : `Expected "," or "]" here, but found ${found()}`)
    }
  }

  skip()
  if (pos >= text.length) throw fail('There is no JSON here', 0)
  const root = value(0)
  skip()
  if (pos < text.length) throw fail('There is more text after the end of the JSON: remove it')
  return root
}

/** Where a text stops being JSON, or `null` for JSON and for text with nothing in it; JSON nested
 * past MAX_DEPTH is an error too, deeper than any source goes. */
export function jsonError(text: string): JsonError | null {
  if (!text.trim()) return null
  try {
    read(text)
    return null
  } catch (error) {
    if (error instanceof Stop) return { offset: error.offset, message: error.message }
    throw error
  }
}

/** An offset as a line and a column, each counted from 1, as an editor shows them. */
export function lineColumn(text: string, offset: number): { line: number; column: number } {
  const before = text.slice(0, offset)
  const line = before.split('\n').length
  return { line, column: offset - (before.lastIndexOf('\n') + 1) + 1 }
}

/**
 * What is inside a Markdown code fence the text may be wrapped in, as a chat often hands over a
 * source, and where it starts in the text. Text with no fence is taken as it is.
 */
export function unfence(text: string): { text: string; offset: number } {
  const fenced = /^(\s*```[\w-]*\s*\n)([\s\S]*?)\n[ \t]*```\s*$/.exec(text)
  return fenced ? { text: fenced[2], offset: fenced[1].length } : { text, offset: 0 }
}

/** What is wrong with text that is not JSON, in plain words to follow "is not valid JSON", and the
 * offset where; `null` for JSON and for nothing. */
export function jsonProblem(text: string): { message: string; at?: number } | null {
  if (!text.trim()) return null
  const { text: body, offset } = unfence(text)
  try {
    JSON.parse(body)
    return null
  } catch (error) {
    const found = jsonError(body)
    if (!found) return { message: `(${error instanceof Error ? error.message : String(error)})` }
    const at = offset + found.offset
    const { line, column } = lineColumn(text, at)
    return { message: `at line ${line}, column ${column}: ${found.message}`, at }
  }
}
