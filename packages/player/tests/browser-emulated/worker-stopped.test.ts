/// <reference types="@vitest/browser-playwright" />
import { cdp } from 'vitest/browser'
import { afterEach, describe, expect, it } from 'vitest'
import '../../src/h5p-offline-player'
import type { H5PPlayerElement } from '../../src/h5p-offline-player'
import { FIXTURES, UNTRUSTED, clearPackageCaches, frameFetch, play, virtualUrl, waitForSettled } from '../browser/utils'

/**
 * A load after the browser stopped the Service Worker (#136): its block cache is gone, so the index
 * was read again, tail then head. Kept with the package now, when the host gives an `ETag`.
 */

const rangesOf = async (log: string): Promise<string[]> => (await fetch(`/counted/__log?log=${log}`)).json()

/** Plays `src`, removes the player, stops the worker, and plays it again: the second load's requests. */
async function reloadAfterStop(src: string, log: string): Promise<string[]> {
  const first = await play(src)
  const before = (await rangesOf(log)).length
  first.remove()
  await cdp().send('ServiceWorker.enable')
  await cdp().send('ServiceWorker.stopAllWorkers')
  await play(src)
  return (await rangesOf(log)).slice(before)
}

describe('a load after the browser stopped the worker', () => {
  afterEach(() => clearPackageCaches())

  it('asks the host for the probe alone when it gave a validator', async () => {
    const log = crypto.randomUUID()
    // Its index is read from the blocks the first load kept, and its files from the warm's copies.
    expect(await reloadAfterStop(`/counted/basic.h5p?log=${log}&etag=1`, log)).toEqual(['bytes=0-0'])
  })

  it('keeps a load untrusted when another player names its package as a bundle', async () => {
    const untrusted = await play(FIXTURES.untrusted, { ...UNTRUSTED, libraries: FIXTURES.libraries })
    // Another player on the page takes the same archive for its libraries, which registers it so.
    const other = document.createElement('h5p-player') as H5PPlayerElement
    other.trusted = true
    other.setAttribute('libraries', FIXTURES.untrusted)
    document.body.append(other)
    const settled = waitForSettled(other)
    other.setAttribute('src', FIXTURES.needsLibraries)
    await settled

    // The worker is stopped, as a browser does when idle, and opens the first load again.
    await cdp().send('ServiceWorker.enable')
    await cdp().send('ServiceWorker.stopAllWorkers')
    const script = await frameFetch(untrusted, virtualUrl(untrusted, 'H5P.OfflineTest-1.0/offline-test.js'))
    expect(script.status).toBe(200)
    expect(await script.text()).not.toContain('ownLibraryRan')
    expect((await frameFetch(untrusted, virtualUrl(untrusted, 'content/page.html'))).status).toBe(404)
  })

  it("keeps a bundle a bundle when another player plays its package as content", async () => {
    const trusted = await play(FIXTURES.needsLibraries, { trusted: '', libraries: FIXTURES.untrusted })
    const script = 'H5P.OfflineTest-1.0/offline-test.js'
    expect(await (await frameFetch(trusted, virtualUrl(trusted, script))).text()).toContain('ownLibraryRan')
    // The same archive, played untrusted beside it, registers the shared row as content.
    const other = document.createElement('h5p-player') as H5PPlayerElement
    other.setAttribute('libraries', FIXTURES.libraries)
    document.body.append(other)
    const settled = waitForSettled(other)
    other.setAttribute('src', FIXTURES.untrusted)
    expect(await settled).toEqual({ ok: true })

    await cdp().send('ServiceWorker.enable')
    await cdp().send('ServiceWorker.stopAllWorkers')
    // The bundle is the host's choice, made trusted: its library is served whole still.
    const again = await frameFetch(trusted, virtualUrl(trusted, script))
    expect(again.status).toBe(200)
    expect(await again.text()).toContain('ownLibraryRan')
  })

  it('reads the index again when the host gave none', async () => {
    const log = crypto.randomUUID()
    // An archive republished at the same URL keeps its package id without a validator, and old
    // blocks would send zip.js to the old offsets: the probe, then the index.
    const requests = await reloadAfterStop(`/counted/basic.h5p?log=${log}`, log)
    expect(requests[0]).toBe('bytes=0-0')
    expect(requests.length).toBeGreaterThan(1)
  })
})
