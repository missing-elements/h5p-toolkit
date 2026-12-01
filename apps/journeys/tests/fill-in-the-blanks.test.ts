import { beforeAll, describe, expect, it } from 'vitest'
import { journeys, patient, source } from './harness'

/**
 * Fill in the Blanks 1.14, as `js/blanks.js` scores it: a point a blank, any of its alternatives,
 * compared as typed unless the author let case or a wrong letter pass, and no `success` in its result.
 */

const { build, play } = journeys()
const text = 'Fill in the names of the rivers.'
const questions = ['Vienna lies on the *Danube/Donau*, London on the *Thames*.']

beforeAll(async () => {
  await build('rivers', source('H5P.Blanks', { text, questions }))
  await build('any-case', source('H5P.Blanks', { text, questions, behaviour: { caseSensitive: false } }))
  await build('forgiving', source('H5P.Blanks', { text, questions: ['London lies on the *Thames*, Turin on the *Po*.'], behaviour: { acceptSpellingErrors: true } }))
})

const check = /^Check/
const retry = /^Retry/
const solution = /^Show the solution/

describe('Fill in the Blanks', () => {
  it('gives a point a blank, and takes any of a blank’s alternatives', async () => {
    const { frame, result, heard, checked } = await play('rivers')
    const blanks = frame.getByRole('textbox')
    await blanks.nth(0).fill('Donau')
    await blanks.nth(1).fill('Thames')
    await frame.getByRole('button', { name: check }).click()

    expect(await result()).toEqual({ raw: 2, max: 2, success: undefined })
    expect((await heard()).finished[0].result?.response).toBe('Donau[,]Thames')
    // Nothing is left to try or to be shown.
    await checked()
    expect(await frame.getByRole('button', { name: retry }).count()).toBe(0)
    expect(await frame.getByRole('button', { name: solution }).count()).toBe(0)
  })

  it('compares as typed: another case is a wrong answer, until the author says it is not', async () => {
    const strict = await play('rivers')
    await strict.frame.getByRole('textbox').nth(0).fill('danube')
    await strict.frame.getByRole('textbox').nth(1).fill('THAMES')
    await strict.frame.getByRole('button', { name: check }).click()
    expect(await strict.result()).toEqual({ raw: 0, max: 2, success: undefined })

    const loose = await play('any-case')
    await loose.frame.getByRole('textbox').nth(0).fill('danube')
    await loose.frame.getByRole('textbox').nth(1).fill('THAMES')
    await loose.frame.getByRole('button', { name: check }).click()
    expect(await loose.result()).toEqual({ raw: 2, max: 2, success: undefined })
  })

  it('lets one wrong letter pass in a word of more than three, where the author asked', async () => {
    const { frame, result } = await play('forgiving')
    await frame.getByRole('textbox').nth(0).fill('Tames')
    await frame.getByRole('textbox').nth(1).fill('Pa')
    await frame.getByRole('button', { name: check }).click()

    expect(await result()).toEqual({ raw: 1, max: 2, success: undefined })
  })

  it('shows the solution only once every blank is filled, and Retry empties them', async () => {
    const { frame, result, says } = await play('rivers')
    const blanks = frame.getByRole('textbox')
    await blanks.nth(0).fill('Danube')
    await frame.getByRole('button', { name: check }).click()
    expect(await result()).toEqual({ raw: 1, max: 2, success: undefined })

    await frame.getByRole('button', { name: solution }).click()
    await says('Please fill in all blanks to view solution')

    await frame.getByRole('button', { name: retry }).click()
    expect(await blanks.nth(0).inputValue()).toBe('')
    await blanks.nth(0).fill('Danube')
    await blanks.nth(1).fill('Seine')
    await frame.getByRole('button', { name: check }).click()
    expect(await result(2)).toEqual({ raw: 1, max: 2, success: undefined })

    await frame.getByRole('button', { name: solution }).click()
    await frame.locator('.h5p-correct-answer', { hasText: 'Thames' }).waitFor()
  })

  it('comes back with what a learner had typed, blank by blank', async () => {
    const learner = await play('rivers', { resume: 'device', 'save-interval': '1' })
    await learner.frame.getByRole('textbox').nth(1).fill('Thames')
    await learner.frame.getByRole('textbox').nth(0).click()
    await expect.poll(() => learner.saved(), patient).toEqual(['', 'Thames'])

    await learner.comeBack()

    expect(await learner.frame.getByRole('textbox').nth(1).inputValue()).toBe('Thames')
    await learner.frame.getByRole('textbox').nth(0).fill('Danube')
    await learner.frame.getByRole('button', { name: check }).click()
    expect(await learner.result()).toEqual({ raw: 2, max: 2, success: undefined })
  })
})
