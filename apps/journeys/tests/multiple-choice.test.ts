import { beforeAll, describe, expect, it } from 'vitest'
import { journeys, patient, source } from './harness'

/**
 * Multiple Choice 1.16, as `js/multichoice.js` scores it: radios when one answer is right, else
 * boxes; a point per right answer less one per wrong, or one point for a share of them.
 */

const { build, play } = journeys()
const answers = (...texts: string[]) => texts.map((text) => ({ text: text.replace(/\*$/, ''), correct: text.endsWith('*') }))
const question = 'Which of these rivers reach the Black Sea?'

beforeAll(async () => {
  await build('one', source('H5P.MultiChoice', { question: 'Which river is the longest in Europe?', answers: answers('Volga*', 'Danube', 'Rhine') }))
  await build('several', source('H5P.MultiChoice', { question, answers: answers('Danube*', 'Dnieper*', 'Rhine', 'Seine') }))
  await build('one-point', source('H5P.MultiChoice', { question, answers: answers('Danube*', 'Dnieper*', 'Rhine', 'Seine'), behaviour: { singlePoint: true } }))
  await build('half-passes', source('H5P.MultiChoice', { question, answers: answers('Danube*', 'Dnieper*', 'Rhine', 'Seine'), behaviour: { singlePoint: true, passPercentage: 50 } }))
})

const check = /^Check/
const retry = /^Retry/
const solution = /^Show the solution/

describe('Multiple Choice with one right answer', () => {
  it('offers radios, and the right one scores its one point', async () => {
    const { frame, result, heard } = await play('one')
    expect(await frame.getByRole('radio').count()).toBe(3)
    expect(await frame.getByRole('checkbox').count()).toBe(0)

    await frame.getByRole('radio', { name: 'Volga' }).click()
    await frame.getByRole('button', { name: check }).click()

    expect(await result()).toEqual({ raw: 1, max: 1, success: true })
    // The answer's place in the source, whatever order the answers were shown in.
    expect((await heard()).finished[0].result?.response).toBe('0')
  })

  it('scores a wrong one nothing, and Retry clears it for another go', async () => {
    const { frame, result } = await play('one')
    await frame.getByRole('radio', { name: 'Danube' }).click()
    await frame.getByRole('button', { name: check }).click()
    expect(await result()).toEqual({ raw: 0, max: 1, success: false })

    await frame.getByRole('button', { name: retry }).click()
    expect(await frame.getByRole('radio', { checked: true }).count()).toBe(0)
    await frame.getByRole('radio', { name: 'Volga' }).click()
    await frame.getByRole('button', { name: check }).click()

    expect(await result(2)).toEqual({ raw: 1, max: 1, success: true })
  })

  it('marks the right answer on Show solution, and reports nothing more', async () => {
    const { frame, result, heard } = await play('one')
    await frame.getByRole('radio', { name: 'Rhine' }).click()
    await frame.getByRole('button', { name: check }).click()
    await result()

    await frame.getByRole('button', { name: solution }).click()

    await expect.poll(() => frame.locator('.h5p-answer.h5p-should').innerText()).toContain('Volga')
    expect((await heard()).finished).toHaveLength(1)
  })
})

describe('Multiple Choice with several right answers', () => {
  it('offers boxes, and gives a point for each right answer', async () => {
    const { frame, result } = await play('several')
    expect(await frame.getByRole('checkbox').count()).toBe(4)

    await frame.getByRole('checkbox', { name: 'Danube' }).click()
    await frame.getByRole('checkbox', { name: 'Dnieper' }).click()
    await frame.getByRole('button', { name: check }).click()

    expect(await result()).toEqual({ raw: 2, max: 2, success: true })
  })

  it('takes a point off for each wrong answer, and never goes below nothing', async () => {
    const { frame, result } = await play('several')
    await frame.getByRole('checkbox', { name: 'Danube' }).click()
    await frame.getByRole('button', { name: check }).click()
    expect(await result()).toEqual({ raw: 1, max: 2, success: false })

    await frame.getByRole('button', { name: retry }).click()
    await frame.getByRole('checkbox', { name: 'Danube' }).click()
    await frame.getByRole('checkbox', { name: 'Rhine' }).click()
    await frame.getByRole('button', { name: check }).click()
    expect(await result(2)).toEqual({ raw: 0, max: 2, success: false })

    await frame.getByRole('button', { name: retry }).click()
    await frame.getByRole('checkbox', { name: 'Rhine' }).click()
    await frame.getByRole('checkbox', { name: 'Seine' }).click()
    await frame.getByRole('button', { name: check }).click()
    expect(await result(3)).toEqual({ raw: 0, max: 2, success: false })
  })

  it('gives one point for the whole task where the author asked, and only for every right answer', async () => {
    const all = await play('one-point')
    await all.frame.getByRole('checkbox', { name: 'Danube' }).click()
    await all.frame.getByRole('checkbox', { name: 'Dnieper' }).click()
    await all.frame.getByRole('button', { name: check }).click()
    expect(await all.result()).toEqual({ raw: 1, max: 1, success: true })

    const half = await play('one-point')
    await half.frame.getByRole('checkbox', { name: 'Danube' }).click()
    await half.frame.getByRole('button', { name: check }).click()
    expect(await half.result()).toEqual({ raw: 0, max: 1, success: false })
  })

  it('gives that point from the pass mark up', async () => {
    const { frame, result } = await play('half-passes')
    await frame.getByRole('checkbox', { name: 'Danube' }).click()
    await frame.getByRole('button', { name: check }).click()

    expect(await result()).toEqual({ raw: 1, max: 1, success: true })
  })

  it('comes back with the answers a learner had chosen, by their place in the source', async () => {
    const learner = await play('several', { resume: 'device', 'save-interval': '1' })
    await learner.frame.getByRole('checkbox', { name: 'Danube' }).click()
    await learner.frame.getByRole('checkbox', { name: 'Dnieper' }).click()
    await expect.poll(() => learner.saved(), patient).toEqual({ answers: [0, 1] })

    await learner.comeBack()

    await expect.poll(() => learner.frame.getByRole('checkbox', { checked: true }).allInnerTexts()).toEqual(expect.arrayContaining([expect.stringContaining('Danube'), expect.stringContaining('Dnieper')]))
    expect(await learner.frame.getByRole('checkbox', { checked: true }).count()).toBe(2)
    await learner.frame.getByRole('button', { name: check }).click()
    expect(await learner.result()).toEqual({ raw: 2, max: 2, success: true })
  })
})
