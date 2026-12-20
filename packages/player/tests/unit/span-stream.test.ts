import { describe, expect, it } from 'vitest'
import { SEGMENT_CONCURRENCY, SEGMENT_SIZE } from '../../src/shared/constants'
import type { ByteRange } from '../../src/shared/range'
import type { SourceHandle } from '../../src/shared/source'
import { streamSpan } from '../../src/shared/span-stream'

/** A large span over several connections, on a host that fails one of them. */

describe('streamSpan over several connections', () => {
  it('stops the other segments when one fails, rather than leave them downloading', async () => {
    const opened: number[] = []
    const cancelled: number[] = []
    const handle = {
      descriptor: { type: 'range-http', url: 'https://host.example/a.h5p', size: 40 * SEGMENT_SIZE },
      stream: async (range: ByteRange) => {
        const index = range.start / SEGMENT_SIZE
        opened.push(index)
        let sent = false
        return new ReadableStream<Uint8Array>({
          pull(controller) {
            // A first chunk, so the others open; then the first fails, and the rest hang.
            if (!sent) {
              sent = true
              controller.enqueue(new Uint8Array(16))
              return
            }
            if (index === 0) {
              controller.error(new TypeError('the connection was reset'))
              return
            }
            return new Promise<void>(() => {})
          },
          cancel() {
            cancelled.push(index)
          }
        })
      }
    } as unknown as SourceHandle

    const reader = streamSpan(handle, { start: 0, end: 40 * SEGMENT_SIZE - 1 }).getReader()
    await expect(
      (async () => {
        for (;;) if ((await reader.read()).done) return
      })()
    ).rejects.toThrow('the connection was reset')
    expect(opened).toHaveLength(SEGMENT_CONCURRENCY)
    expect(cancelled.sort()).toEqual(opened.filter((index) => index !== 0).sort())
  })
})
