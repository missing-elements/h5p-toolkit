import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { journeys, source, type Learner } from './harness'

/**
 * Image Hotspots 1.11, as `scripts/hotspot.js` and `popup.js` run it: a spot opens its words over
 * the picture, one at a time, and the type scores, reports and keeps nothing.
 */

const { build, play } = journeys()
/** The demo's own picture: the journeys carry no file of their own. */
const media = resolve(import.meta.dirname, '../../demo/demo')

const spot = (x: number, y: number, header: string, words: string, more: Record<string, unknown> = {}) => ({
  position: { x, y },
  header,
  content: [{ library: 'H5P.Text', params: { text: `<p>${words}</p>` } }],
  ...more
})
const delta = (more: Record<string, unknown> = {}) =>
  source('H5P.ImageHotspots', {
    image: { path: 'og-image.png' },
    backgroundImageAltText: 'A river delta seen from above',
    hotspots: [spot(30, 40, 'Main channel', 'Most of the water flows here.', more), spot(70, 65, 'Mouth', 'Here the river meets the sea.')]
  })

beforeAll(async () => {
  await build('delta', delta(), media)
  await build('wide', delta({ alwaysFullscreen: true }), media)
})

/** A spot by its place among the spots: while a popup is open, the spots are hidden from a screen reader. */
const spotAt = ({ frame }: Learner, index: number) => frame.locator('.h5p-image-hotspot').nth(index)
const popup = ({ frame }: Learner) => frame.getByRole('dialog')
/** Waits for a popup with `words` to have arrived: it slides in for 300 ms, takes the focus, and its spot ignores a press till then. */
const opened = async (learner: Learner, words: string) => {
  await popup(learner).getByText(words).waitFor()
  await expect.poll(() => popup(learner).evaluate((dialog) => dialog === document.activeElement)).toBe(true)
}
const closed = (learner: Learner) => popup(learner).waitFor({ state: 'detached' })

describe('Image Hotspots', () => {
  it('opens a spot’s words under its header on a press, and moves the focus into them', async () => {
    const learner = await play('delta')
    expect(await popup(learner).count()).toBe(0)

    await learner.frame.getByRole('button', { name: 'Main channel' }).click()
    await opened(learner, 'Most of the water flows here.')
    expect(await popup(learner).innerText()).toMatch(/^Main channel\s+Most of the water flows here\.$/)
  })

  it('closes from its own Close, and leaves the spots within reach again', async () => {
    const learner = await play('delta')
    await learner.frame.getByRole('button', { name: 'Main channel' }).click()
    await opened(learner, 'Most of the water flows here.')
    // While one is open the spots are out of the tab order.
    expect(await learner.frame.locator('.h5p-image-hotspot[tabindex="0"]').count()).toBe(0)

    await learner.frame.getByRole('button', { name: 'Close' }).click()
    await closed(learner)
    expect(await learner.frame.locator('.h5p-image-hotspot[tabindex="0"]').count()).toBe(2)
  })

  it('lays a spot’s words beside it, over the other spot, and closes on a press on the picture', async () => {
    const learner = await play('delta')
    await spotAt(learner, 0).click()
    await opened(learner, 'Most of the water flows here.')
    // One at a time: the words lie over the spot to the right, which cannot be pressed until they go.
    const words = await popup(learner).boundingBox()
    const other = await spotAt(learner, 1).boundingBox()
    if (!words || !other) throw new Error('The popup or the other spot is not on the page')
    expect(other.x).toBeGreaterThan(words.x)
    expect(other.x + other.width).toBeLessThan(words.x + words.width)

    const picture = await learner.frame.locator('.h5p-image-hotspots-container').boundingBox()
    if (!picture) throw new Error('No picture on the page')
    await learner.page.mouse.click(picture.x + picture.width * 0.1, picture.y + picture.height * 0.85)
    await closed(learner)

    await spotAt(learner, 1).click()
    await opened(learner, 'Here the river meets the sea.')
  })

  it('opens on Enter and on Space, and Close by key gives the spot the focus back', async () => {
    const learner = await play('delta')
    await spotAt(learner, 1).focus()
    await learner.page.keyboard.press('Enter')
    await opened(learner, 'Here the river meets the sea.')

    await learner.frame.getByRole('button', { name: 'Close' }).focus()
    await learner.page.keyboard.press('Enter')
    await closed(learner)
    await expect.poll(() => spotAt(learner, 1).evaluate((button) => button === document.activeElement)).toBe(true)

    await learner.page.keyboard.press('Space')
    await opened(learner, 'Here the river meets the sea.')
  })

  it('lays a spot’s words over the whole picture where the author asked for that', async () => {
    const beside = await play('delta')
    await beside.frame.getByRole('button', { name: 'Main channel' }).click()
    await opened(beside, 'Most of the water flows here.')
    const wide = await play('wide')
    await wide.frame.getByRole('button', { name: 'Main channel' }).click()
    await opened(wide, 'Most of the water flows here.')

    const picture = (learner: Learner) => learner.frame.locator('.h5p-image-hotspots-container').boundingBox()
    const widths = async (learner: Learner) => [Math.round((await popup(learner).boundingBox())?.width ?? 0), Math.round((await picture(learner))?.width ?? 0)]
    // Beside its spot a popup takes the room to the spot's right; over the picture it takes all of it.
    await expect.poll(async () => { const [words, whole] = await widths(wide); return words === whole }).toBe(true)
    const [words, whole] = await widths(beside)
    expect(words).toBeLessThan(whole * 0.75)
  })

  it('reports nothing and keeps nothing: a learner who comes back finds every spot closed', async () => {
    const learner = await play('delta', { resume: 'device', 'save-interval': '1' })
    await learner.frame.getByRole('button', { name: 'Main channel' }).click()
    await opened(learner, 'Most of the water flows here.')
    // Long enough for a save, were there a state to save.
    await learner.page.waitForTimeout(2500)
    const { statements, finished, saved } = await learner.heard()
    expect(statements.filter((statement) => statement.result)).toEqual([])
    expect(finished).toEqual([])
    expect(saved.filter((save) => save.data !== null)).toEqual([])

    await learner.comeBack()
    await spotAt(learner, 0).waitFor()
    expect(await popup(learner).count()).toBe(0)
  })
})
