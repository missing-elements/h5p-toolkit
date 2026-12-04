import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/*
 * A skill whose front matter does not parse is one skills.sh, chats and agents skip (#242). No YAML
 * parser is in the workspace, so each line is held to a plain `key: value` and the spec's limits.
 */
const skills = resolve(import.meta.dirname, '../../../skills')
const names = (await readdir(skills, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name)

describe("the skills' front matter", () => {
  it.each(names)('%s parses, its name its folder and its description under 1024 characters', async (name) => {
    const text = await readFile(resolve(skills, name, 'SKILL.md'), 'utf8')
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1]
    expect(front, 'front matter between two --- lines').toBeDefined()
    const fields = new Map<string, string>()
    let nests = false
    for (const line of front!.split('\n')) {
      // `metadata:` opens a map of indented lines: its `internal` keeps a skill out of an install.
      if (line === 'metadata:') { nests = true; continue }
      const [, indent, key, value] = /^( {2})?([a-z-]+): (.+)$/.exec(line) ?? []
      expect(key, `"${line.slice(0, 40)}" is a key and a value`).toBeDefined()
      expect(!indent || nests, `${key}: an indented line belongs under metadata:`).toBe(true)
      expect(value, `${key}: a colon followed by a space or the line's end ends a plain value`).not.toMatch(/:(?: |$)/)
      expect(value, `${key}: a space followed by # starts a comment`).not.toMatch(/ #/)
      expect(value, `${key}: a plain value cannot start with an indicator`).not.toMatch(/^[-?:,[\]{}#&*!|>'"%@`]/)
      if (!indent) fields.set(key, value)
    }
    expect(fields.get('name')).toBe(name)
    expect(name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    expect(name.length).toBeLessThanOrEqual(64)
    expect(fields.get('description')?.length).toBeGreaterThan(0)
    expect(fields.get('description')!.length).toBeLessThanOrEqual(1024)
  })
})
