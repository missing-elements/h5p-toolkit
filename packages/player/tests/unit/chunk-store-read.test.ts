import { collect } from './helpers/archives'
import { fakeCaches } from './helpers/fake-caches'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChunkStore } from '../../src/shared/chunk-store'
import { CHUNK_SIZE } from '../../src/shared/constants'


describe('ChunkStore.readRange', () => {
  afterEach(() => vi.unstubAllGlobals())

  async function storeWithTwoChunks() {
    vi.stubGlobal('caches', fakeCaches())
    const store = new ChunkStore('pkg')
    const first = new Uint8Array(CHUNK_SIZE).map((_, i) => i % 251)
    const second = new Uint8Array(1000).map((_, i) => (i * 7) % 251)
    await store.putChunk('e', 0, first)
    await store.putChunk('e', 1, second)
    return { store, first, second }
  }

  it('serves a range inside one chunk', async () => {
    const { store, first } = await storeWithTwoChunks()
    expect(await collect(store.readRange('e', { start: 100, end: 199 }))).toEqual(first.subarray(100, 200))
  })

  it('serves a range that spans a chunk boundary, byte for byte', async () => {
    const { store, first, second } = await storeWithTwoChunks()
    const body = await collect(store.readRange('e', { start: CHUNK_SIZE - 10, end: CHUNK_SIZE + 9 }))
    expect(body).toEqual(new Uint8Array([...first.subarray(CHUNK_SIZE - 10), ...second.subarray(0, 10)]))
  })

  it('serves a short tail chunk whole when the range runs to the end of it', async () => {
    const { store, second } = await storeWithTwoChunks()
    expect(await collect(store.readRange('e', { start: CHUNK_SIZE, end: CHUNK_SIZE + 999 }))).toEqual(second)
  })

  it('errors on a chunk that is not there', async () => {
    const { store } = await storeWithTwoChunks()
    await expect(collect(store.readRange('e', { start: 2 * CHUNK_SIZE, end: 2 * CHUNK_SIZE + 9 }))).rejects.toThrow(
      /Missing chunk 2/
    )
  })

  it('asks before each chunk and ends the body short when told the extraction is gone', async () => {
    const { store, first } = await storeWithTwoChunks()
    const asked: number[] = []
    const waitFor = async (bytes: number) => {
      asked.push(bytes)
      return bytes <= CHUNK_SIZE
    }

    // Short, not errored: a media element follows a body that ends early with a request for the
    // rest, and takes an errored one as a fatal error of the resource.
    const body = await collect(store.readRange('e', { start: CHUNK_SIZE - 10, end: CHUNK_SIZE + 9 }, waitFor))
    expect(body).toEqual(first.subarray(CHUNK_SIZE - 10, CHUNK_SIZE))
    expect(asked).toEqual([CHUNK_SIZE, CHUNK_SIZE + 10])

    // Asked for the first chunk only, it serves it.
    expect(await collect(store.readRange('e', { start: 0, end: 9 }, waitFor))).toEqual(first.subarray(0, 10))
  })
})

describe('ChunkStore.readRangeBytes', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** A store whose chunks come back as bodies that count what is read of them, 64 kB at a time. */
  async function countingStore() {
    const inner = fakeCaches()
    let read = 0
    const counting = (response: Response) => {
      let bytes: Uint8Array | null = null
      let at = 0
      const body = new ReadableStream<Uint8Array>(
        {
          async pull(controller) {
            bytes ??= new Uint8Array(await response.arrayBuffer())
            if (at >= bytes.length) return controller.close()
            const piece = bytes.subarray(at, at + 65_536)
            at += piece.length
            read += piece.length
            controller.enqueue(piece)
          }
        },
        { highWaterMark: 0 }
      )
      return new Response(body, { headers: response.headers })
    }
    vi.stubGlobal('caches', {
      ...inner,
      open: async () => {
        const cache = await inner.open()
        return { ...cache, match: async (key: string) => ((hit) => hit && counting(hit))(await cache.match(key)) }
      }
    })
    const store = new ChunkStore('pkg')
    const first = new Uint8Array(CHUNK_SIZE).map((_, i) => i % 251)
    const second = new Uint8Array(1000).map((_, i) => (i * 7) % 251)
    await store.putChunk('e', 0, first)
    await store.putChunk('e', 1, second)
    return { store, first, second, read: () => read }
  }

  it('reads as much of a chunk as the range needs, not all 8 MB of it', async () => {
    const { store, first, read } = await countingStore()
    expect(await store.readRangeBytes('e', { start: 1000, end: 1029 })).toEqual(first.subarray(1000, 1030))
    expect(read()).toBeLessThan(1024 * 1024)
  })

  it('reads across a chunk boundary and a short last chunk, and fails on a chunk not there', async () => {
    const { store, first, second } = await countingStore()
    expect(await store.readRangeBytes('e', { start: CHUNK_SIZE - 10, end: CHUNK_SIZE + 9 })).toEqual(
      new Uint8Array([...first.subarray(CHUNK_SIZE - 10), ...second.subarray(0, 10)])
    )
    expect(await store.readRangeBytes('e', { start: CHUNK_SIZE + 990, end: CHUNK_SIZE + 1100 })).toEqual(second.subarray(990))
    await expect(store.readRangeBytes('e', { start: 2 * CHUNK_SIZE, end: 2 * CHUNK_SIZE + 9 })).rejects.toThrow(/Missing chunk 2/)
  })
})
