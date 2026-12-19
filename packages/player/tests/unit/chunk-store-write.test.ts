import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ChunkStore,
  FORWARD_INDEX_ENTRY,
  QuotaError,
  cacheNameFor,
  onWatermark,
  owedJob,
  setEvictionListener,
  setEvictionPolicy
} from '../../src/shared/chunk-store'

/**
 * The Cache API reduced to what the store touches, with the first put optionally out of quota.
 * `events` records each deletion in order, which the eviction test is about.
 */
function fakeCaches(failFirstPut: boolean) {
  const stores = new Map<string, Map<string, Uint8Array<ArrayBuffer>>>()
  const handles = new Map<string, ReturnType<typeof makeCache>>()
  const events: string[] = []
  let puts = 0

  const mapFor = (name: string) => {
    let stored = stores.get(name)
    if (!stored) {
      stored = new Map()
      stores.set(name, stored)
    }
    return stored
  }

  function makeCache(name: string) {
    const stored = mapFor(name)
    return {
      async put(key: string, response: Response) {
        puts += 1
        const body = new Uint8Array(await response.arrayBuffer())
        if (failFirstPut && puts === 1) throw new DOMException('full', 'QuotaExceededError')
        stored.set(key, body)
      },
      async match(key: string) {
        const body = stored.get(key)
        return body ? new Response(body) : undefined
      },
      async keys() {
        return [...stored.keys()].map((key) => new Request(key))
      },
      async delete(request: Request | string) {
        const url = typeof request === 'string' ? request : request.url
        events.push(`entry ${name} ${url}`)
        return stored.delete(url)
      }
    }
  }

  const primary = cacheNameFor('pkg')

  return {
    caches: {
      open: async (name: string = primary) => {
        let handle = handles.get(name)
        if (!handle) {
          handle = makeCache(name)
          handles.set(name, handle)
        }
        return handle
      },
      has: async (name: string) => stores.has(name),
      delete: async (name: string) => {
        events.push(`cache ${name}`)
        return stores.delete(name)
      },
      keys: async () => [...stores.keys()]
    },
    /** Puts an entry in place without going through `put`, so it does not count as an attempt. */
    seed: (name: string, key: string) => mapFor(name).set(key, new Uint8Array([1])),
    stored: mapFor(primary),
    events,
    puts: () => puts
  }
}

const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes)

describe('ChunkStore writes', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    setEvictionPolicy(async () => null)
    setEvictionListener(() => {})
  })

  it('builds the body exactly once when the put succeeds', async () => {
    const fake = fakeCaches(false)
    vi.stubGlobal('caches', fake.caches)
    let built = 0

    await new ChunkStore('pkg').putWhole(
      'a.js',
      () => {
        built += 1
        return new Blob(['hello']).stream()
      },
      'text/javascript'
    )

    // The old path cloned the response before every attempt; for a stream body the unread
    // branch of that tee held the whole entry in memory until the put finished.
    expect(built).toBe(1)
    expect(fake.puts()).toBe(1)
    expect(text([...fake.stored.values()][0])).toBe('hello')
  })

  it('evicts and builds a fresh body for the retry', async () => {
    const fake = fakeCaches(true)
    vi.stubGlobal('caches', fake.caches)
    const evicted: string[] = []
    setEvictionPolicy(async (except) => (except === 'pkg' ? 'colder' : null))
    setEvictionListener((pkgId) => {
      evicted.push(pkgId)
    })
    let built = 0

    await new ChunkStore('pkg').putWhole(
      'a.js',
      () => {
        built += 1
        return new Blob(['hello']).stream()
      },
      'text/javascript'
    )

    expect(built).toBe(2)
    expect(evicted).toEqual(['colder'])
    expect(text([...fake.stored.values()][0])).toBe('hello')
  })

  it('evicts nothing for a write that is part of more than the site may ever hold', async () => {
    // An entry of 5000 bytes on an origin allowed 1000, as a first chunk and as a whole file: no
    // eviction makes room for it, so the packages a learner keeps for offline stay.
    const writes: Array<(store: ChunkStore) => Promise<void>> = [
      (store) => store.putChunk('big.bin', 0, new Uint8Array(8), 5000),
      (store) => store.putWhole('big.js', () => new Blob(['x']).stream(), 'text/javascript', 5000)
    ]
    for (const write of writes) {
      vi.stubGlobal('caches', fakeCaches(true).caches)
      vi.stubGlobal('navigator', { storage: { estimate: async () => ({ usage: 900, quota: 1000 }) } })
      const evicted: string[] = []
      setEvictionPolicy(async () => 'colder')
      setEvictionListener((pkgId) => {
        evicted.push(pkgId)
      })

      await expect(write(new ChunkStore('pkg'))).rejects.toBeInstanceOf(QuotaError)
      expect(evicted).toEqual([])
    }
  })

  it('evicts nothing either for the record of how far such an entry has got, but does for its failure', async () => {
    const records = [
      { meta: { size: 5000, available: 8, complete: false }, evicts: false },
      { meta: { size: 5000, available: 0, complete: false, error: { code: 'quota' as const, message: 'full', at: 1 } }, evicts: true }
    ]
    for (const { meta, evicts } of records) {
      vi.stubGlobal('caches', fakeCaches(true).caches)
      vi.stubGlobal('navigator', { storage: { estimate: async () => ({ usage: 900, quota: 1000 }) } })
      const evicted: string[] = []
      setEvictionPolicy(async () => 'colder')
      setEvictionListener((pkgId) => {
        evicted.push(pkgId)
      })

      // The failure is the answer a request waits for, so it is written at the cost of an idle package.
      const written = new ChunkStore('pkg').setMeta('big.bin', meta)
      if (evicts) await written
      else await expect(written).rejects.toBeInstanceOf(QuotaError)
      expect(evicted).toEqual(evicts ? ['colder'] : [])
    }
  })

  it('still evicts for a write that the site could hold, and for one whose whole is not known', async () => {
    for (const whole of [800, undefined]) {
      const fake = fakeCaches(true)
      vi.stubGlobal('caches', fake.caches)
      vi.stubGlobal('navigator', { storage: { estimate: async () => ({ usage: 900, quota: 1000 }) } })
      const evicted: string[] = []
      setEvictionPolicy(async () => 'colder')
      setEvictionListener((pkgId) => {
        evicted.push(pkgId)
      })

      await new ChunkStore('pkg').putChunk('big.bin', 0, new Uint8Array(8), whole)
      expect(evicted).toEqual(['colder'])
    }
  })

  it('empties the victim before deleting it, so the space is back before the retry', async () => {
    const fake = fakeCaches(true)
    vi.stubGlobal('caches', fake.caches)
    const victim = cacheNameFor('colder')
    fake.seed(victim, 'https://chunks.h5p-player.invalid/colder/whole/a.js')
    fake.seed(victim, 'https://chunks.h5p-player.invalid/colder/whole/b.js')
    setEvictionPolicy(async () => 'colder')

    await new ChunkStore('pkg').putWhole('a.js', () => new Blob(['x']).stream(), 'text/javascript')

    // Chromium keeps a deleted cache's bytes on the books until every handle to it is collected;
    // deleting its entries first is what gives the space back to the write that needed it.
    expect(fake.events).toEqual([
      `entry ${victim} https://chunks.h5p-player.invalid/colder/whole/a.js`,
      `entry ${victim} https://chunks.h5p-player.invalid/colder/whole/b.js`,
      `cache ${victim}`
    ])
    expect(fake.puts()).toBe(2)
  })

  it('retries a chunk from the one copy it took', async () => {
    const fake = fakeCaches(true)
    vi.stubGlobal('caches', fake.caches)
    setEvictionPolicy(async () => 'colder')
    const bytes = new Uint8Array([1, 2, 3, 4])

    await new ChunkStore('pkg').putChunk('content/media/a.mp4', 0, bytes)

    expect(fake.puts()).toBe(2)
    expect([...fake.stored.values()][0]).toEqual(bytes)
  })

  it('writes the watermark through eviction too: a full origin refuses a hundred bytes as readily as a chunk', async () => {
    const fake = fakeCaches(true)
    vi.stubGlobal('caches', fake.caches)
    const evicted: string[] = []
    setEvictionPolicy(async () => 'colder')
    setEvictionListener((pkgId) => {
      evicted.push(pkgId)
    })
    const store = new ChunkStore('pkg')

    await store.setMeta('content/media/a.mp4', { size: 10, available: 10, complete: true })

    expect(evicted).toEqual(['colder'])
    expect(await store.getMeta('content/media/a.mp4')).toEqual({ size: 10, available: 10, complete: true })
  })

  it("discards an entry's chunks and keeps its meta", async () => {
    const fake = fakeCaches(false)
    vi.stubGlobal('caches', fake.caches)
    const store = new ChunkStore('pkg')
    const failure = { code: 'quota' as const, message: 'full', at: 1 }

    await store.putChunk('content/media/a.mp4', 0, new Uint8Array([1]))
    await store.putChunk('content/media/a.mp4', 1, new Uint8Array([2]))
    await store.putChunk('content/media/b.mp4', 0, new Uint8Array([3]))
    await store.setMeta('content/media/a.mp4', { size: 2, available: 0, complete: false, error: failure })

    await store.discardChunks('content/media/a.mp4')

    expect(await store.getChunk('content/media/a.mp4', 0)).toBeUndefined()
    expect(await store.getChunk('content/media/a.mp4', 1)).toBeUndefined()
    expect(await store.getChunk('content/media/b.mp4', 0)).toEqual(new Uint8Array([3]))
    expect((await store.getMeta('content/media/a.mp4'))?.error).toEqual(failure)
  })

  it('announces every watermark it writes, so a waiter need not poll for it', async () => {
    vi.stubGlobal('caches', fakeCaches(false).caches)
    const heard: unknown[] = []
    const stop = onWatermark('pkg', 'content/media/a.mp4', (notice) => heard.push(notice.meta))

    await new ChunkStore('pkg').setMeta('content/media/a.mp4', { size: 10, available: 5, complete: false })
    await new ChunkStore('other').setMeta('content/media/a.mp4', { size: 1, available: 1, complete: true })
    await new Promise((resolve) => setTimeout(resolve, 20))
    stop()

    // Only its own entry, and heard at all: a BroadcastChannel never delivers to the object that
    // posted, which is why the announcer and the listener are two of them.
    expect(heard).toEqual([{ size: 10, available: 5, complete: false }])
  })

  it('keeps the forward index beside the archive and announces each publish of it', async () => {
    vi.stubGlobal('caches', fakeCaches(false).caches)

    const heard: unknown[] = []
    const stop = onWatermark('pkg', FORWARD_INDEX_ENTRY, (notice) => heard.push(notice.meta))
    const store = new ChunkStore('pkg')
    const snapshot = {
      entries: [{ name: 'h5p.json', directory: false, method: 8, encrypted: false, crc32: 1, compressedSize: 10, uncompressedSize: 12, headerOffset: 0, dataStart: 38 }],
      parsedTo: 48,
      done: false,
      stopped: null
    }

    await store.setForwardIndex(snapshot)
    await new Promise((resolve) => setTimeout(resolve, 20))
    stop()

    expect(await store.getForwardIndex()).toEqual(snapshot)
    expect(heard).toEqual([{ size: null, available: 48, complete: false }])
  })

  it('keeps the blocks an index was read from, with what they were read under, and reads them back whole (#136)', async () => {
    const { caches } = fakeCaches(false)
    vi.stubGlobal('caches', caches)
    const store = new ChunkStore('pkg')
    expect(await store.getIndexBlocks()).toBeUndefined()

    const kept = {
      validator: '"abc123"',
      size: 200_000,
      blocks: [
        { index: 0, bytes: Uint8Array.from({ length: 65_536 }, (_, i) => i % 251) },
        { index: 3, bytes: Uint8Array.from({ length: 3_392 }, (_, i) => (i * 7) % 256) }
      ]
    }
    await store.setIndexBlocks(kept)
    expect(await store.getIndexBlocks()).toEqual(kept)

    // Cut short, the copy reads as none, and the index is read from the network.
    const cache = await caches.open(cacheNameFor('pkg'))
    const [key] = (await cache.keys()).map((request) => request.url).filter((url) => url.endsWith('/index-blocks'))
    const whole = new Uint8Array(await (await cache.match(key))!.arrayBuffer())
    await cache.put(key, new Response(whole.slice(0, whole.length - 1)))
    expect(await store.getIndexBlocks()).toBeUndefined()
  })

  it('gives up with a QuotaError when nothing is left to evict', async () => {
    vi.stubGlobal('caches', fakeCaches(true).caches)
    setEvictionPolicy(async () => null)

    await expect(
      new ChunkStore('pkg').putWhole('a.js', () => new Blob(['x']).stream(), 'text/javascript')
    ).rejects.toBeInstanceOf(QuotaError)
  })
})

describe('owedJob', () => {
  const partWay = { size: 100, available: 40, complete: false }

  it('says an entry with nothing stored, or left part-way, is owed one', () => {
    expect(owedJob(undefined)).toBe(true)
    expect(owedJob(partWay)).toBe(true)
  })

  it('says a whole entry is not', () => {
    expect(owedJob({ size: 100, available: 100, complete: true })).toBe(false)
  })

  it('says a failed one is not: the server answers with the failure, and tries again by its own clock', () => {
    // Asked again two seconds after a store that is full said so, it would copy the entry again.
    expect(owedJob({ ...partWay, error: { code: 'quota', message: 'The store is full', at: Date.now() } })).toBe(false)
    expect(owedJob({ ...partWay, available: 0, error: { code: 'network', message: 'Gone', at: 0 } })).toBe(false)
  })
})
