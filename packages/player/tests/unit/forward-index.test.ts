import { describe, expect, it } from 'vitest'
import { LocalHeaderScanner } from '../../src/shared/forward-index'
import { zipOf, type Files } from './helpers/archives'

const bytesOf = (files: Files) =>
  Object.fromEntries(
    Object.entries(files).map(([name, content]) => [
      name,
      typeof content === 'string' ? new TextEncoder().encode(content) : content
    ])
  )

function descriptorFlags(archive: Uint8Array): boolean[] {
  // Read bit 3 of the first local header only: enough to prove which kind of archive this is.
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength)
  return [(view.getUint16(6, true) & 0x0008) !== 0]
}

function scan(archive: Uint8Array, chunk: number) {
  const scanner = new LocalHeaderScanner()
  for (let at = 0; at < archive.length; at += chunk) scanner.push(archive.subarray(at, at + chunk))
  scanner.finish()
  return scanner
}

/** A stored entry's local header whose sizes are `0xFFFFFFFF`, so they are `extra`'s zip64 field's. */
function zip64Header(name: string, extra: Uint8Array, flags = 0): Uint8Array {
  const nameBytes = new TextEncoder().encode(name)
  const header = new Uint8Array(30 + nameBytes.length + extra.length)
  const view = new DataView(header.buffer)
  view.setUint32(0, 0x04034b50, true)
  view.setUint16(4, 45, true)
  view.setUint16(6, flags, true)
  view.setUint32(18, 0xffffffff, true)
  view.setUint32(22, 0xffffffff, true)
  view.setUint16(26, nameBytes.length, true)
  view.setUint16(28, extra.length, true)
  header.set(nameBytes, 30)
  header.set(extra, 30 + nameBytes.length)
  return header
}

/** The bytes of an entry, located only from what the scanner said, inflated back to the original. */
async function recover(
  archive: Uint8Array<ArrayBuffer>,
  entry: { method: number; dataStart: number; compressedSize: number }
) {
  const span = archive.subarray(entry.dataStart, entry.dataStart + entry.compressedSize)
  if (entry.method === 0) return new Uint8Array(span)
  const inflated = new Blob([span]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(inflated).arrayBuffer())
}

const media = new Uint8Array(200_000).map((_, i) => (i * 31 + 7) % 251)
const files: Files = {
  'h5p.json': JSON.stringify({ title: 'x', mainLibrary: 'H5P.A' }),
  'H5P.A-1.0/library.json': '{"machineName":"H5P.A"}',
  'H5P.A-1.0/a.js': 'void 0;'.repeat(400),
  'content/content.json': '{}',
  'content/images/one.bin': media
}

describe('LocalHeaderScanner', () => {
  for (const chunk of [1, 7, 4096, 1 << 20]) {
    it(`indexes a plain archive fed in ${chunk}-byte chunks`, async () => {
      const archive = await zipOf(files, { stored: ['content/images/one.bin'] })
      expect(descriptorFlags(archive)).toEqual([false])

      const scanner = scan(archive, chunk)
      expect(scanner.entries.map((e) => e.name)).toEqual(Object.keys(files))
      expect(scanner.done).toBe(true)
      expect(scanner.stopped).toBe('central-directory')

      const expected = bytesOf(files)
      for (const entry of scanner.entries) {
        expect(await recover(archive, entry), entry.name).toEqual(expected[entry.name])
        expect(entry.uncompressedSize).toBe(expected[entry.name].length)
      }
    })
  }

  for (const chunk of [1, 13, 65_536]) {
    it(`resolves data-descriptor entries, stored and deflated, in ${chunk}-byte chunks`, async () => {
      const archive = await zipOf(files, { descriptors: true, stored: ['content/images/one.bin'] })
      expect(descriptorFlags(archive)).toEqual([true])

      const scanner = scan(archive, chunk)
      expect(scanner.entries.map((e) => e.name)).toEqual(Object.keys(files))
      expect(scanner.done).toBe(true)

      const expected = bytesOf(files)
      for (const entry of scanner.entries) {
        // Sizes came from the descriptor, found by scanning the data itself.
        expect(entry.uncompressedSize, entry.name).toBe(expected[entry.name].length)
        expect(await recover(archive, entry), entry.name).toEqual(expected[entry.name])
      }
    })
  }

  it('is not fooled by a stored payload that contains the descriptor signature', async () => {
    // The signature bytes, followed by a size that does not match where they sit.
    const trap = new Uint8Array([...new Uint8Array(100), 0x50, 0x4b, 0x07, 0x08, 1, 2, 3, 4, 9, 9, 9, 9, 0, 0, 0, 0, ...new Uint8Array(50)])
    const archive = await zipOf({ 'a.bin': trap, 'b.txt': 'after' }, { descriptors: true, stored: ['a.bin'] })

    const scanner = scan(archive, 5)
    expect(scanner.entries.map((e) => e.name)).toEqual(['a.bin', 'b.txt'])
    expect(await recover(archive, scanner.entries[0])).toEqual(trap)
  })

  it('lists only entries whose data has fully passed, and says how far it has accounted for', async () => {
    const archive = await zipOf(files, { stored: ['content/images/one.bin'] })
    const last = scan(archive, archive.length).entries.at(-1)!
    const scanner = new LocalHeaderScanner()

    // Stop partway through the last entry's data: its header has been read, its bytes have not.
    scanner.push(archive.subarray(0, last.dataStart + 1000))

    expect(scanner.entries.map((e) => e.name)).toEqual(Object.keys(files).slice(0, -1))
    // Accounted for up to where the in-transit entry begins, and not a byte further.
    expect(scanner.parsedTo).toBe(last.headerOffset)
    expect(scanner.done).toBe(false)
    expect(scanner.stopped).toBeNull()

    scanner.push(archive.subarray(last.dataStart + 1000))
    scanner.finish()
    expect(scanner.entries.at(-1)?.name).toBe(last.name)
    expect(scanner.done).toBe(true)
  })

  it('gives up on a descriptor entry whose descriptor never comes, without inventing one', async () => {
    const archive = await zipOf({ 'a.bin': media }, { descriptors: true, stored: ['a.bin'] })
    const scanner = new LocalHeaderScanner()
    // Everything up to just before the descriptor.
    const dataEnd = 30 + 'a.bin'.length + media.length
    scanner.push(archive.subarray(0, dataEnd + 2))
    scanner.finish()

    expect(scanner.entries).toEqual([])
    expect(scanner.stopped).toBe('unresolved-descriptor')
  })

  it('stops, and throws nothing, on a zip64 field cut short or naming a size no number holds', () => {
    const field = (declared: number, ...sizes: bigint[]) => {
      const bytes = new Uint8Array(4 + sizes.length * 8)
      const view = new DataView(bytes.buffer)
      view.setUint16(0, 0x0001, true)
      view.setUint16(2, declared, true)
      sizes.forEach((size, i) => view.setBigUint64(4 + i * 8, size, true))
      return bytes
    }
    // A field that says 16 bytes and carries 8, whether both sizes are its or only the inflated
    // one, which those 8 hold; and one whose sizes are 2^60.
    const inflatedOnly = zip64Header('a.bin', field(16, 5n))
    new DataView(inflatedOnly.buffer).setUint32(18, 5, true)
    for (const header of [zip64Header('a.bin', field(16, 5n)), inflatedOnly, zip64Header('a.bin', field(16, 1n << 60n, 1n << 60n))]) {
      const scanner = new LocalHeaderScanner()
      expect(() => scanner.push(new Uint8Array([...header, ...new Uint8Array(64)]))).not.toThrow()
      expect(scanner.stopped).toBe('bad-header')
      expect(scanner.entries).toEqual([])
    }
  })

  it('passes over a descriptor whose zip64 size no number holds, and throws nothing', () => {
    const descriptor = new Uint8Array(24)
    const view = new DataView(descriptor.buffer)
    view.setUint32(0, 0x08074b50, true)
    view.setBigUint64(8, 1n << 60n, true)
    view.setBigUint64(16, 1n << 60n, true)
    const header = zip64Header('a.bin', new Uint8Array([1, 0, 16, 0, ...new Uint8Array(16)]), 0x0008)
    const scanner = new LocalHeaderScanner()
    expect(() => scanner.push(new Uint8Array([...header, ...new Uint8Array(10), ...descriptor]))).not.toThrow()
    scanner.finish()
    expect(scanner.entries).toEqual([])
    expect(scanner.stopped).toBe('unresolved-descriptor')
  })

  it('stops on bytes that are not a local header', () => {
    const scanner = new LocalHeaderScanner()
    scanner.push(new TextEncoder().encode('<!doctype html><html>a login page</html>'))
    expect(scanner.stopped).toBe('bad-signature')
    expect(scanner.entries).toEqual([])
  })
})

describe('LocalHeaderScanner.snapshot, with the store behind the scan', () => {
  it('names only the entries that lie whole below what is stored, and is not done until all do', async () => {
    const scanner = scan(await zipOf(files), 4096)
    const [manifest, library, script] = scanner.entries
    const endOf = (entry: { dataStart: number; compressedSize: number }) => entry.dataStart + entry.compressedSize

    // The scan has reached the central directory; the store holds up to the middle of the script.
    const cut = scanner.snapshot(endOf(script) - 1)
    expect(cut.entries.map((entry) => entry.name)).toEqual([manifest.name, library.name])
    expect(cut.parsedTo).toBe(endOf(library))
    // Not done: a reader told so would take the script, and all after it, for absent.
    expect(cut).toMatchObject({ done: false, stopped: null })

    expect(scanner.snapshot(endOf(script)).entries).toHaveLength(3)
    expect(scanner.snapshot(0)).toEqual({ entries: [], parsedTo: 0, done: false, stopped: null })
  })

  it('is the whole scan once everything found is stored, and when no store is named', async () => {
    const scanner = scan(await zipOf(files), 4096)
    const whole = scanner.snapshot()

    expect(whole).toMatchObject({ done: true, stopped: 'central-directory' })
    expect(whole.entries).toHaveLength(Object.keys(files).length)
    expect(scanner.snapshot(scanner.parsedTo)).toEqual(whole)
  })
})
