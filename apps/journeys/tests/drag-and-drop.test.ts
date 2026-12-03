import { beforeAll, describe, expect, it } from 'vitest'
import { journeys, patient, source, type Learner } from './harness'

/**
 * Drag and Drop 1.15, as `src/drag-question.js` and `src/draggable.js` score it: a point for each
 * element in a zone it belongs in, one off for each in any other, and never below nothing.
 */

const { build, play } = journeys()

const words = (text: string) => ({ library: 'H5P.AdvancedText', params: { text: `<p>${text}</p>` } })
const anywhere = ['0', '1']
/** Two rivers, each right in one city, and a third that is right in neither. */
const rivers = (behaviour: Record<string, unknown> = {}, zone: Record<string, unknown> = {}) =>
  source('H5P.DragQuestion', {
    question: {
      task: {
        elements: [
          { type: words('Danube'), dropZones: anywhere },
          { type: words('Tiber'), dropZones: anywhere },
          { type: words('Volga'), dropZones: anywhere }
        ],
        dropZones: [
          { label: 'Vienna', correctElements: ['0'], tipsAndFeedback: { feedbackOnCorrect: 'It runs through Vienna.', feedbackOnIncorrect: 'Not through Vienna.' }, ...zone },
          { label: 'Rome', correctElements: ['1'], ...zone }
        ]
      }
    },
    overallFeedback: [
      { from: 0, to: 50, feedback: '@score of @total: look at a map.' },
      { from: 51, to: 100, feedback: 'All @total.' }
    ],
    behaviour
  })

beforeAll(async () => {
  await build('rivers', rivers())
  await build('no-penalty', rivers({ applyPenalties: false, enableRetry: false }))
  await build('one-point', rivers({ singlePoint: true }))
  await build('one-each', rivers({}, { single: true }))
  await build(
    'copies',
    source('H5P.DragQuestion', {
      question: {
        task: {
          elements: [{ type: words('a capital'), dropZones: anywhere, multiple: true }],
          dropZones: [
            { label: 'Vienna', correctElements: ['0'] },
            { label: 'Rome', correctElements: ['0'] }
          ]
        }
      }
    })
  )
})

const check = /^Check/
const retry = /^Retry/
/** An element still where it began, and a zone by its label. */
const element = ({ frame }: Learner, text: string) => frame.locator('.h5p-draggable:not(.h5p-dropped)', { hasText: text }).first()
const zone = ({ frame }: Learner, label: string) => frame.locator('.h5p-dropzone', { hasText: label })
const drop = (learner: Learner, text: string, label: string) => learner.drag(element(learner, text), zone(learner, label))
/** What the last statement says the learner did: each placed element as `zone[.]element`. */
const response = async (learner: Learner) => (await learner.heard()).finished.at(-1)?.result?.response

describe('Drag and Drop', () => {
  it('gives a point for each element in a zone it belongs in, and then leaves nothing to try', async () => {
    const learner = await play('rivers')
    await drop(learner, 'Danube', 'Vienna')
    await drop(learner, 'Tiber', 'Rome')
    await learner.frame.getByRole('button', { name: check }).click()

    expect(await learner.result()).toEqual({ raw: 2, max: 2, success: true })
    expect(await response(learner)).toBe('0[.]0[,]1[.]1')
    await learner.says('All 2.')
    await learner.checked()
    expect(await learner.frame.getByRole('button', { name: retry }).count()).toBe(0)
    // The start as it opens (the core's `setActivityStarted`), each drop as it happens, the answer once.
    expect(await learner.verbs()).toEqual(['attempted', 'interacted', 'interacted', 'answered'])
  })

  it('takes a point off for each element in a wrong zone, and never goes below nothing', async () => {
    const learner = await play('rivers')
    await drop(learner, 'Danube', 'Vienna')
    await drop(learner, 'Tiber', 'Vienna')
    await learner.frame.getByRole('button', { name: check }).click()
    // One right and one wrong: nothing.
    expect(await learner.result()).toEqual({ raw: 0, max: 2, success: false })
    await learner.says('0 of 2: look at a map.')

    await learner.frame.getByRole('button', { name: retry }).click()
    await drop(learner, 'Danube', 'Rome')
    await drop(learner, 'Tiber', 'Vienna')
    await learner.frame.getByRole('button', { name: check }).click()
    // Two wrong would be two below.
    expect(await learner.result(2)).toEqual({ raw: 0, max: 2, success: false })
  })

  it('takes a point off for an element that belongs nowhere, wherever it is dropped', async () => {
    const learner = await play('rivers')
    await drop(learner, 'Danube', 'Vienna')
    await drop(learner, 'Tiber', 'Rome')
    await drop(learner, 'Volga', 'Rome')
    await learner.frame.getByRole('button', { name: check }).click()

    expect(await learner.result()).toEqual({ raw: 1, max: 2, success: false })
  })

  it('puts every element back on Retry, and scores what is placed after it alone', async () => {
    const learner = await play('rivers')
    await drop(learner, 'Tiber', 'Vienna')
    await drop(learner, 'Volga', 'Rome')
    await learner.frame.getByRole('button', { name: check }).click()
    expect(await learner.result()).toEqual({ raw: 0, max: 2, success: false })

    await learner.frame.getByRole('button', { name: retry }).click()
    await expect.poll(() => learner.frame.locator('.h5p-draggable:not(.h5p-dropped)').count()).toBe(3)
    await drop(learner, 'Danube', 'Vienna')
    await learner.frame.getByRole('button', { name: check }).click()
    expect(await learner.result(2)).toEqual({ raw: 1, max: 2, success: false })
    expect(await response(learner)).toBe('0[.]0')
  })

  it('takes nothing off where the author turned penalties off, and offers no Retry where they turned that off', async () => {
    const learner = await play('no-penalty')
    await drop(learner, 'Danube', 'Vienna')
    await drop(learner, 'Tiber', 'Vienna')
    await drop(learner, 'Volga', 'Rome')
    await learner.frame.getByRole('button', { name: check }).click()

    expect(await learner.result()).toEqual({ raw: 1, max: 2, success: false })
    await learner.checked()
    expect(await learner.frame.getByRole('button', { name: retry }).count()).toBe(0)
  })

  it('gives one point for the whole task where the author asked, and only for all of it', async () => {
    const all = await play('one-point')
    await drop(all, 'Danube', 'Vienna')
    await drop(all, 'Tiber', 'Rome')
    await all.frame.getByRole('button', { name: check }).click()
    expect(await all.result()).toEqual({ raw: 1, max: 1, success: true })

    const most = await play('one-point')
    await drop(most, 'Danube', 'Vienna')
    await most.frame.getByRole('button', { name: check }).click()
    expect(await most.result()).toEqual({ raw: 0, max: 1, success: false })
  })

  it('hands out another copy of an element with endless copies, and counts each zone it belongs in', async () => {
    const learner = await play('copies')
    await drop(learner, 'a capital', 'Vienna')
    // The one dragged left another where it began.
    await drop(learner, 'a capital', 'Rome')
    await learner.frame.getByRole('button', { name: check }).click()

    expect(await learner.result()).toEqual({ raw: 2, max: 2, success: true })
    expect(await response(learner)).toBe('0[.]0[,]1[.]0')
  })

  it('sends a second element back from a zone made for one', async () => {
    const learner = await play('one-each')
    await drop(learner, 'Danube', 'Vienna')
    await drop(learner, 'Tiber', 'Vienna')
    await learner.frame.getByRole('button', { name: check }).click()

    // The Tiber, sent back, is neither right nor wrong.
    expect(await learner.result()).toEqual({ raw: 1, max: 2, success: false })
    expect(await response(learner)).toBe('0[.]0')
  })

  it('says the zone’s own words for a right match and for a wrong one, below the task', async () => {
    const right = await play('rivers')
    await drop(right, 'Danube', 'Vienna')
    await right.frame.getByRole('button', { name: check }).click()
    await right.frame.getByText('It runs through Vienna.').first().waitFor()

    const wrong = await play('rivers')
    await drop(wrong, 'Tiber', 'Vienna')
    await wrong.frame.getByRole('button', { name: check }).click()
    await wrong.frame.getByText('Not through Vienna.').first().waitFor()
    expect(await wrong.frame.getByText('It runs through Vienna.').count()).toBe(0)
  })

  it('comes back with each element in the zone a learner had left it in', async () => {
    const learner = await play('rivers', { resume: 'device', 'save-interval': '1' })
    await drop(learner, 'Tiber', 'Rome')
    // Kept by the element's place in the task, with the zone's: nothing for the Danube before it.
    await expect.poll(() => learner.saved(), patient).toEqual({ answers: [null, [{ x: expect.any(Number), y: expect.any(Number), dz: 1 }]] })

    await learner.comeBack()

    await expect.poll(() => learner.frame.locator('.h5p-draggable.h5p-dropped').allInnerTexts()).toEqual([expect.stringContaining('Tiber')])
    await drop(learner, 'Danube', 'Vienna')
    await learner.frame.getByRole('button', { name: check }).click()
    expect(await learner.result()).toEqual({ raw: 2, max: 2, success: true })
  })
})
