import { LARGE_ENTRY_SIZE } from '../../scripts/lib/fixture-names.mjs'
import { describe, expect, it } from 'vitest'
import '../../src/h5p-offline-player'
import type { H5PPlayerElement, PlayerProgressDetail, ReadyDetail } from '../../src/h5p-offline-player'
import { FIXTURES, clearPackageCaches, createPlayer, frameFetch, frameWindow, play, pressComplete, virtualUrl, waitForEvent, waitForSettled } from './utils'

/**
 * Without `Range` the whole archive comes down before its central directory is read; the forward
 * index takes entries from local headers meanwhile: a libraries-first package boots, requests wait.
 */

/** 20 MB at 4 MB/s: about five seconds, long enough to watch the player get ahead of it. */
const THROTTLED = `${FIXTURES.noRangeLargeStored}?throttle=4000000`

function watchDownload(player: H5PPlayerElement): () => number {
  let fraction = 0
  player.addEventListener('progress', (event: Event) => {
    const detail = (event as unknown as CustomEvent<PlayerProgressDetail>).detail
    if (detail.phase === 'download' && detail.fraction !== null) fraction = detail.fraction
  })
  return () => fraction
}

describe('a host that ignores Range', () => {
  it('lets a held statement go, without its revision, when the page is hidden', async () => {
    await clearPackageCaches()
    const player = createPlayer()
    const settled = waitForSettled(player, 60_000)
    player.setAttribute('src', `${THROTTLED}&case=hidden`)
    expect(await settled).toEqual({ ok: true })
    expect(player.revision).toBeNull()

    const statements: Array<{ context?: { revision?: string; platform?: string } }> = []
    player.addEventListener('xapi', (event) => {
      statements.push((event as unknown as CustomEvent<{ statement: (typeof statements)[number] }>).detail.statement)
    })
    pressComplete(player)
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(statements).toHaveLength(0)

    // The tab closing, or hidden on a phone and never shown again: the record goes out now.
    window.dispatchEvent(new Event('pagehide'))
    expect(statements).toHaveLength(1)
    expect(statements[0].context?.revision).toBeUndefined()
    expect(statements[0].context?.platform).toMatch(/^h5p-offline-player /)
  })

  it('holds a statement sent before the download ends until the revision is known', async () => {
    await clearPackageCaches()
    const player = createPlayer()
    const downloaded = watchDownload(player)
    const settled = waitForSettled(player, 60_000)
    player.setAttribute('src', THROTTLED)
    expect(await settled).toEqual({ ok: true })

    // Booted from the forward index: there is no central directory yet, so no fingerprint.
    expect(downloaded()).toBeLessThan(1)
    expect(player.revision).toBeNull()

    const statements: Array<{ revision?: string; downloaded: number }> = []
    player.addEventListener('xapi', (event) => {
      const { statement } = (event as unknown as CustomEvent<{ statement: { context?: { revision?: string } } }>).detail
      statements.push({ revision: statement.context?.revision, downloaded: downloaded() })
    })
    const arrived = waitForEvent(player, 'xapi', 30_000)
    pressComplete(player)
    await arrived
    // Released only once the archive was whole, and with the revision the element now reports.
    expect(statements[0].downloaded).toBe(1)
    expect(statements[0].revision).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(statements[0].revision).toBe(player.revision)
  })

  it('lets statements go at once once the download has failed, and stays failed on a late ready', async () => {
    await clearPackageCaches()
    const player = createPlayer()
    const settled = waitForSettled(player, 60_000)
    // Booted from the forward index, then the link drops halfway through the media.
    player.setAttribute('src', `${THROTTLED}&case=cut&cut=${LARGE_ENTRY_SIZE / 2}`)
    expect(await settled).toEqual({ ok: true })
    await waitForEvent(player, 'error', 60_000)
    expect(player.state).toBe('error')

    const statements: unknown[] = []
    player.addEventListener('xapi', (event) => statements.push(event))
    pressComplete(player)
    // No revision will come now, so nothing waits for one.
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(statements).toHaveLength(1)

    // The frame booted before the failure says `ready` late, from its own realm as its runtime would.
    let readies = 0
    player.addEventListener('ready', () => readies++)
    type Realm = Window & { Function: FunctionConstructor }
    const say = new (frameWindow(player) as Realm).Function('message', 'parent.postMessage(message, location.origin)')
    say({ channel: 'h5p-player', type: 'ready', pkgId: player.pkgId })
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(readies).toBe(0)
    expect(player.state).toBe('error')
    // Its frame would go on asking a host that drops the link for what never came.
    player.remove()
  })

  it('boots from the forward index while the archive is still downloading', async () => {
    await clearPackageCaches()
    const player = createPlayer()
    const downloaded = watchDownload(player)
    const settled = waitForSettled(player, 60_000)
    const ready = waitForEvent<ReadyDetail>(player, 'ready', 60_000)
    player.setAttribute('src', THROTTLED)

    expect(await settled).toEqual({ ok: true })
    // Ready with the media still on its way: the libraries had arrived, and that was enough.
    expect(downloaded()).toBeLessThan(1)
    // The manifest was read by then, so `ready` names it; the build waits for the central directory.
    const { detail } = await ready
    expect(detail.metadata).toMatchObject({ title: 'Offline player test', mainLibrary: 'H5P.OfflineTest' })
    expect(player.metadata).toEqual(detail.metadata)
    expect(detail.revision).toBeNull()

    // A file in a folder that has finished arriving is refused at once, not after the download.
    const started = Date.now()
    const missing = await frameFetch(player, virtualUrl(player, 'H5P.OfflineTest-1.0/nope.js'))
    expect(missing.status).toBe(404)
    expect(Date.now() - started).toBeLessThan(2_000)

    // The media is waited for, not refused: the answer comes when it has arrived.
    const media = await frameFetch(player, virtualUrl(player, 'content/media/big.bin'))
    expect(media.status).toBe(200)
    expect(Number(media.headers.get('content-length'))).toBe(LARGE_ENTRY_SIZE)

    if (downloaded() < 1) await waitForEvent<PlayerProgressDetail>(player, 'progress', 30_000, (detail) => detail.phase === 'download' && detail.fraction === 1)
    // The real index has taken over by now; everything still answers.
    expect((await frameFetch(player, virtualUrl(player, 'h5p.json'))).status).toBe(200)
  })

  it('plays an archive whose every entry carries a data descriptor', async () => {
    await clearPackageCaches()
    const player = await play(FIXTURES.noRangeStreamed)

    const json = await frameFetch(player, virtualUrl(player, 'h5p.json'))
    expect(json.status).toBe(200)
    expect(((await json.json()) as { title: string }).title).toBeDefined()
  })

  it('still plays a small archive from such a host exactly as before', async () => {
    await clearPackageCaches()
    const player = await play(FIXTURES.noRangeBasic)
    expect(player.state).toBe('ready')
  })
})
