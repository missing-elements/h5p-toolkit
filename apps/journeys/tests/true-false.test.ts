import { beforeAll, describe, expect, it } from 'vitest'
import { journeys, patient, source } from './harness'

/**
 * True/False 1.8, as `scripts/h5p-true-false.js` runs it: one point, the author's own words for
 * right and wrong, and Retry and Show solution only after a wrong answer.
 */

const { build, play } = journeys()
const question = 'The Rhine flows into the North Sea.'
const behaviour = { feedbackOnCorrect: 'Yes: at Rotterdam. @score of @total.', feedbackOnWrong: 'It does, at Rotterdam. @score of @total.' }

beforeAll(async () => {
  await build('rhine', source('H5P.TrueFalse', { question, correct: 'true', behaviour }))
  await build('at-once', source('H5P.TrueFalse', { question, correct: 'true', behaviour: { autoCheck: true } }))
})

const check = /^Check/
const retry = /^Retry/
const solution = /^Show the solution/

describe('True/False', () => {
  it('scores the right answer its one point, says the author’s words, and offers no other go', async () => {
    const { frame, result, heard, says, checked } = await play('rhine')
    await frame.getByRole('radio', { name: 'True' }).click()
    await frame.getByRole('button', { name: check }).click()

    expect(await result()).toEqual({ raw: 1, max: 1, success: true })
    expect((await heard()).finished[0].result?.response).toBe('true')
    await says('Yes: at Rotterdam. 1 of 1.')
    await checked()
    expect(await frame.getByRole('button', { name: retry }).count()).toBe(0)
    expect(await frame.getByRole('button', { name: solution }).count()).toBe(0)
  })

  it('scores the wrong answer nothing, shows the right one on Show solution, and Retry starts over', async () => {
    const { frame, result, heard, says } = await play('rhine')
    await frame.getByRole('radio', { name: 'False' }).click()
    await frame.getByRole('button', { name: check }).click()

    expect(await result()).toEqual({ raw: 0, max: 1, success: false })
    expect((await heard()).finished[0].result?.response).toBe('false')
    await says('It does, at Rotterdam. 0 of 1.')

    await frame.getByRole('button', { name: solution }).click()
    await frame.locator('.h5p-true-false-answer.correct', { hasText: 'True' }).waitFor()

    await frame.getByRole('button', { name: retry }).click()
    // The script unchecks in a timeout of its own.
    await expect.poll(() => frame.getByRole('radio', { checked: true }).count()).toBe(0)
    await frame.getByRole('radio', { name: 'True' }).click()
    await frame.getByRole('button', { name: check }).click()
    expect(await result(2)).toEqual({ raw: 1, max: 1, success: true })
  })

  it('scores a check with nothing chosen as nothing', async () => {
    const { frame, result } = await play('rhine')
    await frame.getByRole('button', { name: check }).click()

    expect(await result()).toEqual({ raw: 0, max: 1, success: false })
  })

  it('checks as the learner chooses, where the author asked, and has no Check button', async () => {
    const { frame, result } = await play('at-once')
    expect(await frame.getByRole('button', { name: check }).count()).toBe(0)

    await frame.getByRole('radio', { name: 'True' }).click()

    expect(await result()).toEqual({ raw: 1, max: 1, success: true })
  })

  it('comes back with the answer a learner had chosen', async () => {
    const learner = await play('rhine', { resume: 'device', 'save-interval': '1' })
    await learner.frame.getByRole('radio', { name: 'False' }).click()
    await expect.poll(() => learner.saved(), patient).toEqual({ answer: false })

    await learner.comeBack()

    expect(await learner.frame.getByRole('radio', { checked: true }).innerText()).toContain('False')
    await learner.frame.getByRole('button', { name: check }).click()
    expect(await learner.result()).toEqual({ raw: 0, max: 1, success: false })
  })
})
