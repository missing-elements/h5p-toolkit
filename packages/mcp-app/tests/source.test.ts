import { PARSED_MAX_SIZE } from '@missing-elements/h5p-offline-player/plan'
import { describe, expect, it } from 'vitest'
import { fragmentFromSource, sourceFromFragment } from '../play/source'

/**
 * A link's `#source=`, read with no browser: what the play page and the build page take from it,
 * and the most they read (#382).
 */

const refused = `more than ${PARSED_MAX_SIZE} bytes`
const padded = (bytes: number) => `{"a":"${' '.repeat(bytes - 8)}"}`
const base64url = (text: string) => Buffer.from(text).toString('base64url')

describe('a link\'s source', () => {
  it('is read back as it was written into the link, deflated or not', async () => {
    const source = JSON.stringify({ type: 'H5P.TrueFalse', title: 'Rivers', params: { question: 'The Rhine flows north.'.repeat(40) } })
    const deflated = await fragmentFromSource(source)
    expect(deflated.length).toBeLessThan(source.length)
    expect(await sourceFromFragment(deflated)).toBe(source)
    expect(await sourceFromFragment(`#source=${base64url(source)}`)).toBe(source)
    expect(await sourceFromFragment(`#source=${encodeURIComponent(source)}`)).toBe(source)
    expect(await sourceFromFragment('#other=1')).toBeNull()
  })

  it('is read up to the player\'s JSON limit, deflated to a link of a few kB', async () => {
    const source = padded(PARSED_MAX_SIZE)
    const link = await fragmentFromSource(source)
    expect(link.length).toBeLessThan(PARSED_MAX_SIZE / 100)
    expect(await sourceFromFragment(link)).toBe(source)
  })

  it('is refused over the limit, and inflated no further than it', async () => {
    const link = await fragmentFromSource(padded(PARSED_MAX_SIZE + 1))
    expect(link.length).toBeLessThan(PARSED_MAX_SIZE / 100)
    await expect(sourceFromFragment(link)).rejects.toThrow(refused)
    // Cut short, the deflate would fail at its end: refused for its size, it was not read that far.
    const whole = Buffer.from((await fragmentFromSource(padded(PARSED_MAX_SIZE * 4))).slice('#source='.length), 'base64url')
    const cut = whole.subarray(0, whole.length / 2).toString('base64url')
    await expect(sourceFromFragment(`#source=${cut}`)).rejects.toThrow(refused)
    await expect(sourceFromFragment(`#source=${whole.subarray(0, 100).toString('base64url')}`)).rejects.toThrow('neither JSON nor deflated JSON')
  })

  it('is refused over the limit written as it is, too', async () => {
    const source = padded(PARSED_MAX_SIZE + 1)
    await expect(sourceFromFragment(`#source=${base64url(source)}`)).rejects.toThrow(refused)
    await expect(sourceFromFragment(`#source=${source}`)).rejects.toThrow(refused)
  })

  it('is refused for its length in base64 before it is decoded, and read at the limit', async () => {
    const atLimit = padded(PARSED_MAX_SIZE)
    expect(await sourceFromFragment(`#source=${Buffer.from(atLimit).toString('base64')}`)).toBe(atLimit)
    // Not base64 at all: said to be too large, so it was never handed to the decoder.
    await expect(sourceFromFragment(`#source=${'!'.repeat(Math.ceil(PARSED_MAX_SIZE / 3) * 4 + 1)}`)).rejects.toThrow(refused)
    await expect(sourceFromFragment('#source=!!!!')).rejects.toThrow('not base64url')
  })

  it('is counted in UTF-8 bytes, as the player counts a file, not in characters', async () => {
    // "é" is two bytes: at the limit in bytes, and a byte over it, with half as many characters.
    const atLimit = `{"a":"${'é'.repeat((PARSED_MAX_SIZE - 8) / 2)}"}`
    expect(Buffer.byteLength(atLimit)).toBe(PARSED_MAX_SIZE)
    expect(await sourceFromFragment(`#source=${atLimit}`)).toBe(atLimit)
    const over = `{"a":"x${atLimit.slice(6)}`
    expect(over.length).toBeLessThan(PARSED_MAX_SIZE / 2 + 8)
    await expect(sourceFromFragment(`#source=${over}`)).rejects.toThrow(refused)
    await expect(sourceFromFragment(`#source=${encodeURIComponent(over)}`)).rejects.toThrow(refused)
    await expect(sourceFromFragment(`#source=${base64url(over)}`)).rejects.toThrow(refused)
  })
})
