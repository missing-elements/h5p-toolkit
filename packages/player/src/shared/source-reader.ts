import { Reader, type CreateReadableOptions } from '@zip.js/zip.js'
import { DIRECTORY_MAX_SIZE } from './constants.js'
import { PlayerError } from './protocol.js'
import type { SourceHandle } from './source.js'
import { streamSpan } from './span-stream.js'

/**
 * The zip.js side of a source, apart from `source.ts` as the one module importing zip.js: the
 * element probes a source but never reads an archive, so it must not carry it.
 */

/* ------------------------------------------------------------------ zip.js bridge */

/**
 * Presents a `SourceHandle` as a zip.js reader. zip.js asks only for the central directory and
 * local headers through this, and a read is refused over `DIRECTORY_MAX_SIZE`, so reads stay small.
 */
export class SourceReader extends Reader<SourceHandle> {
  size: number

  constructor(private readonly handle: SourceHandle) {
    super(handle)
    this.size = handle.size
  }

  async readUint8Array(index: number, length: number): Promise<Uint8Array> {
    if (length === 0) return new Uint8Array(0)
    const end = Math.min(index + length, this.size) - 1
    if (end < index) return new Uint8Array(0)
    // zip.js reads the directory in one call, at the length the end record declares: for a hostile
    // archive that is the whole file, held in memory by the Service Worker.
    const bytes = end - index + 1
    if (bytes > DIRECTORY_MAX_SIZE) {
      throw new PlayerError('bad-archive', `The archive's index is ${bytes} bytes, and the player reads one of at most ${DIRECTORY_MAX_SIZE}`)
    }
    return this.handle.read({ start: index, end })
  }

  /**
   * Streams a span in one read. Without this zip.js walks an entry in 64 kB steps: free over a
   * `File`, a request each over HTTP (a 218 MB video meant about 3,500 round trips).
   */
  createReadable(options: CreateReadableOptions = {}): ReadableStream<Uint8Array> {
    const start = options.offset ?? 0
    const end = Math.min(start + (options.size ?? this.size - start), this.size) - 1
    return streamSpan(this.handle, { start, end })
  }
}
