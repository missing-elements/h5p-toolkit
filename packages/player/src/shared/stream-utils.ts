import { STORED } from './local-header.js'
import { PlayerError } from './protocol.js'
import type { ByteRange } from './range.js'

/**
 * Restricts a byte stream to an inclusive range without buffering it, to answer a `Range` request
 * from an entry the cache holds in one piece.
 */
export function sliceStream(
  source: ReadableStream<Uint8Array>,
  range: ByteRange
): ReadableStream<Uint8Array> {
  const wanted = range.end - range.start + 1
  let seen = 0
  let emitted = 0

  const transform = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      if (emitted >= wanted) return

      const chunkStart = seen
      seen += chunk.length

      // Everything before the range: drop it.
      if (seen <= range.start) return

      const from = Math.max(0, range.start - chunkStart)
      const to = Math.min(chunk.length, from + (wanted - emitted))
      const slice = chunk.subarray(from, to)

      emitted += slice.length
      controller.enqueue(slice)

      if (emitted >= wanted) controller.terminate()
    }
  })

  void source.pipeTo(transform.writable).catch(() => {
    // `terminate()` above aborts the pipe once the range is satisfied; that is the normal end.
  })

  return transform.readable
}

/**
 * A stream opened only once read: a constructed stream is pulled at once, so one nobody consumes
 * would open a request for its whole span and hang. The server and span reader hand out those.
 */
export function deferredStream(open: () => Promise<ReadableStream<Uint8Array>>): ReadableStream<Uint8Array> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        reader ??= (await open()).getReader()
        const { done, value } = await reader.read()
        if (done) controller.close()
        else controller.enqueue(value)
      },
      async cancel(reason) {
        await reader?.cancel(reason)
      }
    },
    { highWaterMark: 0 }
  )
}

/**
 * An entry's bytes as stored, inflated when deflated, by the native codec zip.js would use. The lib
 * types its input as `BufferSource`, stricter than the views it gets, so the one cast is here.
 */
export function inflated(
  stored: ReadableStream<Uint8Array>,
  entry: { name: string; method: number; compressedSize: number; size: number }
): ReadableStream<Uint8Array> {
  const held = heldTo(entry.size, entry.name)
  if (entry.method === STORED || entry.compressedSize === 0) return stored.pipeThrough(held)
  const inflate = new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>
  return stored.pipeThrough(inflate).pipeThrough(held)
}

/**
 * Fails a stream that runs past `size`, as zip.js does for what it reads: the native codec knows
 * no declared size, and a few MB that inflate without end would fill the store and evict the rest.
 */
function heldTo(size: number, name: string): TransformStream<Uint8Array, Uint8Array> {
  let seen = 0
  return new TransformStream({
    transform(chunk, controller) {
      seen += chunk.length
      if (seen > size) throw new PlayerError('bad-archive', `${name} is longer than the ${size} bytes its archive declares`)
      controller.enqueue(chunk)
    }
  })
}
