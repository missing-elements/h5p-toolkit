import { describe, expect, it } from 'vitest'
import { abortable } from '../../src/abortable'

/** A load of one step, the answer it waits for, and whether each write found the load replaced. */
function loadOfOneStep() {
  const controller = new AbortController()
  const step = abortable(controller.signal)
  let answer!: (value: string) => void
  const waited = new Promise<string>((resolve) => (answer = resolve))
  const wrote: boolean[] = []
  const load = (async () => {
    step(await waited)
    wrote.push(controller.signal.aborted)
  })().catch(() => {})
  return { controller, answer, wrote, load }
}

describe('a load step', () => {
  it('hands the awaited value on while the load goes on', async () => {
    const step = abortable(new AbortController().signal)
    expect(step(await Promise.resolve(7))).toBe(7)
    await expect((async () => step(await Promise.reject(new Error('failed'))))()).rejects.toThrow('failed')
  })

  it('throws the abort once the load is replaced', () => {
    const controller = new AbortController()
    const step = abortable(controller.signal)
    controller.abort()
    expect(() => step(1)).toThrow(expect.objectContaining({ name: 'AbortError' }))
  })

  it('writes nothing for a load replaced while it waited', async () => {
    const { controller, answer, wrote, load } = loadOfOneStep()
    controller.abort()
    answer('reply')
    await load
    expect(wrote).toEqual([])
  })

  // A host that sets a new `src` from an event of the same task: the abort comes a microtask after
  // the answer. A step that were a promise of its own would resume a turn late, and write after it.
  it('leaves no turn between the answer and what follows it', async () => {
    const { controller, answer, wrote, load } = loadOfOneStep()
    answer('reply')
    void Promise.resolve().then(() => controller.abort())
    await load
    expect(wrote).toEqual([false])
  })
})
