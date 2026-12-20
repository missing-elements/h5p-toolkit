import { beforeAll, describe, expect, it } from 'vitest'
import { createChunkWriter } from '../../src/jobs/chunk-writer'
import type { ChunkStore } from '../../src/shared/chunk-store'
import { PARSED_MAX_SIZE } from '../../src/shared/constants'
import { LocalHeaderScanner } from '../../src/shared/forward-index'
import { inflated } from '../../src/shared/stream-utils'
import { PackageReader } from '../../src/sw/package-reader'
import { declaring, manifest, memoryHandle, zipOf, type Files } from './helpers/archives'

/**
 * A hostile archive's sizes: an entry that inflates past the size it declares, on each path that
 * inflates one, and a JSON file too large to parse in the worker's memory.
 */

const MB = 1024 * 1024
const packageWith = (extra: Files) =>
  zipOf({
    'h5p.json': manifest('H5P.A', [['H5P.A', 1, 0]]),
    'H5P.A-1.0/library.json': '{}',
    'content/content.json': '{}',
    ...extra
  })

/** Bytes deflated raw, with the web's codec: the file then needs none of Node's types. */
const deflated = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())

/** Bytes a stream gave before it ended or failed, and the failure. */
async function drained(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader()
  let bytes = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return { bytes, error: null }
      bytes += value.length
    }
  } catch (error) {
    return { bytes, error: error as Error }
  }
}

describe('an entry that inflates past the size it declares', () => {
  let bomb: Uint8Array<ArrayBuffer>
  let lying: { name: string; method: number; compressedSize: number; size: number }
  beforeAll(async () => {
    bomb = await deflated(new Uint8Array(64 * MB).fill(97))
    lying = { name: 'content/videos/v.mp4', method: 8, compressedSize: bomb.length, size: MB }
  })

  it('is cut off at that size by the native inflate, which knows none', async () => {
    const { bytes, error } = await drained(inflated(new Blob([bomb]).stream(), lying))

    expect(error).toMatchObject({ code: 'bad-archive', message: expect.stringContaining('content/videos/v.mp4') })
    expect(bytes).toBeLessThanOrEqual(MB)
  })

  it('is cut off as well when it is stored, with more bytes than it declares', async () => {
    const stored = { name: 'content/notes.txt', method: 0, compressedSize: 4 * MB, size: 10 }
    const { bytes, error } = await drained(inflated(new Blob([new Uint8Array(4 * MB)]).stream(), stored))

    expect(error).toMatchObject({ code: 'bad-archive', message: expect.stringContaining('content/notes.txt') })
    expect(bytes).toBeLessThanOrEqual(10)
  })

  it('passes whole when it inflates to what it declares', async () => {
    const honest = { ...lying, size: 64 * MB }

    expect(await drained(inflated(new Blob([bomb]).stream(), honest))).toEqual({ bytes: 64 * MB, error: null })
  })

  it('never becomes a complete entry in the chunk store', async () => {
    const metas: Array<{ available: number; complete: boolean }> = []
    let stored = 0
    const store = {
      putChunk: async (_entry: string, _index: number, bytes: Uint8Array) => void (stored += bytes.length),
      setMeta: async (_entry: string, meta: { available: number; complete: boolean }) => void metas.push(meta)
    } as unknown as ChunkStore

    await expect(
      inflated(new Blob([bomb]).stream(), lying).pipeTo(createChunkWriter({ store, entry: lying.name, totalSize: lying.size }))
    ).rejects.toMatchObject({ code: 'bad-archive' })
    expect(metas.some((meta) => meta.complete)).toBe(false)
    // Partial chunks are rewritten as they fill, so what was put is about twice what arrived.
    expect(stored).toBeLessThanOrEqual(2 * MB)
  })

  it('is refused by a reader over the central directory, where zip.js inflates', async () => {
    const bytes = declaring(await packageWith({ 'content/notes.txt': 'a'.repeat(8 * MB) }), 'content/notes.txt', 10)
    const reader = await PackageReader.open('pkg', memoryHandle(bytes).handle)
    const { entry } = reader.get('content/notes.txt')!
    expect(entry.size).toBe(10)

    const { bytes: given, error } = await drained(reader.inflate(entry))
    // zip.js's own refusal: the reader adds no check of its own on this path.
    expect(error?.message).toBe('Invalid uncompressed size')
    expect(given).toBeLessThanOrEqual(10)
  })

  it('is refused by a reader over an archive still downloading', async () => {
    const bytes = declaring(await packageWith({ 'content/notes.txt': 'a'.repeat(8 * MB) }), 'content/notes.txt', 10)
    const scanner = new LocalHeaderScanner()
    scanner.push(bytes)
    const reader = await PackageReader.fromForwardIndex('pkg', memoryHandle(bytes).handle, scanner.snapshot())
    expect(reader.partial).toBe(true)

    const { bytes: given, error } = await drained(reader.inflate(reader.get('content/notes.txt')!.entry))
    expect(error).toMatchObject({ code: 'bad-archive' })
    expect(given).toBeLessThanOrEqual(10)
  })
})

describe('a JSON file larger than the worker parses', () => {
  const oversized = (json: string) => ' '.repeat(PARSED_MAX_SIZE) + json

  it('fails the package when it is h5p.json, and says the limit', async () => {
    const bytes = await zipOf({
      'h5p.json': oversized(manifest('H5P.A', [['H5P.A', 1, 0]])),
      'H5P.A-1.0/library.json': '{}',
      'content/content.json': '{}'
    })
    // A few kB of archive for 16 MB of JSON.
    expect(bytes.length).toBeLessThan(64 * 1024)

    await expect(PackageReader.open('pkg', memoryHandle(bytes).handle)).rejects.toMatchObject({
      code: 'bad-archive',
      message: expect.stringMatching(/h5p\.json is \d+ bytes.*at most 16777216/)
    })
  })

  it('is refused unread when it is a library.json', async () => {
    const bytes = await packageWith({ 'H5P.B-1.0/library.json': oversized('{}') })
    const { handle, streams } = memoryHandle(bytes)
    const reader = await PackageReader.open('pkg', handle)
    const before = streams.length

    await expect(reader.json(reader.get('H5P.B-1.0/library.json')!.entry)).rejects.toMatchObject({ code: 'bad-archive' })
    expect(streams.length).toBe(before)
  })

  it('leaves the content’s libraries unread when it is content.json, as one that cannot be parsed does', async () => {
    const bytes = await zipOf({
      'h5p.json': manifest('H5P.A', [['H5P.A', 1, 0]]),
      'H5P.A-1.0/library.json': '{}',
      'content/content.json': oversized('{"library":"H5P.B 1.0"}')
    })
    const reader = await PackageReader.open('pkg', memoryHandle(bytes).handle)

    expect(await reader.contentParameters()).toBeUndefined()
  })

  it('is read no further than it declares, so a stored one that carries more is refused by either reader', async () => {
    const json = '{"a":1}'
    const packaged = await zipOf(
      {
        'h5p.json': manifest('H5P.A', [['H5P.A', 1, 0]]),
        'H5P.A-1.0/library.json': '{}',
        'content/content.json': '{}',
        'H5P.B-1.0/library.json': json + ' '.repeat(1000)
      },
      { stored: ['H5P.B-1.0/library.json'] }
    )
    const bytes = declaring(packaged, 'H5P.B-1.0/library.json', json.length)
    const scanner = new LocalHeaderScanner()
    scanner.push(bytes)
    const central = await PackageReader.open('pkg', memoryHandle(bytes).handle)
    const partial = await PackageReader.fromForwardIndex('pkg', memoryHandle(bytes).handle, scanner.snapshot())

    for (const reader of [central, partial]) {
      const { entry } = reader.get('H5P.B-1.0/library.json')!
      expect(entry).toMatchObject({ method: 0, size: json.length, compressedSize: json.length + 1000 })
      // Refused before a byte is read: a stored entry's two sizes are one length.
      await expect(reader.json(entry)).rejects.toThrow(/stored as 1007 bytes and declares 7/)
    }
  })

  it('is refused unread when it is stored and carries more than the limit, whatever it declares', async () => {
    const packaged = await zipOf(
      {
        'h5p.json': manifest('H5P.A', [['H5P.A', 1, 0]]),
        'H5P.A-1.0/library.json': '{}',
        'content/content.json': '{}',
        'H5P.B-1.0/library.json': oversized('{}')
      },
      { stored: ['H5P.B-1.0/library.json'] }
    )
    const { handle, reads, streams } = memoryHandle(declaring(packaged, 'H5P.B-1.0/library.json', 2))
    const reader = await PackageReader.open('pkg', handle)
    const { entry } = reader.get('H5P.B-1.0/library.json')!
    expect(entry).toMatchObject({ method: 0, size: 2, compressedSize: PARSED_MAX_SIZE + 2 })
    const before = [reads.length, streams.length]

    await expect(reader.json(entry)).rejects.toMatchObject({
      code: 'bad-archive',
      message: expect.stringContaining(`is ${PARSED_MAX_SIZE + 2} bytes`)
    })
    expect([reads.length, streams.length]).toEqual(before)
  })

  it('is parsed at the limit', async () => {
    const json = '{"a":1}'
    const bytes = await packageWith({ 'H5P.B-1.0/library.json': ' '.repeat(PARSED_MAX_SIZE - json.length) + json })
    const reader = await PackageReader.open('pkg', memoryHandle(bytes).handle)

    expect(await reader.json(reader.get('H5P.B-1.0/library.json')!.entry)).toEqual({ a: 1 })
  })
})
