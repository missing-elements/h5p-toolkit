import { readFile } from 'node:fs/promises'
import { upgrades } from '@missing-elements/h5p-libraries/upgrades'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { upgradeContent } from '../lib/upgrade.mjs'

/** A pack of one library, H5P.Thing 1.10, whose steps are `steps`. */
const one = (steps: Record<string, unknown> | null) => ({
  pack: { newest: (machineName: string, major?: number) => machineName === 'H5P.Thing' && major === 1 ? { folder: 'H5P.Thing-1.10', minorVersion: 10 } : null },
  upgrades: { 'H5P.Thing-1.10': steps && (() => ({ 1: steps })) }
})
const step = (to: number) => (params: { order: number[] }, finished: (error: unknown, params?: unknown) => void) => finished(null, { ...params, order: [...params.order, to] })

afterEach(() => { vi.useRealTimers() })

describe('a move to the pack\'s minor', () => {
  it('runs the steps past the content\'s minor, lowest first as numbers, in either form, and keeps the metadata a step gives', async () => {
    const { pack, upgrades: steps } = one({
      1: step(1),
      2: { contentUpgrade: (params: { order: number[] }, finished: Function, extras: { metadata: object }) => finished(null, { ...params, order: [...params.order, 2] }, { metadata: { ...extras.metadata, title: 'Moved' } }) },
      10: step(10),
      11: step(11)
    })
    const moved = await upgradeContent(pack, steps, { library: 'H5P.Thing 1.1', params: { order: [] }, metadata: { title: 'Thing' } })
    expect(moved).toEqual({ library: 'H5P.Thing 1.10', params: { order: [2, 10] }, metadata: { title: 'Moved' }, moved: [{ path: 'type', was: 'H5P.Thing 1.1', now: 'H5P.Thing 1.10' }] })
  })

  it('moves each part, found by its shape, and then the parts in what it became; a later minor or another library stays', async () => {
    // A step that makes a part of an earlier minor, as Course Presentation's make Text parts.
    const { pack, upgrades: steps } = one({ 10: (params: Record<string, unknown>, finished: Function) => finished(null, params.top ? { ...params, inner: { library: 'H5P.Thing 1.9', params: {} } } : params) })
    const content = { items: [{ library: 'H5P.Thing 1.9', params: { top: true } }, { library: 'H5P.Thing 1.11', params: {} }, { library: 'H5P.Other 1.0', params: {} }] }
    const moved = await upgradeContent(pack, steps, { library: 'H5P.Other 1.0', params: content, metadata: {} })
    expect(moved.params).toEqual({ items: [{ library: 'H5P.Thing 1.10', params: { top: true, inner: { library: 'H5P.Thing 1.10', params: {} } } }, content.items[1], content.items[2]] })
    expect(moved.moved.map(({ path }) => path)).toEqual(['params.items[0]', 'params.items[0].params.inner'])
    // The content given is left as it was.
    expect(content.items[0]).toEqual({ library: 'H5P.Thing 1.9', params: { top: true } })
  })

  it('moves a library with no steps by its version alone', async () => {
    const { pack, upgrades: steps } = one(null)
    expect(await upgradeContent(pack, steps, { library: 'H5P.Thing 1.2', params: { a: 1 }, metadata: {} })).toMatchObject({ library: 'H5P.Thing 1.10', params: { a: 1 } })
  })

  it('refuses where the steps are not known, a step fails or never calls back; a step\'s first answer counts', async () => {
    const { pack } = one(null)
    await expect(upgradeContent(pack, {}, { library: 'H5P.Thing 1.2', params: {}, metadata: {} })).rejects.toThrow('H5P.Thing 1.2 cannot be moved to H5P.Thing 1.10: the steps of H5P.Thing-1.10 are not known here')
    const failing = one({ 5: (_: unknown, finished: Function) => finished(new Error('boom')) })
    await expect(upgradeContent(failing.pack, failing.upgrades, { library: 'H5P.Thing 1.2', params: {}, metadata: {} })).rejects.toThrow('the library\'s step to 1.5 failed: boom')
    const twice = one({ 5: (params: object, finished: Function) => { finished(null, { ...params, once: true }); throw new Error('after') } })
    expect((await upgradeContent(twice.pack, twice.upgrades, { library: 'H5P.Thing 1.2', params: {}, metadata: {} })).params).toEqual({ once: true })
    vi.useFakeTimers()
    const silent = one({ 5: () => {} })
    const waiting = expect(upgradeContent(silent.pack, silent.upgrades, { library: 'H5P.Thing 1.2', params: {}, metadata: {} })).rejects.toThrow('the library\'s step to 1.5 failed: it did not call back in 3000 ms')
    await vi.advanceTimersByTimeAsync(3000)
    await waiting
  })
})

describe('the pack\'s steps', () => {
  it('name every part, and each library\'s script gives its steps: Image Hotspots 1.11\'s rename among them', async () => {
    const index = JSON.parse(await readFile(new URL(import.meta.resolve('@missing-elements/h5p-libraries/parts/index.json')), 'utf8'))
    expect(Object.keys(upgrades).sort()).toEqual(index.libraries.map((entry: { folder: string }) => entry.folder).sort())
    for (const [folder, script] of Object.entries(upgrades)) if (script) expect(Object.keys(script({}) ?? {}), folder).not.toEqual([])
    const hotspots = upgrades['H5P.ImageHotspots-1.11']!({})!['1']!['11'] as (params: object, finished: Function) => void
    const moved = await new Promise((resolve) => hotspots({ color: '#123456' }, (_: unknown, params: unknown) => resolve(params)))
    expect(moved).toEqual({ globalColor: '#123456' })
  })
})
