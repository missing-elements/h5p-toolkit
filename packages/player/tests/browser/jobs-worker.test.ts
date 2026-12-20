import { FIXTURES, waitFor } from './utils'
import { afterAll, describe, expect, it } from 'vitest'
import jobsWorkerSource from 'virtual:h5p-jobs-worker'
import { ARCHIVE_ENTRY } from '../../src/shared/constants'
import { ChunkStore, cacheNameFor, onWatermark } from '../../src/shared/chunk-store'
import { packageLockName } from '../../src/shared/locks'
import type { EntryLocation, FromJobsMessage, SourceDescriptor, ToJobsMessage } from '../../src/shared/protocol'
import { openSource } from '../../src/shared/source'
import { PackageReader, locationOf } from '../../src/sw/package-reader'

/**
 * The Jobs worker driven directly, without an element: its other tests cover the happy path, this
 * the message-ordering cases that only show when two messages land in the same breath.
 */

const PKG = 'jobs-worker-race-test'
const source = {
  type: 'chunked',
  url: new URL(FIXTURES.noRangeLargeStored, location.href).href,
  size: null
} as const

function spawn() {
  const url = URL.createObjectURL(new Blob([jobsWorkerSource], { type: 'text/javascript' }))
  const worker = new Worker(url)

  const next = (accept: (message: FromJobsMessage) => boolean, timeoutMs = 20_000) =>
    new Promise<FromJobsMessage>((resolve, reject) => {
      const timer = setTimeout(() => {
        worker.removeEventListener('message', onMessage)
        reject(new Error('The Jobs worker never answered'))
      }, timeoutMs)
      const onMessage = (event: MessageEvent<FromJobsMessage>) => {
        if (!accept(event.data)) return
        clearTimeout(timer)
        worker.removeEventListener('message', onMessage)
        resolve(event.data)
      }
      worker.addEventListener('message', onMessage)
    })

  return {
    post: (message: ToJobsMessage) => worker.postMessage(message),
    next,
    /** Hears every message until the returned function is called. */
    listen: (onMessage: (message: FromJobsMessage) => void) => {
      const handler = (event: MessageEvent<FromJobsMessage>) => onMessage(event.data)
      worker.addEventListener('message', handler)
      return () => worker.removeEventListener('message', handler)
    },
    dispose: () => {
      worker.terminate()
      URL.revokeObjectURL(url)
    }
  }
}

/** A `range-http` descriptor for a fixture, with its size read off the dev server. */
async function rangeSource(path: string) {
  const url = new URL(path, location.href).href
  const response = await fetch(url, { headers: { Range: 'bytes=0-' }, cache: 'no-store' })
  const size = Number(response.headers.get('content-length'))
  await response.body?.cancel()
  return { type: 'range-http', url, size } as const
}

/**
 * What the Service Worker tells the Jobs worker about an entry: the worker has no index of its
 * own, so a test that posts an extraction has to say where the entry is, as the server would.
 */
async function locate(pkgId: string, source: SourceDescriptor, names: string[]): Promise<Record<string, EntryLocation>> {
  const reader = await PackageReader.open(pkgId, await openSource(pkgId, source), { requireLibraries: false })
  return Object.fromEntries(
    names.map((name) => {
      const located = reader.get(name)
      if (!located) throw new Error(`${name} is not in ${source.type === 'file' ? 'the file' : source.url}`)
      return [name, locationOf(located.entry)]
    })
  )
}

describe('the Jobs worker', () => {
  afterAll(() => caches.delete(cacheNameFor(PKG)))

  it('extracts one entry at a time, demand before prefetch, and a repeated demand jumps the queue', { timeout: 60_000 }, async () => {
    const one = 'jobs-worker-queue-one'
    const two = 'jobs-worker-queue-two'
    await caches.delete(cacheNameFor(one))
    await caches.delete(cacheNameFor(two))
    const first = await rangeSource(FIXTURES.largeDeflated)
    const second = await rangeSource(FIXTURES.segmented)
    const jobs = spawn()
    const finished: string[] = []
    const started = new Set<string>()
    let overlap = false

    try {
      let allDone = () => {}
      const finishedAll = new Promise<void>((resolve) => {
        allDone = resolve
      })
      const unlisten = jobs.listen((message) => {
        if (message.type === 'progress' && message.entry) {
          started.add(`${message.pkgId}:${message.entry}`)
          // Progress from a second entry while the first is still going would be two inflates at once.
          if (started.size > finished.length + 1) overlap = true
        }
        if (message.type === 'done' && message.entry) {
          finished.push(`${message.pkgId}:${message.entry}`)
          if (finished.length === 3) allDone()
        }
      })

      // A demand, then two prefetches, then demand for the last one: it goes ahead of the other prefetch.
      const inOne = await locate(one, first, ['content/media/big.bin', 'content/media/unused.bin'])
      const inTwo = await locate(two, second, ['content/media/big.bin'])
      const big = 'content/media/big.bin'
      const unused = 'content/media/unused.bin'
      jobs.post({ type: 'extract', pkgId: one, entry: big, location: inOne[big], source: first })
      jobs.post({ type: 'extract', pkgId: one, entry: unused, location: inOne[unused], source: first, prefetch: true })
      jobs.post({ type: 'extract', pkgId: two, entry: big, location: inTwo[big], source: second, prefetch: true })
      jobs.post({ type: 'extract', pkgId: two, entry: big, location: inTwo[big], source: second })

      await Promise.race([
        finishedAll,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`only ${finished.length} extractions finished`)), 50_000))
      ])
      unlisten()

      expect(finished).toEqual([`${one}:content/media/big.bin`, `${two}:content/media/big.bin`, `${one}:content/media/unused.bin`])
      expect(overlap).toBe(false)
    } finally {
      jobs.dispose()
      await caches.delete(cacheNameFor(one))
      await caches.delete(cacheNameFor(two))
    }
  })

  it('fails an entry that inflates past the size its archive declares, and keeps none of it', { timeout: 30_000 }, async () => {
    const pkgId = 'jobs-worker-declared-size-test'
    await caches.delete(cacheNameFor(pkgId))
    const packaged = await rangeSource(FIXTURES.largeDeflated)
    const big = 'content/media/big.bin'
    const { [big]: location } = await locate(pkgId, packaged, [big])
    const jobs = spawn()
    try {
      const ended = jobs.next((message) => message.pkgId === pkgId && message.type !== 'progress')
      // What the server would say of an archive whose index understates the entry.
      jobs.post({ type: 'extract', pkgId, entry: big, location: { ...location, size: 1024 * 1024 }, source: packaged })

      expect(await ended).toMatchObject({ type: 'failed', entry: big, code: 'bad-archive', message: expect.stringContaining(big) })
      const store = new ChunkStore(pkgId)
      expect(await store.getMeta(big)).toMatchObject({ available: 0, complete: false, error: { code: 'bad-archive' } })
      expect(await store.getChunk(big, 0)).toBeUndefined()
    } finally {
      jobs.dispose()
      await caches.delete(cacheNameFor(pkgId))
    }
  })

  it('records a failed extraction before it lets go of the entry, so the job that takes it next finds the failure', { timeout: 30_000 }, async () => {
    const pkgId = 'jobs-worker-failure-under-lock-test'
    await caches.delete(cacheNameFor(pkgId))
    const packaged = await rangeSource(FIXTURES.largeDeflated)
    const big = 'content/media/big.bin'
    const { [big]: location } = await locate(pkgId, packaged, [big])
    const name = packageLockName(pkgId, big)
    const queued = async () => ((await navigator.locks.query()).pending ?? []).some((lock) => lock.name === name)
    const jobs = spawn()
    let open = () => {}
    try {
      // Held here first, so the job queues for the entry, and what takes it after the job is known.
      const held = navigator.locks.request(name, () => new Promise<void>((resolve) => (open = resolve)))
      jobs.post({ type: 'extract', pkgId, entry: big, location: { ...location, size: 1024 * 1024 }, source: packaged })
      await waitFor(queued)
      const next = navigator.locks.request(name, () => new ChunkStore(pkgId).getMeta(big))
      open()
      await held

      // As another tab's job would: the failure is there the moment the lock is, not a moment later.
      expect(await next).toMatchObject({ error: { code: 'bad-archive' } })
    } finally {
      open()
      jobs.dispose()
      await caches.delete(cacheNameFor(pkgId))
    }
  })

  it('leaves a fresh failure to its back-off, though its extraction is asked for again at once', { timeout: 30_000 }, async () => {
    const pkgId = 'jobs-worker-fresh-failure-test'
    await caches.delete(cacheNameFor(pkgId))
    const packaged = await rangeSource(FIXTURES.largeDeflated)
    const big = 'content/media/big.bin'
    const { [big]: location } = await locate(pkgId, packaged, [big])
    const store = new ChunkStore(pkgId)
    const failure = { code: 'quota', message: 'Not enough storage for this file.', at: Date.now() } as const
    await store.setMeta(big, { size: location.size, available: 0, complete: false, error: failure })
    const jobs = spawn()
    try {
      // A request that read the entry before the failure was written, and found no job on it.
      const ended = jobs.next((message) => message.pkgId === pkgId && message.type !== 'progress')
      jobs.post({ type: 'extract', pkgId, entry: big, location, source: packaged })

      expect(await ended).toMatchObject({ type: 'failed', entry: big, code: 'quota', message: failure.message })
      expect(await store.getMeta(big)).toMatchObject({ available: 0, complete: false, error: failure })
    } finally {
      jobs.dispose()
      await caches.delete(cacheNameFor(pkgId))
    }
  })

  it('stores a picked File whole when asked to download it, for a Service Worker that cannot read it (#309)', async () => {
    const pkgId = 'jobs-worker-file-copy-test'
    await caches.delete(cacheNameFor(pkgId))
    const bytes = new Uint8Array(await (await fetch(FIXTURES.basic)).arrayBuffer())
    const file = new File([bytes], 'picked.h5p', { type: 'application/zip', lastModified: 1700000000000 })
    const descriptor = { type: 'file', name: file.name, size: file.size, lastModified: file.lastModified } as const
    const jobs = spawn()
    try {
      const ended = jobs.next((message) => message.pkgId === pkgId && message.type !== 'progress')
      jobs.post({ type: 'download', pkgId, source: descriptor, file })
      expect(await ended).toEqual({ type: 'done', pkgId })
      // Opened with no File, as the Service Worker opens it: the stored copy, byte for byte.
      const handle = await openSource(pkgId, descriptor)
      expect(await handle.read({ start: 0, end: bytes.length - 1 })).toEqual(bytes)
      expect((await PackageReader.open(pkgId, handle, { requireLibraries: false })).get('h5p.json')).toBeTruthy()
    } finally {
      jobs.dispose()
      await caches.delete(cacheNameFor(pkgId))
    }
  })

  it('runs a job re-requested right after its abort, rather than dropping it as a duplicate', async () => {
    await caches.delete(cacheNameFor(PKG))
    const jobs = spawn()

    try {
      jobs.post({ type: 'download', pkgId: PKG, source })
      await jobs.next((message) => message.type === 'progress' && message.pkgId === PKG)

      // Back to back, as a second press of Play sends them. The abort takes tasks to unwind, and a
      // key held until then made the new download look like a duplicate of a dying job.
      jobs.post({ type: 'abort', pkgId: PKG })
      jobs.post({ type: 'download', pkgId: PKG, source })

      const outcome = await jobs.next(
        (message) => (message.type === 'done' || message.type === 'failed') && message.pkgId === PKG
      )
      expect(outcome.type).toBe('done')
    } finally {
      jobs.dispose()
    }
  })

  it('says a download is alive, with the bytes it has taken, between the flushes of its writer', async () => {
    const pkgId = `${PKG}-slow`
    await caches.delete(cacheNameFor(pkgId))
    const jobs = spawn()
    const received: number[] = []
    const stop = onWatermark(pkgId, ARCHIVE_ENTRY, (notice) => {
      if (notice.running && notice.received !== undefined) received.push(notice.received)
    })

    try {
      // 100 kB/s: no flush between 256 and 512 kB for over two seconds, a notice each second.
      jobs.post({ type: 'download', pkgId, source: { ...source, url: `${source.url}?throttle=100000` } })
      await waitFor(() => received.length >= 3, 6000)
      expect(received).toEqual([...received].sort((a, b) => a - b))
      expect(received.at(-1)).toBeGreaterThan(received[0])
    } finally {
      stop()
      jobs.post({ type: 'abort', pkgId })
      jobs.dispose()
      await caches.delete(cacheNameFor(pkgId))
    }
  })
})
