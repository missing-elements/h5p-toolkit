import { BlobWriter, TextReader, Uint8ArrayReader, ZipWriter, configure } from '@zip.js/zip.js'
import type { SourceHandle } from '../../../src/shared/source'
import type { ByteRange } from '../../../src/shared/range'

configure({ useWebWorkers: false })

export type Files = Record<string, string | Uint8Array<ArrayBuffer>>

/**
 * A real archive from zip.js, in memory. `descriptors: true` adds every entry from a stream,
 * which is how a writer that cannot seek ends up putting the sizes after the data.
 */
export async function zipOf(files: Files, options: { descriptors?: boolean; stored?: string[] } = {}) {
  const writer = new ZipWriter(new BlobWriter('application/zip'))
  for (const [name, content] of Object.entries(files)) {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
    const reader = options.descriptors
      ? new Blob([bytes]).stream()
      : typeof content === 'string'
        ? new TextReader(content)
        : new Uint8ArrayReader(content)
    await writer.add(name, reader, {
      dataDescriptor: options.descriptors ?? false,
      level: options.stored?.includes(name) ? 0 : undefined
    })
  }
  return new Uint8Array(await (await writer.close()).arrayBuffer())
}

/** A handle over bytes in memory that counts what is read and what is streamed from it. */
export function memoryHandle(bytes: Uint8Array<ArrayBuffer>) {
  const reads: ByteRange[] = []
  const streams: ByteRange[] = []
  const handle: SourceHandle = {
    descriptor: { type: 'file', name: 'a.h5p', size: bytes.length, lastModified: 0 },
    size: bytes.length,
    async read(range) {
      reads.push(range)
      return bytes.subarray(range.start, range.end + 1)
    },
    async stream(range) {
      streams.push(range)
      return new Blob([bytes.subarray(range.start, range.end + 1)]).stream()
    }
  }
  return { handle, reads, streams }
}

export const manifest = (mainLibrary: string, deps: Array<[string, number, number]>) =>
  JSON.stringify({
    title: 'test',
    mainLibrary,
    preloadedDependencies: deps.map(([machineName, majorVersion, minorVersion]) => ({
      machineName,
      majorVersion,
      minorVersion
    }))
  })

export const collect = async (stream: ReadableStream<Uint8Array>) =>
  new Uint8Array(await new Response(stream).arrayBuffer())

/**
 * The archive with `name` declaring `size` as its inflated size, in its local header and the
 * central directory alike: what a corrupt writer, or a hostile one, leaves behind.
 */
export function declaring(bytes: Uint8Array<ArrayBuffer>, name: string, size: number): Uint8Array<ArrayBuffer> {
  const out = bytes.slice()
  const view = new DataView(out.buffer)
  const wanted = new TextEncoder().encode(name)
  for (let at = 0; at + 46 <= out.length; at += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) continue
    const stored = out.subarray(at + 46, at + 46 + view.getUint16(at + 28, true))
    if (stored.length !== wanted.length || !stored.every((byte, i) => byte === wanted[i])) continue
    view.setUint32(at + 24, size, true)
    view.setUint32(view.getUint32(at + 42, true) + 22, size, true)
    return out
  }
  throw new Error(`No ${name} in the archive`)
}

/** The archive with `flag` set in `name`'s general-purpose flags, in its local header and the central directory. */
export function withFlag(bytes: Uint8Array<ArrayBuffer>, name: string, flag: number): Uint8Array<ArrayBuffer> {
  const out = bytes.slice()
  const view = new DataView(out.buffer)
  const wanted = new TextEncoder().encode(name)
  for (let at = 0; at + 46 <= out.length; at += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) continue
    const stored = out.subarray(at + 46, at + 46 + view.getUint16(at + 28, true))
    if (stored.length !== wanted.length || !stored.every((byte, i) => byte === wanted[i])) continue
    view.setUint16(at + 8, view.getUint16(at + 8, true) | flag, true)
    const local = view.getUint32(at + 42, true)
    view.setUint16(local + 6, view.getUint16(local + 6, true) | flag, true)
    return out
  }
  throw new Error(`No ${name} in the archive`)
}
