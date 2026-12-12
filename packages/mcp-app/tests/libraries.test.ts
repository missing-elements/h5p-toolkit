import { earlier } from '@missing-elements/h5p-libraries/earlier'
import { pack as installPack } from '@missing-elements/h5p-libraries/install'
import type { PackLibrary } from '@missing-elements/h5p-libraries'
import { describe, expect, it } from 'vitest'
import { MADE_BEFORE, pinned } from '../play/libraries'
import { librariesFrom, librariesFromFragment, librariesOfSource } from '../play/source'

/**
 * The libraries a card plays with (#392): those it was made with, from the pack or the folders
 * earlier packs had, and what the play page takes as a card's word on them.
 */

const install = installPack.libraries
const folders = (libraries: readonly PackLibrary[]) => libraries.map(({ folder }) => folder)
const part = (folder: string, extra: Partial<PackLibrary> = {}): PackLibrary => {
  const [, machineName, major, minor] = /^(.+)-(\d+)\.(\d+)$/.exec(folder)!
  return { folder, machineName: machineName!, majorVersion: Number(major), minorVersion: Number(minor), patchVersion: 0, size: 1, sha256: '0', url: `https://pack.example/${folder}.h5p`, ...extra }
}

describe('a card\'s libraries', () => {
  it('change nothing where the pack plays each at the minor the card names', () => {
    expect(pinned(install, earlier.libraries, ['H5P.ImageHotspots-1.11', 'H5P.Text-1.1'])).toBeNull()
    expect(pinned(install, earlier.libraries, ['H5P.Nothing-1.0'])).toBeNull()
  })

  it('pin a minor the pack carries beside a newer one, which then plays and is no longer carried only for an H5P site', () => {
    const packs = pinned(install, earlier.libraries, ['H5P.ImageHotspots-1.10'])!
    expect(folders(packs.play.libraries)).toContain('H5P.ImageHotspots-1.10')
    expect(folders(packs.install.libraries)).not.toContain('H5P.ImageHotspots-1.11')
    expect(packs.install.libraries.find(({ folder }) => folder === 'H5P.ImageHotspots-1.10')!.installOnly).toBeUndefined()
    // The rest is the pack's, as it was.
    expect(packs.play.libraries.length).toBe(installPack.libraries.filter(({ installOnly }) => !installOnly).length)
  })

  it('come from the earlier folders where the pack no longer has them, an older minor kept beside for the upload check', () => {
    const pack = [part('H5P.Tiny-1.3'), part('H5P.Tiny-1.1', { installOnly: true }), part('H5PEditor.Tiny-1.0', { installOnly: true })]
    const kept = [part('H5P.Tiny-1.2'), part('H5P.Tiny-1.0'), part('H5P.Gone-1.0')]
    const packs = pinned(pack, kept, ['H5P.Tiny-1.2'])!
    expect(folders(packs.play.libraries)).toEqual(['H5P.Tiny-1.2', 'H5P.Gone-1.0'])
    expect(folders(packs.install.libraries).sort()).toEqual(['H5P.Gone-1.0', 'H5P.Tiny-1.0', 'H5P.Tiny-1.1', 'H5P.Tiny-1.2', 'H5PEditor.Tiny-1.0'])
    expect(packs.install.libraries.filter(({ installOnly }) => installOnly).map(({ folder }) => folder).sort()).toEqual(['H5P.Tiny-1.0', 'H5P.Tiny-1.1', 'H5PEditor.Tiny-1.0'])
  })

  it('of a card made before cards named them are each in the pack or kept, at their minor', () => {
    const known = new Set(folders([...install, ...earlier.libraries]))
    expect(MADE_BEFORE.length).toBeGreaterThan(100)
    expect(MADE_BEFORE.filter((folder) => !known.has(folder))).toEqual([])
  })

  it('are taken from a card as folders, or the word for a card made before, and nothing else', () => {
    expect(librariesFrom(['H5P.ImageHotspots-1.10', 'H5P.Text-1.1'])).toEqual(['H5P.ImageHotspots-1.10', 'H5P.Text-1.1'])
    expect(librariesFrom('H5P.ImageHotspots-1.10,H5P.Text-1.1')).toEqual(['H5P.ImageHotspots-1.10', 'H5P.Text-1.1'])
    expect(librariesFrom('before')).toBe('before')
    for (const given of [null, undefined, '', [], ['H5P.Text'], ['../H5P.Text-1.1'], [7], 'H5P.Text-1.1,', Array(501).fill('H5P.Text-1.1')]) expect(librariesFrom(given), JSON.stringify(given)).toBeNull()
    expect(librariesFromFragment('#source=abc&libraries=H5P.Text-1.1')).toEqual(['H5P.Text-1.1'])
    expect(librariesFromFragment('#source=abc&libraries=before&links=x')).toBe('before')
    expect(librariesFromFragment('#source=abc')).toBeNull()
    // A source written into the link as JSON takes the rest of the fragment.
    expect(librariesFromFragment('#source={"a":1}&libraries=H5P.Text-1.1')).toBeNull()
  })

  it('are taken from a source\'s builtWith, a list or the type alone, and nothing else', () => {
    const type = 'H5P.ImageHotspots'
    expect(librariesOfSource({ type, builtWith: ['H5P.ImageHotspots 1.10', 'H5P.Text 1.1'] })).toEqual(['H5P.ImageHotspots-1.10', 'H5P.Text-1.1'])
    expect(librariesOfSource({ type, builtWith: 'H5P.ImageHotspots 1.10' })).toEqual(['H5P.ImageHotspots-1.10'])
    // Led by another type, the type changed by hand: the build names it anew, and nothing is pinned.
    const others = [{ builtWith: ['H5P.ImageHotspots 1.10'] }, { type: 'H5P.TrueFalse', builtWith: ['H5P.ImageHotspots 1.10', 'H5P.Question 1.4'] }, { type, builtWith: ['H5P.Text 1.1', 'H5P.ImageHotspots 1.10'] }]
    for (const given of [null, 'text', {}, { type, builtWith: [] }, { type, builtWith: 'before' }, { type, builtWith: ['H5P.ImageHotspots'] }, { type, builtWith: ['H5P.ImageHotspots 1.10', 7] }, { type: '../H5P.Text', builtWith: ['../H5P.Text 1.1'] }, ...others]) {
      expect(librariesOfSource(given), JSON.stringify(given)).toBeNull()
    }
  })
})
