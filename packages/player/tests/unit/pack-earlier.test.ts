import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { splitPack, writePack, writePackModule } from '../../../libraries/scripts/parts.mjs'

/**
 * A part that leaves the pack is kept in `earlier/`, as it was, for content made with it; one the
 * pack has again leaves `earlier/` (h5p-mcp-app's saved cards, design/libraries.md).
 */

const text = (value: string) => new TextEncoder().encode(value)
const library = (machineName: string, minor: number, patch = 0) => ({
  folder: `${machineName}-1.${minor}`,
  files: new Map([
    [`${machineName}-1.${minor}/library.json`, text(JSON.stringify({ machineName, majorVersion: 1, minorVersion: minor, patchVersion: patch }))],
    [`${machineName}-1.${minor}/${machineName}.js`, text(`// ${machineName} 1.${minor}.${patch}`)]
  ])
})
const folders = (entries: { folder: string }[]) => entries.map(({ folder }) => folder)

describe('earlier parts', () => {
  it('keeps a part the pack no longer has, and lets one go that it has again', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pack-earlier-'))
    const parts = join(dir, 'parts')
    const earlier = join(dir, 'earlier')
    const index = async (within: string) => JSON.parse(await readFile(join(dir, within, 'index.json'), 'utf8')).libraries as { folder: string, sha256: string, installOnly?: true }[]

    // An older minor carried beside the newer is `installOnly` in the pack it was split from.
    await splitPack(await writePack([library('H5P.Tiny', 0), library('H5P.Tiny', 1), library('H5P.Other', 0)]), parts, earlier)
    const first = await index('parts')
    expect(first.find(({ folder }) => folder === 'H5P.Tiny-1.0')?.installOnly).toBe(true)
    expect(await index('earlier')).toEqual([])
    const bytes = await readFile(join(parts, 'H5P.Tiny-1.0.h5p'))

    // Tiny 1.0 and 1.1 leave for 1.2: each is kept as it was, and played alone, with no `installOnly`.
    await splitPack(await writePack([library('H5P.Tiny', 2), library('H5P.Other', 0)]), parts, earlier)
    expect(folders(await index('parts'))).toEqual(['H5P.Other-1.0', 'H5P.Tiny-1.2'])
    const kept = await index('earlier')
    expect(folders(kept)).toEqual(['H5P.Tiny-1.0', 'H5P.Tiny-1.1'])
    expect(kept.every((entry) => !('installOnly' in entry))).toBe(true)
    expect(kept[0]!.sha256).toBe(first.find(({ folder }) => folder === 'H5P.Tiny-1.0')!.sha256)
    expect(Buffer.compare(await readFile(join(earlier, 'H5P.Tiny-1.0.h5p')), bytes)).toBe(0)

    // A later refresh keeps what an earlier one kept; a folder back in the pack is its part again.
    await splitPack(await writePack([library('H5P.Tiny', 1, 4), library('H5P.Tiny', 3), library('H5P.Other', 0)]), parts, earlier)
    expect(folders(await index('earlier'))).toEqual(['H5P.Tiny-1.0', 'H5P.Tiny-1.2'])
    await expect(readFile(join(earlier, 'H5P.Tiny-1.1.h5p'))).rejects.toThrow()

    // The module a bundler resolves names each with its part's address in `earlier/`.
    await writePackModule(await index('parts'), dir, 'pack-earlier')
    const written = await readFile(join(dir, 'earlier.js'), 'utf8')
    expect(written).toContain('new URL("./earlier/H5P.Tiny-1.0.h5p", import.meta.url)')
    expect(written).toContain('new URL("./earlier/H5P.Tiny-1.2.h5p", import.meta.url)')
  })
})
