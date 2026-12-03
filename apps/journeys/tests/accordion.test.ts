import { beforeAll, describe, expect, it } from 'vitest'
import { journeys, source, type Learner } from './harness'

/**
 * Accordion 1.0, as `h5p-accordion.js` runs it: every panel shut at first, one open at a time,
 * moved through by the arrow keys. It scores nothing, has no result and keeps nothing.
 */

const { build, play } = journeys()

const panel = (title: string, words: string) => ({ title, content: { library: 'H5P.AdvancedText', params: { text: `<p>${words}</p>` } } })

beforeAll(async () => {
  await build(
    'river',
    source('H5P.Accordion', {
      panels: [panel('Source', 'Where a river begins.'), panel('Course', 'The way it takes.'), panel('Mouth', 'Where it ends, in a sea or a lake.')]
    })
  )
})

const title = ({ frame }: Learner, name: string) => frame.getByRole('button', { name })
/** The titles of the panels that are open, as a screen reader is told. */
const open = ({ frame }: Learner) => frame.locator('.h5p-panel-button[aria-expanded="true"]').allInnerTexts()
/** Waits for a panel's words to be there, or gone: a panel slides for 200 ms. */
const shows = ({ frame }: Learner, words: string, state: 'visible' | 'hidden' = 'visible') => frame.getByText(words).waitFor({ state })

describe('Accordion', () => {
  it('starts with every panel shut, and opens one on a press of its title', async () => {
    const learner = await play('river')
    expect(await open(learner)).toEqual([])
    expect(await learner.frame.getByText('Where a river begins.').isVisible()).toBe(false)

    await title(learner, 'Source').click()
    await shows(learner, 'Where a river begins.')
    expect(await open(learner)).toEqual(['Source'])
  })

  it('shuts the open panel when another is opened, and an open one on a second press of its title', async () => {
    const learner = await play('river')
    await title(learner, 'Source').click()
    await shows(learner, 'Where a river begins.')

    await title(learner, 'Mouth').click()
    await shows(learner, 'Where it ends, in a sea or a lake.')
    await shows(learner, 'Where a river begins.', 'hidden')
    expect(await open(learner)).toEqual(['Mouth'])

    await title(learner, 'Mouth').click()
    await shows(learner, 'Where it ends, in a sea or a lake.', 'hidden')
    expect(await open(learner)).toEqual([])
  })

  it('moves between the titles with the arrow keys, stops at the ends, and opens with Enter and Space', async () => {
    const learner = await play('river')
    const focused = () => learner.frame.locator('.h5p-panel-button:focus').allInnerTexts()
    await title(learner, 'Source').focus()

    await learner.page.keyboard.press('ArrowUp')
    expect(await focused()).toEqual(['Source'])
    await learner.page.keyboard.press('ArrowDown')
    await learner.page.keyboard.press('ArrowRight')
    await learner.page.keyboard.press('ArrowDown')
    expect(await focused()).toEqual(['Mouth'])
    await learner.page.keyboard.press('ArrowLeft')
    expect(await focused()).toEqual(['Course'])

    await learner.page.keyboard.press('Enter')
    await shows(learner, 'The way it takes.')
    await learner.page.keyboard.press('Space')
    await shows(learner, 'The way it takes.', 'hidden')
  })

  it('says it was consumed as it starts, and nothing more: no result, and a learner who comes back finds every panel shut', async () => {
    const learner = await play('river', { resume: 'device', 'save-interval': '1' })
    await title(learner, 'Course').click()
    await shows(learner, 'The way it takes.')
    // Long enough for a save, were there a state to save.
    await learner.page.waitForTimeout(2500)

    const { statements, finished, saved } = await learner.heard()
    // `consumed` (its id ends in `consume`), complete and unscored, from `attach`; a panel says nothing.
    expect(await learner.verbs()).toEqual(['consume'])
    expect(statements[0].result).toEqual({ completion: true })
    expect(finished).toEqual([])
    expect(saved.filter((save) => save.data !== null)).toEqual([])

    await learner.comeBack()
    await title(learner, 'Course').waitFor()
    expect(await open(learner)).toEqual([])
  })
})
