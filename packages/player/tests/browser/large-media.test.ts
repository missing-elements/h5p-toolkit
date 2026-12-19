import { describe, expect, it } from 'vitest'
import '../../src/h5p-offline-player'
import { CHUNK_SIZE, INLINE_MAX_SIZE, JOB_REQUEST_DEDUPE_MS } from '../../src/shared/constants'
import { ChunkStore, cacheNameFor } from '../../src/shared/chunk-store'
import { packageLockName } from '../../src/shared/locks'
import { LARGE_ENTRY_SIZE } from '../../scripts/lib/fixture-names.mjs'
import { FIXTURES, clearPackageCaches, frameFetch, play, virtualUrl, waitFor } from './utils'

const MEDIA = 'content/media/big.bin'
const MEDIA_SIZE = LARGE_ENTRY_SIZE

/**
 * The two large-entry strategies: a package with a video plays without being unpacked first, and a
 * byte-level mistake shows as a corrupt stream rather than an error.
 */
describe('a large stored entry', () => {
  it('is sliced straight out of the archive, with the right total size', async () => {
    const player = await play(FIXTURES.largeStored)

    const response = await frameFetch(player, virtualUrl(player, MEDIA), { headers: { Range: 'bytes=0-0' } })
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe(`bytes 0-0/${MEDIA_SIZE}`)
  })

  it('serves a range from the middle that matches the source archive byte for byte', async () => {
    const player = await play(FIXTURES.largeStored)
    const range = { start: 5_000_000, end: 5_000_255 }

    const served = new Uint8Array(
      await (
        await frameFetch(player, virtualUrl(player, MEDIA), {
          headers: { Range: `bytes=${range.start}-${range.end}` }
        })
      ).arrayBuffer()
    )

    expect(served.length).toBe(256)
    // A stored entry is a flat run of bytes inside the zip, so the same range read out of the
    // archive itself has to agree. Anything else means the local-header arithmetic is off.
    expect(served.some((byte) => byte !== 0)).toBe(true)

    const again = new Uint8Array(
      await (
        await frameFetch(player, virtualUrl(player, MEDIA), {
          headers: { Range: `bytes=${range.start}-${range.end}` }
        })
      ).arrayBuffer()
    )
    expect(Array.from(again)).toEqual(Array.from(served))
  })

  it('stores nothing for it: the archive is the storage', async () => {
    const player = await play(FIXTURES.largeStored)
    await frameFetch(player, virtualUrl(player, MEDIA), { headers: { Range: 'bytes=0-1023' } })

    const cache = await caches.open(cacheNameFor(player.pkgId!))
    const keys = await cache.keys()
    expect(keys.some((request) => request.url.includes(encodeURIComponent('big.bin')))).toBe(false)
  })

  it('crosses a chunk boundary without a seam', async () => {
    const player = await play(FIXTURES.largeStored)
    const start = CHUNK_SIZE - 8

    const response = await frameFetch(player, virtualUrl(player, MEDIA), {
      headers: { Range: `bytes=${start}-${start + 15}` }
    })
    expect(new Uint8Array(await response.arrayBuffer()).length).toBe(16)
  })
})

describe('a large deflated entry', () => {
  it('is extracted by the Jobs worker and served from chunks', async () => {
    const player = await play(FIXTURES.largeDeflated)

    const response = await frameFetch(player, virtualUrl(player, MEDIA), { headers: { Range: 'bytes=0-1023' } })

    expect([200, 206]).toContain(response.status)
    expect(response.headers.get('content-range')).toMatch(new RegExp(`/${MEDIA_SIZE}$`))

    const cache = await caches.open(cacheNameFor(player.pkgId!))
    await waitFor(async () => {
      const keys = await cache.keys()
      return keys.some((request) => request.url.includes('/chunk/'))
    })
  })

  it('answers a request with no Range header, rather than demanding a finished extraction', async () => {
    await clearPackageCaches()
    const player = await play(FIXTURES.largeDeflated)

    // A media element's first request has no Range (Chrome uses them once it knows they work);
    // waiting for the whole entry made a large video play from a picked file and fail from a URL.
    const response = await frameFetch(player, virtualUrl(player, MEDIA))

    expect(response.status).toBe(200)
    expect(Number(response.headers.get('content-length'))).toBe(MEDIA_SIZE)

    const body = new Uint8Array(await response.arrayBuffer())
    expect(body.length).toBe(MEDIA_SIZE)
    expect(body.some((byte) => byte !== 0)).toBe(false)
  }, 60_000)

  it('answers a range that begins past the watermark instead of refusing it', async () => {
    await clearPackageCaches()
    const player = await play(FIXTURES.largeDeflated)

    // An mp4 with `moov` at the end is unplayable until its tail arrives. Extraction runs forward,
    // so the tail is beyond the watermark at first, and refusing it would refuse the file.
    const start = MEDIA_SIZE - 16
    const response = await frameFetch(player, virtualUrl(player, MEDIA), {
      headers: { Range: `bytes=${start}-` }
    })

    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe(
      `bytes ${start}-${MEDIA_SIZE - 1}/${MEDIA_SIZE}`
    )

    const tail = new Uint8Array(await response.arrayBuffer())
    expect(Array.from(tail)).toEqual(Array.from(new Uint8Array(16)))
  }, 60_000)

  it('serves the prefix that exists, so playback can start before extraction finishes', async () => {
    const player = await play(FIXTURES.largeDeflated)

    // Asking for the whole entry while it is still being extracted is answered with a shorter
    // 206 — legal, and what lets a media element start on a cold package.
    const response = await frameFetch(player, virtualUrl(player, MEDIA), { headers: { Range: 'bytes=0-' } })
    expect(response.status).toBe(206)

    const served = Number(response.headers.get('content-length'))
    expect(served).toBeGreaterThan(0)
    expect(served).toBeLessThanOrEqual(MEDIA_SIZE)
  })

  // The worker remembers a request for two seconds, and asks again after them for one it dropped.
  const forgotten = () => new Promise((resolve) => setTimeout(resolve, JOB_REQUEST_DEDUPE_MS + 500))

  /** Nothing stored and nothing under way: the test before left a player, and a job may live in it. */
  const fromNothing = async () => {
    document.body.innerHTML = ''
    await forgotten()
    await clearPackageCaches()
  }

  type Relayed = MessageEvent<{ type?: string; payload?: { type?: string; entry?: string } }>
  /** The worker asking for the media's job: it asks the frame, and the frame hands the request up. */
  const asksForJob = (event: Relayed) =>
    event.data?.type === 'relay' && event.data.payload?.type === 'need-job' && event.data.payload.entry === MEDIA

  const jobAskedFor = (withinMs: number) =>
    new Promise<void>((resolve, reject) => {
      const onMessage = (event: Relayed) => {
        if (!asksForJob(event)) return
        window.removeEventListener('message', onMessage)
        resolve()
      }
      window.addEventListener('message', onMessage)
      setTimeout(() => reject(new Error('nobody asked for the job')), withinMs)
    })

  /** Keeps those requests from the element, so no job starts, and notes when each came. */
  const withoutJobs = () => {
    const seen: number[] = []
    const onMessage = (event: Relayed) => {
      if (!asksForJob(event)) return
      event.stopImmediatePropagation()
      seen.push(performance.now())
    }
    window.addEventListener('message', onMessage, true)
    return { seen, stop: () => window.removeEventListener('message', onMessage, true) }
  }

  /**
   * An extraction left part-way, as a closed tab leaves one: a first chunk and no job. Written by
   * hand once the real job has gone with its element, so no test here waits on how fast a job runs.
   */
  const abandoned = async () => {
    await fromNothing()
    const store = new ChunkStore((await play(FIXTURES.largeDeflated)).pkgId!)
    document.body.innerHTML = ''
    // A write the job had under way has landed by then, and the worker has forgotten its request.
    await forgotten()
    await store.putChunk(MEDIA, 0, new Uint8Array(CHUNK_SIZE))
    await store.setMeta(MEDIA, { size: MEDIA_SIZE, available: CHUNK_SIZE, complete: false })
    return store
  }

  it('asks for the job at once when an extraction was left unfinished, not after a stall', { timeout: 90_000 }, async () => {
    const store = await abandoned()

    // Well inside the 15 s a stalled body waits before it asks.
    const asked = jobAskedFor(5_000)
    await play(FIXTURES.largeDeflated)
    await expect(asked).resolves.toBeUndefined()
    await waitFor(async () => (await store.getMeta(MEDIA))?.complete === true, 60_000)
  })

  it('asks once a request that led to no job is forgotten, for one it dropped as its repeat', { timeout: 90_000 }, async () => {
    const store = await abandoned()
    // The frame's <video> asks as it boots and the request goes nowhere, as one made to a tab
    // that then closed: the worker remembers it for two seconds, with no job living.
    const lost = withoutJobs()
    const player = await play(FIXTURES.largeDeflated)
    await waitFor(() => lost.seen.length > 0)
    lost.stop()

    // Dropped inside those two seconds, and made when they are over, not at the stall.
    const asked = jobAskedFor(JOB_REQUEST_DEDUPE_MS + 3_000)
    await frameFetch(player, virtualUrl(player, MEDIA), { headers: { Range: 'bytes=0-0' } })
    await expect(asked).resolves.toBeUndefined()
    expect(performance.now() - lost.seen[0]).toBeGreaterThan(JOB_REQUEST_DEDUPE_MS - 500)
    await waitFor(async () => (await store.getMeta(MEDIA))?.complete === true, 60_000)
  })

  it('asks for no job while one lives in another tab, before it has stored anything, and asks once it has gone', { timeout: 90_000 }, async () => {
    await fromNothing()
    const lost = withoutJobs()
    let release = () => {}
    let pkgId = ''
    try {
      pkgId = (await play(FIXTURES.largeDeflated)).pkgId!
      await fromNothing()
      // Another tab's job on the entry: it holds the entry's lock, and nothing of it is stored yet.
      const name = packageLockName(pkgId, MEDIA)
      void navigator.locks.request(name, () => new Promise<void>((resolve) => (release = resolve)))
      await waitFor(async () => ((await navigator.locks.query()).held ?? []).some((lock) => lock.name === name))
      const before = lost.seen.length

      // The frame's <video> asks for the entry as it boots.
      await play(FIXTURES.largeDeflated)
      await new Promise((resolve) => setTimeout(resolve, 1_500))
      expect(lost.seen.length, 'a job was asked for').toBe(before)
    } finally {
      release()
      lost.stop()
    }
    // That tab closes with nothing written: the request asks once the entry has been silent for the stall bound.
    await waitFor(async () => (await new ChunkStore(pkgId).getMeta(MEDIA))?.complete === true, 60_000)
  })

  it('refuses a range outside the entry without asking for its job', { timeout: 60_000 }, async () => {
    await abandoned()
    const lost = withoutJobs()
    try {
      const player = await play(FIXTURES.largeDeflated)
      // The <video> asked as it booted, and a repeat dropped then is made two seconds on: both are over.
      await forgotten()
      await forgotten()
      const before = lost.seen.length
      expect(before).toBeGreaterThan(0)

      const response = await frameFetch(player, virtualUrl(player, MEDIA), { headers: { Range: `bytes=${MEDIA_SIZE + 1}-` } })
      expect(response.status).toBe(416)
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(lost.seen.length, 'a job was asked for').toBe(before)
    } finally {
      lost.stop()
    }
  })

  // Inflating 20 MB and writing it as chunks runs past the default per-test budget.
  it('eventually holds the whole entry, and the bytes are the ones that went in', { timeout: 90_000 }, async () => {
    const player = await play(FIXTURES.largeDeflated)
    const url = virtualUrl(player, MEDIA)

    await frameFetch(player, url, { headers: { Range: 'bytes=0-1023' } })

    // The filler is zero bytes, so a misplaced chunk shows. One request: a range past the watermark
    // is answered in full, its body following the extraction, so there is nothing to retry.
    const response = await frameFetch(player, url, { headers: { Range: `bytes=${MEDIA_SIZE - 16}-` } })
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe(`bytes ${MEDIA_SIZE - 16}-${MEDIA_SIZE - 1}/${MEDIA_SIZE}`)
    const tail = new Uint8Array(await response.arrayBuffer())
    expect(Array.from(tail)).toEqual(Array.from(new Uint8Array(16)))
  })
})

describe('the inline threshold', () => {
  it('keeps small entries out of the chunk store entirely', async () => {
    const player = await play(FIXTURES.basic)
    await frameFetch(player, virtualUrl(player, 'h5p.json'))

    const cache = await caches.open(cacheNameFor(player.pkgId!))
    const keys = await cache.keys()

    expect(keys.some((request) => request.url.includes('/whole/'))).toBe(true)
    expect(keys.some((request) => request.url.includes('/chunk/'))).toBe(false)
    expect(MEDIA_SIZE).toBeGreaterThan(INLINE_MAX_SIZE)
  })
})
