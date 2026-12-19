import { afterEach, describe, expect, it, vi } from 'vitest'
import { createChunkWriter } from '../../src/jobs/chunk-writer'
import { IndexPublisher } from '../../src/jobs/index-publisher'
import type { ChunkStore } from '../../src/shared/chunk-store'
import { CHUNK_SIZE } from '../../src/shared/constants'
import { LocalHeaderScanner, type ForwardEntry, type ForwardIndexSnapshot } from '../../src/shared/forward-index'
import { zipOf, type Files } from './helpers/archives'

/**
 * The forward index a download publishes, and the progress reports after it (#144): the element
 * asks on each report whether the frame can boot; one that overtook its write was answered stale.
 */

/** A scanner the test feeds entries to by name. */
function scanner() {
  const names: string[] = []
  let finished = false
  return {
    add: (name: string) => void names.push(name),
    get finished() {
      return finished
    },
    finish: () => void (finished = true),
    snapshot: (): ForwardIndexSnapshot => ({
      entries: names.map((name) => ({ name }) as unknown as ForwardEntry),
      parsedTo: names.length,
      done: finished,
      stopped: null
    })
  }
}

/** A store whose writes land when the test says, each named by how many entries it holds. */
function store() {
  const writes: Array<{ entries: number; land: () => void; refuse: (error: unknown) => void }> = []
  const write = (snapshot: ForwardIndexSnapshot) =>
    new Promise<void>((land, refuse) => writes.push({ entries: snapshot.entries.length, land, refuse }))
  return { writes, write }
}

/** Long enough for every settled promise's callbacks to have run. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('IndexPublisher', () => {
  afterEach(() => vi.restoreAllMocks())

  it('sends a report only once the snapshot it reports is stored', async () => {
    const found = scanner()
    const { writes, write } = store()
    const index = new IndexPublisher(found, write)
    const sent: string[] = []

    found.add('h5p.json')
    index.report(Infinity, () => sent.push('256 kB'))
    await settled()
    // The write is under way: a report now would be answered from no snapshot at all.
    expect(writes.map((each) => each.entries)).toEqual([1])
    expect(sent).toEqual([])

    writes[0].land()
    await settled()
    expect(sent).toEqual(['256 kB'])
  })

  it('keeps the reports in order: one with nothing new waits for the writes under way', async () => {
    const found = scanner()
    const { writes, write } = store()
    const index = new IndexPublisher(found, write)
    const sent: string[] = []

    found.add('h5p.json')
    index.report(Infinity, () => sent.push('first'))
    // Nothing new: no write of its own, and it goes out after the first.
    index.report(Infinity, () => sent.push('second'))
    found.add('content/content.json')
    index.report(Infinity, () => sent.push('third'))
    await settled()
    // One write at a time: the third's starts once the first's has landed.
    expect(writes.map((each) => each.entries)).toEqual([1])

    writes[0].land()
    await settled()
    expect(sent).toEqual(['first', 'second'])
    expect(writes.map((each) => each.entries)).toEqual([1, 2])

    writes[1].land()
    await settled()
    expect(sent).toEqual(['first', 'second', 'third'])
  })

  it('still sends the report when the store refuses the snapshot, and says so once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const found = scanner()
    const { writes, write } = store()
    const index = new IndexPublisher(found, write)
    const sent: string[] = []

    found.add('h5p.json')
    index.report(Infinity, () => sent.push('first'))
    found.add('content/content.json')
    index.report(Infinity, () => sent.push('second'))
    await settled()
    writes[0].refuse(new Error('QuotaExceededError'))
    await settled()
    writes[1].refuse(new Error('QuotaExceededError'))
    await settled()

    expect(sent).toEqual(['first', 'second'])
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('publishes the finished scan at the end, after every write before it, even with nothing new', async () => {
    const found = scanner()
    const { writes, write } = store()
    const index = new IndexPublisher(found, write)

    found.add('h5p.json')
    index.report(Infinity, () => {})
    let ended = false
    const end = index.publish(true).then(() => void (ended = true))
    await settled()
    expect(found.finished).toBe(true)
    expect(writes.map((each) => each.entries)).toEqual([1])

    writes[0].land()
    await settled()
    // The final snapshot is written although it holds no entry more: it is the one marked done.
    expect(writes.map((each) => each.entries)).toEqual([1, 1])
    expect(ended).toBe(false)
    writes[1].land()
    await end
    expect(ended).toBe(true)
  })
})

/**
 * The scan runs ahead of the store by the network chunk in hand, and the worker serves a named
 * entry without asking the watermark: one named before its last byte is stored is read short.
 */
describe('the forward index of a download, against what the store holds', () => {
  it('names no entry whose bytes are not all stored yet', async () => {
    // One entry up to just short of the first chunk boundary, then small ones across it.
    const files: Files = { 'content/pad.bin': new Uint8Array(CHUNK_SIZE - 2000) }
    for (let i = 0; i < 40; i += 1) files[`H5P.A-1.0/part-${i}.js`] = new Uint8Array(300).fill(65)
    const archive = await zipOf(files, { stored: Object.keys(files) })

    let stored = 0
    const store = {
      putChunk: async (_entry: string, index: number, bytes: Uint8Array) => void (stored = index * CHUNK_SIZE + bytes.length),
      setMeta: async () => {}
    } as unknown as ChunkStore
    const ahead: string[] = []
    const published: ForwardIndexSnapshot[] = []
    const scanner = new LocalHeaderScanner()
    const index = new IndexPublisher(scanner, async (snapshot) => {
      published.push(snapshot)
      for (const entry of snapshot.entries) {
        const end = entry.dataStart + entry.compressedSize
        if (end > stored) ahead.push(`${entry.name} ends at ${end}, and ${stored} bytes are stored`)
      }
    })

    // As `downloadArchive` wires them. The host's chunks are of no size the store's divide by.
    const pieces = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let at = 0; at < archive.length; at += 50_000) controller.enqueue(archive.subarray(at, at + 50_000))
        controller.close()
      }
    })
    const scanned = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        scanner.push(chunk)
        controller.enqueue(chunk)
      }
    })
    await pieces
      .pipeThrough(scanned)
      .pipeTo(createChunkWriter({ store, entry: '__archive__', totalSize: archive.length, onProgress: (written) => index.report(written, () => {}) }))
    await index.publish(true)

    expect(ahead).toEqual([])
    // And nothing is lost by holding back: the last snapshot is the whole archive.
    expect(published.at(-1)).toMatchObject({ done: true, stopped: 'central-directory' })
    expect(published.at(-1)!.entries).toHaveLength(41)
  })
})
