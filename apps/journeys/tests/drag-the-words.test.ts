import { beforeAll, describe, expect, it } from 'vitest'
import { dragsWords, journeys, patient, source, type Learner } from './harness'

/**
 * Drag the Words 1.10, as `dist/h5p-drag-text.js` scores it: a point for each zone that holds a
 * word with its text, nothing off for a wrong one, and each drop judged at once where asked.
 */

const { build, play } = journeys()
const textField = 'Vienna lies on the *Danube*.\nRome lies on the *Tiber*.'
const overallFeedback = [
  { from: 0, to: 50, feedback: '@score of @total: look at a map.' },
  { from: 51, to: 100, feedback: 'All @total.' }
]

beforeAll(async () => {
  await build('cities', source('H5P.DragText', { textField, distractors: '*Volga*', overallFeedback }))
  await build('twins', source('H5P.DragText', { textField: 'A *cat* chases a *mouse*, and the *cat* wins.' }))
  await build('at-once', source('H5P.DragText', { textField, behaviour: { instantFeedback: true } }))
})

const check = /^Check/
const retry = /^Retry/
const solution = /^Show the solution/
/** A word still to be placed, and a zone by its place in the text. */
const word = ({ frame }: Learner, text: string) => frame.locator('.h5p-drag-draggables-container .h5p-draggable', { hasText: text }).first()
const zone = ({ frame }: Learner, index: number) => frame.locator('.h5p-dropzone').nth(index)

describe.skipIf(!dragsWords)('Drag the Words', () => {
  it('gives a point for each zone that holds its word, and then leaves nothing to try', async () => {
    const learner = await play('cities')
    await learner.drag(word(learner, 'Danube'), zone(learner, 0))
    await learner.drag(word(learner, 'Tiber'), zone(learner, 1))
    await learner.frame.getByRole('button', { name: check }).click()

    expect(await learner.result()).toEqual({ raw: 2, max: 2, success: undefined })
    await learner.says('All 2.')
    await learner.checked()
    expect(await learner.frame.getByRole('button', { name: retry }).count()).toBe(0)
    expect(await learner.frame.getByRole('button', { name: solution }).count()).toBe(0)
  })

  it('scores words in each other’s zones nothing, says the author’s words for the range, and shows where they go', async () => {
    const learner = await play('cities')
    await learner.drag(word(learner, 'Tiber'), zone(learner, 0))
    await learner.drag(word(learner, 'Danube'), zone(learner, 1))
    await learner.frame.getByRole('button', { name: check }).click()

    expect(await learner.result()).toEqual({ raw: 0, max: 2, success: undefined })
    await learner.says('0 of 2: look at a map.')

    await learner.frame.getByRole('button', { name: solution }).click()
    const shown = () => learner.frame.locator('.h5p-drag-show-solution-container:visible').allInnerTexts()
    await expect.poll(shown).toEqual([expect.stringContaining('Danube'), expect.stringContaining('Tiber')])
  })

  it('takes nothing off for a wrong word or an empty zone, and Retry puts every word back', async () => {
    const learner = await play('cities')
    await learner.drag(word(learner, 'Danube'), zone(learner, 0))
    await learner.drag(word(learner, 'Volga'), zone(learner, 1))
    await learner.frame.getByRole('button', { name: check }).click()
    expect(await learner.result()).toEqual({ raw: 1, max: 2, success: undefined })

    await learner.frame.getByRole('button', { name: retry }).click()
    await expect.poll(() => learner.frame.locator('.h5p-drag-draggables-container .h5p-draggable').count()).toBe(3)
    await learner.drag(word(learner, 'Danube'), zone(learner, 0))
    await learner.frame.getByRole('button', { name: check }).click()
    expect(await learner.result(2)).toEqual({ raw: 1, max: 2, success: undefined })
  })

  it('takes either of two words with the same text in a zone for it', async () => {
    const learner = await play('twins')
    const cats = learner.frame.locator('.h5p-drag-draggables-container .h5p-draggable', { hasText: 'cat' })
    // The last of the two into the first zone for one, so each lands where the other was written.
    await learner.drag(cats.last(), zone(learner, 0))
    await learner.drag(word(learner, 'mouse'), zone(learner, 1))
    await learner.drag(word(learner, 'cat'), zone(learner, 2))
    await learner.frame.getByRole('button', { name: check }).click()

    expect(await learner.result()).toEqual({ raw: 3, max: 3, success: undefined })
  })

  it('judges each drop at once where the author asked, and reports once every zone is filled', async () => {
    const learner = await play('at-once')
    expect(await learner.frame.getByRole('button', { name: check }).count()).toBe(0)

    await learner.drag(word(learner, 'Danube'), zone(learner, 0))
    // Marked right at once, and the word held where it is.
    await zone(learner, 0).locator('.h5p-dropzone-correct .h5p-draggable-correct.ui-draggable-disabled').waitFor()

    await learner.drag(word(learner, 'Tiber'), zone(learner, 1))
    // One result, for both: one sent on the first drop would have reached the page first.
    expect(await learner.result()).toEqual({ raw: 2, max: 2, success: undefined })
  })

  it('comes back with each word in the zone a learner had left it in', async () => {
    const learner = await play('cities', { resume: 'device', 'save-interval': '1' })
    await learner.drag(word(learner, 'Tiber'), zone(learner, 1))
    // The word by its place in the text and the zone by its own, whatever order the words were shown in.
    await expect.poll(() => learner.saved(), patient).toEqual([{ draggable: 1, droppable: 1 }])

    await learner.comeBack()

    expect(await zone(learner, 1).innerText()).toContain('Tiber')
    await learner.drag(word(learner, 'Danube'), zone(learner, 0))
    await learner.frame.getByRole('button', { name: check }).click()
    expect(await learner.result()).toEqual({ raw: 2, max: 2, success: undefined })
  })
})
