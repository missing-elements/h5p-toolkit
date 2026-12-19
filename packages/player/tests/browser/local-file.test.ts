import { describe, expect, it } from 'vitest'
import jobsWorkerSource from 'virtual:h5p-jobs-worker'
import '../../src/h5p-offline-player'
import { H5PPlayerElement } from '../../src/h5p-offline-player'
import { cacheNameFor } from '../../src/shared/chunk-store'
import { filePkgId } from '../../src/shared/pkg-id'
import type { FromJobsMessage } from '../../src/shared/protocol'
import { FIXTURES, createPlayer, frameDocument, pressComplete, waitForEvent, waitForSettled } from './utils'

/**
 * The local-file adapter, the path after downloading by hand from a host without CORS. A `File`
 * handle cannot be persisted, so the worker cannot rebuild its source on its own.
 */
describe('playing a picked file', () => {
  const pickFile = async (fixture: string, name = 'picked.h5p') => {
    const bytes = await (await fetch(fixture)).arrayBuffer()
    return new File([bytes], name, { type: 'application/zip', lastModified: 1700000000000 })
  }

  it('plays a File set on the element', async () => {
    const player = createPlayer()
    const settled = waitForSettled(player)
    player.file = await pickFile(FIXTURES.basic)

    const result = await settled
    expect(result.ok).toBe(true)
    expect(frameDocument(player).querySelector('.h5p-offline-test')).toBeTruthy()
  })

  it('plays a File the page set before the element was defined, and takes the other properties set then', async () => {
    // A page that renders the tag and sets it up while the player's module is still loading: until
    // the tag is defined the values are plain properties of the object, in front of the accessors.
    const tag = `h5p-player-late-${Date.now()}`
    document.body.innerHTML = ''
    const player = document.createElement(tag) as H5PPlayerElement
    player.setAttribute('trusted', '')
    player.style.height = '400px'
    const user = { name: 'Ada', mail: 'ada@example.org' }
    Object.assign(player, { file: await pickFile(FIXTURES.basic), user, resume: 'host', userData: [] })
    document.body.append(player)

    const settled = waitForSettled(player)
    customElements.define(tag, class extends H5PPlayerElement {})

    expect((await settled).ok).toBe(true)
    expect(frameDocument(player).querySelector('.h5p-offline-test')).toBeTruthy()
    expect([player.user, player.resume, player.userData]).toEqual([user, 'host', []])
    // Handed to the accessors, each of them: a value set from now on reaches them too.
    for (const key of ['file', 'user', 'resume', 'userData']) expect(Object.keys(player)).not.toContain(key)
    expect(player.getAttribute('resume')).toBe('host')
    player.resume = 'off'
    expect(player.hasAttribute('resume')).toBe(false)
  })

  it('plays the src a page set after a File before the element was defined, as a new src wins', async () => {
    const tag = `h5p-player-late-${Date.now()}`
    document.body.innerHTML = ''
    const player = document.createElement(tag) as H5PPlayerElement
    player.setAttribute('trusted', '')
    player.style.height = '400px'
    Object.assign(player, { file: await pickFile(FIXTURES.basic) })
    Object.assign(player, { src: FIXTURES.english })
    document.body.append(player)

    const settled = waitForSettled(player)
    customElements.define(tag, class extends H5PPlayerElement {})

    expect((await settled).ok).toBe(true)
    expect(player.file).toBeNull()
    expect(player.source?.type).not.toBe('file')
  })

  it('plays the src set after a File while the element was out of the document, as a new src wins', async () => {
    document.body.innerHTML = ''
    const player = document.createElement('h5p-player') as H5PPlayerElement
    player.setAttribute('trusted', '')
    player.style.height = '400px'
    player.file = await pickFile(FIXTURES.basic)
    player.src = FIXTURES.english
    const settled = waitForSettled(player)
    document.body.append(player)

    expect((await settled).ok).toBe(true)
    expect(player.file).toBeNull()
    expect(player.source?.type).not.toBe('file')
  })

  it('plays a File set before the element was defined over the src its markup named first', async () => {
    const tag = `h5p-player-late-${Date.now()}`
    document.body.innerHTML = ''
    const player = document.createElement(tag) as H5PPlayerElement
    player.setAttribute('trusted', '')
    player.setAttribute('src', FIXTURES.english)
    player.style.height = '400px'
    Object.assign(player, { file: await pickFile(FIXTURES.basic) })
    document.body.append(player)

    const settled = waitForSettled(player)
    customElements.define(tag, class extends H5PPlayerElement {})

    expect((await settled).ok).toBe(true)
    expect(player.source?.type).toBe('file')
  })

  it('gives the same file the same id, so its cached entries are found again', async () => {
    const file = await pickFile(FIXTURES.basic)

    const first = createPlayer()
    const firstSettled = waitForSettled(first)
    first.file = file
    await firstSettled

    const second = createPlayer()
    const secondSettled = waitForSettled(second)
    second.file = await pickFile(FIXTURES.basic)
    await secondSettled

    expect(second.pkgId).toBe(first.pkgId)
  })

  it('names one activity in its statements, however often the file is played', async () => {
    const ids: string[] = []
    for (let play = 0; play < 2; play += 1) {
      const player = createPlayer()
      const settled = waitForSettled(player)
      player.file = await pickFile(FIXTURES.basic)
      expect((await settled).ok).toBe(true)
      const xapi = waitForEvent<{ statement: { object?: { id?: string } } }>(player, 'xapi')
      pressComplete(player)
      ids.push(String((await xapi).detail.statement.object?.id))
    }
    // Each play is a load of its own, with a key of its own in the frame's URLs.
    expect(ids[1]).toBe(ids[0])
    expect(new URL(ids[0]).origin).toBe(location.origin)
  })

  it('separates two files that differ only in name', async () => {
    const first = createPlayer()
    const firstSettled = waitForSettled(first)
    first.file = await pickFile(FIXTURES.basic, 'one.h5p')
    await firstSettled

    const second = createPlayer()
    const secondSettled = waitForSettled(second)
    second.file = await pickFile(FIXTURES.basic, 'two.h5p')
    await secondSettled

    expect(second.pkgId).not.toBe(first.pkgId)
  })

  // Where the worker cannot read the File (WebKit, framed by another site: #309), the page stores
  // it whole; the copy is read then, and here a File of the same id but blank bytes proves it.
  it('plays a picked file from the copy stored for it, without reading the File', async () => {
    const real = await pickFile(FIXTURES.basic, 'stored-copy.h5p')
    const pkgId = await filePkgId(real)
    await caches.delete(cacheNameFor(pkgId))
    const url = URL.createObjectURL(new Blob([jobsWorkerSource], { type: 'text/javascript' }))
    const jobs = new Worker(url)
    try {
      const ended = new Promise<FromJobsMessage>((resolve) =>
        jobs.addEventListener('message', (event: MessageEvent<FromJobsMessage>) => {
          if (event.data?.pkgId === pkgId && event.data.type !== 'progress') resolve(event.data)
        })
      )
      const source = { type: 'file', name: real.name, size: real.size, lastModified: real.lastModified } as const
      jobs.postMessage({ type: 'download', pkgId, source, file: real })
      expect(await ended).toMatchObject({ type: 'done' })

      const player = createPlayer()
      const settled = waitForSettled(player)
      player.file = new File([new Uint8Array(real.size)], real.name, { type: 'application/zip', lastModified: real.lastModified })
      expect((await settled).ok).toBe(true)
      expect(frameDocument(player).querySelector('.h5p-offline-test')).toBeTruthy()
    } finally {
      jobs.terminate()
      URL.revokeObjectURL(url)
      await caches.delete(cacheNameFor(pkgId))
    }
  })

  it('reports a bad archive rather than hanging on it', async () => {
    const player = createPlayer()
    const settled = waitForSettled(player)
    player.file = await pickFile(FIXTURES.notH5P)

    const result = await settled
    expect(result).toMatchObject({ ok: false, detail: { code: 'bad-archive' } })
  })
})
