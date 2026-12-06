// What the build page does with a source beyond the play page's (../play/source.ts): the content
// types it is written in, and the text a chat is given back with its problems.
import { sourceType } from '@missing-elements/h5p-author/browser'
import type { Problem } from '../play/source'

/** A content type's file of the h5p-author skill: its notes, an example and its fields. */
export interface TypeFile {
  type: string
  text: string
}

/** Whether a fragment has a `source=` at all, whatever it carries: a link of this page's kind. */
export const linksSource = (hash: string): boolean => new URLSearchParams(hash.replace(/^#/, '')).has('source')

/** The listed content types a source is written in: its own as h5p-author reads it (#176), then
 * each machine name below it as written, under any key, once each. */
export function typesNamed(source: unknown, listed: Iterable<string>): string[] {
  const names = new Set(listed)
  const found = new Set<string>()
  const own = sourceType(source, names)
  if (own) found.add(own)
  const walk = (value: unknown): void => {
    if (typeof value === 'string') {
      // A name is short: a sentence that happens to hold one is not it.
      const name = value.length <= 64 ? /^\s*(\S+)(?:\s+\d+\.\d+)?\s*$/.exec(value)?.[1] : undefined
      if (name && names.has(name)) found.add(name)
    } else if (Array.isArray(value)) value.forEach(walk)
    else if (value && typeof value === 'object') Object.values(value).forEach(walk)
  }
  walk(source)
  return [...found]
}

/** The problems as a person pastes them back into the chat, with the type files after them: with
 * them the weakest model wrote 42 of 46 sources right by its second reply, 29 without (#172). */
export function forTheChat(problems: Problem[], typeFiles: TypeFile[] = []): string {
  const count = `${problems.length} problem${problems.length === 1 ? '' : 's'}`
  const lines = [
    `The build page found ${count} in the source. Fix them all and write the whole source again:`,
    ...problems.map(({ path, message }) => `- ${path}: ${message}`)
  ]
  if (typeFiles.length) {
    lines.push('', "How these content types are written, from the h5p-author skill's type files:", '', typeFiles.map(({ text }) => text.trim()).join('\n\n---\n\n'))
  }
  return lines.join('\n')
}
