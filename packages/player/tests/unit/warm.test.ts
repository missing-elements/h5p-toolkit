import { fakeCaches } from './helpers/fake-caches'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WARM_ENTRY, WARM_GAP } from '../../src/shared/constants'
import { ChunkStore } from '../../src/shared/chunk-store'
import { PackageReader } from '../../src/sw/package-reader'
import { warmPackage } from '../../src/jobs/warm'
import { declaring, manifest, memoryHandle, zipOf } from './helpers/archives'

/**
 * Warming: the spans the index names, and the walk that lands their entries in the cache. A real
 * archive from zip.js, with a stored video between two library folders wide enough to split them.
 */


const script = 'H5P.OfflineTest = function () { return 42 }\n'.repeat(40)
const video = new Uint8Array(WARM_GAP * 2)
for (let i = 0; i < video.length; i += 1) video[i] = (i * 7919) & 0xff

const files = {
  'h5p.json': manifest('H5P.A', [
    ['H5P.A', 1, 0],
    ['H5P.B', 1, 0]
  ]),
  'H5P.A-1.0/library.json': JSON.stringify({ machineName: 'H5P.A', majorVersion: 1, minorVersion: 0 }),
  'H5P.A-1.0/a.js': script,
  'H5P.A-1.0/a.css': '.a { color: red }',
  'content/content.json': '{"params":{}}',
  'content/videos/v.mp4': video,
  'H5P.B-1.0/library.json': JSON.stringify({ machineName: 'H5P.B', majorVersion: 1, minorVersion: 0 }),
  'H5P.B-1.0/b.js': script
}

async function indexed() {
  const bytes = await zipOf(files, { stored: ['content/videos/v.mp4'] })
  const memory = memoryHandle(bytes)
  const reader = await PackageReader.open('pkg', memory.handle, { requireLibraries: false })
  return { ...memory, reader, spans: reader.warmSpans() }
}

describe('warmSpans', () => {
  it('names the runs of small entries, split by the media between them', async () => {
    const { spans, handle } = await indexed()

    expect(spans.map((span) => span.entries.map((entry) => entry.name))).toEqual([
      ['h5p.json', 'H5P.A-1.0/library.json', 'H5P.A-1.0/a.js', 'H5P.A-1.0/a.css', 'content/content.json'],
      ['H5P.B-1.0/library.json', 'H5P.B-1.0/b.js']
    ])
    expect(spans[0].start).toBe(0)
    // The video lies between the two and is in neither.
    expect(spans[1].start - spans[0].end).toBeGreaterThanOrEqual(video.length)
    expect(spans[1].end).toBeLessThanOrEqual(handle.size)
  })

  it('ends a run where the next record of the archive begins, though the reader withheld it', async () => {
    // Played as data, the package's own library is withheld, and it lies between the manifest and
    // the content: a megabyte nothing will ask for. It does not compress, so its size is its span.
    const code = new Uint8Array(1024 * 1024)
    for (let i = 0, seed = 1; i < code.length; i += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      code[i] = seed >>> 24
    }
    const bytes = await zipOf({
      'h5p.json': manifest('H5P.A', [['H5P.A', 1, 0]]),
      'H5P.A-1.0/library.json': JSON.stringify({ machineName: 'H5P.A', majorVersion: 1, minorVersion: 0 }),
      'H5P.A-1.0/a.js': code,
      'content/content.json': '{"params":{}}'
    })
    const { handle } = memoryHandle(bytes)
    const reader = await PackageReader.open('pkg', handle, { requireLibraries: false, untrusted: true })
    const spans = reader.warmSpans()

    expect(spans.flatMap((span) => span.entries.map((entry) => entry.name))).toEqual(['h5p.json', 'content/content.json'])
    expect(spans.reduce((sum, span) => sum + span.end - span.start, 0)).toBeLessThan(8 * 1024)
  })

  it('leaves out the library folders h5p.json does not declare, which nothing plays (#148)', async () => {
    // An editor library between two that play, large enough to split the run, and after the
    // content another, as h5p-author writes the ones an H5P site's upload check wants.
    const editor = new Uint8Array(WARM_GAP + 1024)
    for (let i = 0; i < editor.length; i += 1) editor[i] = (i * 7919) & 0xff
    const library = (machineName: string) => JSON.stringify({ machineName, majorVersion: 1, minorVersion: 0 })
    const bytes = await zipOf(
      {
        'h5p.json': manifest('H5P.A', [
          ['H5P.A', 1, 0],
          ['H5P.B', 1, 0]
        ]),
        'H5P.A-1.0/library.json': library('H5P.A'),
        'H5P.A-1.0/a.js': script,
        'H5PEditor.A-1.0/library.json': library('H5PEditor.A'),
        'H5PEditor.A-1.0/a.js': editor,
        'H5P.B-1.0/library.json': library('H5P.B'),
        'H5P.B-1.0/b.js': script,
        'content/content.json': '{"params":{}}',
        'H5PEditor.B-1.0/library.json': library('H5PEditor.B'),
        'H5PEditor.B-1.0/b.js': script
      },
      { stored: ['H5PEditor.A-1.0/a.js'] }
    )
    const reader = await PackageReader.open('pkg', memoryHandle(bytes).handle, { requireLibraries: false })
    const spans = reader.warmSpans()

    expect(spans.map((span) => span.entries.map((entry) => entry.name))).toEqual([
      ['h5p.json', 'H5P.A-1.0/library.json', 'H5P.A-1.0/a.js'],
      ['H5P.B-1.0/library.json', 'H5P.B-1.0/b.js', 'content/content.json']
    ])
    // Each span stops where an editor begins: none of their bytes are pulled.
    const offset = (name: string) => reader.entries.get(name)!.zip!.offset
    expect(spans[0].end).toBe(offset('H5PEditor.A-1.0/library.json'))
    expect(spans[1].end).toBe(offset('H5PEditor.B-1.0/library.json'))
  })

  it('leaves out a stored entry of another length than it declares, which is refused when asked for', async () => {
    const bytes = declaring(await zipOf(files, { stored: ['content/videos/v.mp4', 'H5P.A-1.0/a.css'] }), 'H5P.A-1.0/a.css', 400)
    const reader = await PackageReader.open('pkg', memoryHandle(bytes).handle, { requireLibraries: false })
    const warmed = reader.warmSpans().flatMap((span) => span.entries.map((entry) => entry.name))
    expect(warmed).toContain('H5P.A-1.0/a.js')
    expect(warmed).not.toContain('H5P.A-1.0/a.css')
  })

  it('keeps every folder when h5p.json declares nothing the archive carries', async () => {
    const bytes = await zipOf({
      'h5p.json': manifest('H5P.A', []),
      'H5P.A-1.0/library.json': JSON.stringify({ machineName: 'H5P.A', majorVersion: 1, minorVersion: 0 }),
      'H5P.A-1.0/a.js': script,
      'content/content.json': '{"params":{}}'
    })
    const reader = await PackageReader.open('pkg', memoryHandle(bytes).handle, { requireLibraries: false })

    expect(reader.warmSpans().flatMap((span) => span.entries.map((entry) => entry.name))).toEqual([
      'h5p.json',
      'H5P.A-1.0/library.json',
      'H5P.A-1.0/a.js',
      'content/content.json'
    ])
  })
})

describe('warmPackage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lands every entry of every span with one request per span, and writes the marker', async () => {
    vi.stubGlobal('caches', fakeCaches())
    const { handle, streams, spans } = await indexed()
    streams.length = 0
    const store = new ChunkStore('pkg')
    const progress: number[] = []

    const result = await warmPackage(handle, spans, store, {
      signal: new AbortController().signal,
      onProgress: (report) => progress.push(report.loaded)
    })

    expect(result).toEqual({ stored: 7, skipped: 0, complete: true })
    expect(streams).toEqual(spans.map((span) => ({ start: span.start, end: span.end - 1 })))
    expect(await (await store.getWhole('H5P.A-1.0/a.js'))?.text()).toBe(script)
    expect(await (await store.getWhole('H5P.B-1.0/b.js'))?.text()).toBe(script)
    expect(await (await store.getWhole('content/content.json'))?.text()).toBe('{"params":{}}')
    expect((await store.getWhole('H5P.A-1.0/a.css'))?.headers.get('content-type')).toContain('text/css')
    expect(await store.getWhole('content/videos/v.mp4')).toBeUndefined()
    expect(await (await store.getWhole(WARM_ENTRY))?.json()).toEqual({ stored: 7, bytes: spans.reduce((sum, span) => sum + span.end - span.start, 0) })
    expect(progress.at(-1)).toBe(spans.reduce((sum, span) => sum + span.end - span.start, 0))
  })

  it('stops on abort, storing nothing more and leaving no marker', async () => {
    vi.stubGlobal('caches', fakeCaches())
    const { handle, spans } = await indexed()
    const store = new ChunkStore('pkg')
    const controller = new AbortController()
    controller.abort()

    const result = await warmPackage(handle, spans, store, { signal: controller.signal })

    expect(result.complete).toBe(false)
    expect(result.stored).toBe(0)
    expect(await store.getWhole(WARM_ENTRY)).toBeUndefined()
  })

  it('passes over an entry that inflates past the size the index gave, and lands the rest', async () => {
    vi.stubGlobal('caches', fakeCaches())
    const { handle, spans } = await indexed()
    const store = new ChunkStore('pkg')
    spans[0].entries.find((entry) => entry.name === 'H5P.A-1.0/a.js')!.size = 10

    const result = await warmPackage(handle, spans, store, { signal: new AbortController().signal })

    expect(result).toEqual({ stored: 6, skipped: 1, complete: true })
    expect(await store.getWhole('H5P.A-1.0/a.js')).toBeUndefined()
    expect(await (await store.getWhole('H5P.B-1.0/b.js'))?.text()).toBe(script)
  })

  it('abandons a span whose bytes are not where the index said, and writes no marker', async () => {
    vi.stubGlobal('caches', fakeCaches())
    const { handle, spans } = await indexed()
    const store = new ChunkStore('pkg')
    // The second span's first entry, claimed 16 bytes early: no local header there.
    spans[1].entries[0].offset -= 16
    spans[1].start -= 16

    await expect(
      warmPackage(handle, spans, store, { signal: new AbortController().signal })
    ).rejects.toThrow(/no local header/)
    // The first span had already landed.
    expect(await (await store.getWhole('H5P.A-1.0/a.js'))?.text()).toBe(script)
    expect(await store.getWhole(WARM_ENTRY)).toBeUndefined()
  })
})
