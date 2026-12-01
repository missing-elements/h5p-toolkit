import { beforeAll, describe, expect, it } from 'vitest'
import { dragsWords, journeys, patient, source, type Learner } from './harness'

/**
 * Question Set 1.21, as `js/questionset.js` runs it: the sum of its questions' points, passed from
 * its pass mark up, reported once on Finish, and resumed at the question a learner had reached.
 */

const { build, play } = journeys()
const questions = [
  { library: 'H5P.MultiChoice', metadata: { title: 'The longest river' }, params: { question: 'Which river is the longest in Europe?', answers: [{ text: 'Volga', correct: true }, { text: 'Danube', correct: false }] } },
  { library: 'H5P.TrueFalse', metadata: { title: 'The Rhine' }, params: { question: 'The Rhine flows into the North Sea.', correct: 'true' } },
  { library: 'H5P.Blanks', metadata: { title: 'Two capitals' }, params: { text: 'Fill in the names of the rivers.', questions: ['Paris lies on the *Seine*, London on the *Thames*.'] } },
  // Typed where words do not drag (Firefox, design/testing.md): two points either way, and the set the same.
  dragsWords
    ? { library: 'H5P.DragText', metadata: { title: 'Two more' }, params: { textField: 'Vienna lies on the *Danube*.\nRome lies on the *Tiber*.' } }
    : { library: 'H5P.Blanks', metadata: { title: 'Two more' }, params: { text: 'Fill in the names of the rivers.', questions: ['Vienna lies on the *Danube*, Rome on the *Tiber*.'] } }
]
const statements = ['The Elbe reaches the North Sea.', 'The Loire reaches the Atlantic.', 'The Ebro reaches the Mediterranean.', 'The Oder reaches the Baltic.']
const trueOrFalse = statements.map((question) => ({ library: 'H5P.TrueFalse', params: { question, correct: 'true' } }))

beforeAll(async () => {
  await build('quiz', source('H5P.QuestionSet', { passPercentage: 50, questions }))
  await build('forward-only', source('H5P.QuestionSet', { questions, disableBackwardsNavigation: true }))
  await build('no-checks', source('H5P.QuestionSet', { questions, override: { checkButton: false } }))
  await build('two-of-four', source('H5P.QuestionSet', { questions: trueOrFalse, poolSize: 2 }))
  await build('shuffled', source('H5P.QuestionSet', { questions: trueOrFalse, randomQuestions: true }))
})

const check = /^Check/
const next = /^Next/
const finish = /^Finish/

/** The question on screen: the set keeps the others in the page, hidden. */
const shown = ({ frame }: Learner) => frame.locator('.question-container:visible')

/** Answers the four questions in turn, each right or wrong as `right` says, and presses Finish. */
async function answer(learner: Learner, right: [boolean, boolean, boolean, boolean], { checks = true, from = 0 } = {}) {
  const { frame } = learner
  const blank = (index: number) => shown(learner).getByRole('textbox').nth(index)
  const steps = [
    () => frame.getByRole('radio', { name: right[0] ? 'Volga' : 'Danube' }).click(),
    () => frame.getByRole('radio', { name: right[1] ? 'True' : 'False' }).click(),
    async () => {
      await blank(0).fill(right[2] ? 'Seine' : 'Rhine')
      await blank(1).fill(right[2] ? 'Thames' : 'Rhine')
    },
    async () => {
      if (!dragsWords) {
        await blank(0).fill(right[3] ? 'Danube' : 'Tiber')
        await blank(1).fill(right[3] ? 'Tiber' : 'Danube')
        return
      }
      const word = (text: string) => frame.locator('.h5p-drag-draggables-container .h5p-draggable', { hasText: text }).first()
      await learner.drag(word('Danube'), frame.locator('.h5p-dropzone:visible').nth(right[3] ? 0 : 1))
      await learner.drag(word('Tiber'), frame.locator('.h5p-dropzone:visible').nth(right[3] ? 1 : 0))
    }
  ]
  for (let i = from; i < steps.length; i++) {
    await steps[i]()
    if (checks) await frame.getByRole('button', { name: check }).click()
    await frame.getByRole('button', { name: i < steps.length - 1 ? next : finish }).click()
  }
}

describe('Question Set', () => {
  it('reports once, on Finish: the sum of its questions’ points, each of which says it is a part', async () => {
    const learner = await play('quiz')
    await answer(learner, [true, true, true, true])

    expect(await learner.result()).toEqual({ raw: 6, max: 6, success: true })
    const { statements } = await learner.heard()
    const answered = statements.filter((statement) => statement.verb.id.endsWith('/answered'))
    expect(answered.map((statement) => statement.result?.score?.raw)).toEqual([1, 1, 2, 2])
    expect(answered.every((statement) => statement.context?.contextActivities?.parent?.length === 1)).toBe(true)
    // The result page says the same, question by question, under the titles the source gave.
    const page = await learner.frame.locator('.questionset-results').innerText()
    expect(page).toContain('6 of 6 correct')
    expect(page.split('\n')).toEqual(expect.arrayContaining(['The longest river', '1/1', 'Two capitals', '2/2']))
  })

  it('passes from its pass mark up, and fails below it', async () => {
    const half = await play('quiz')
    await answer(half, [true, false, true, false])
    expect(await half.result()).toEqual({ raw: 3, max: 6, success: true })

    const less = await play('quiz')
    await answer(less, [true, true, false, false])
    expect(await less.result()).toEqual({ raw: 2, max: 6, success: false })
  })

  it('offers Finish on the last question only once every question has an answer, checked or not', async () => {
    const learner = await play('quiz')
    const { frame } = learner
    const previous = /^Previous/
    for (let i = 0; i < 3; i++) await frame.getByRole('button', { name: next }).click()
    if (dragsWords) await learner.drag(frame.locator('.h5p-drag-draggables-container .h5p-draggable', { hasText: 'Danube' }).first(), frame.locator('.h5p-dropzone:visible').nth(0))
    else {
      // A blank counts as answered once the learner leaves it (`change`).
      await shown(learner).getByRole('textbox').nth(0).fill('Danube')
      await shown(learner).getByRole('textbox').nth(0).press('Tab')
    }
    // The set settles Finish in the call that marks the question's dot answered.
    await frame.locator('.h5p-progress-dot.answered[data-index="3"]').waitFor()
    expect(await frame.getByRole('button', { name: finish }).count()).toBe(0)

    await frame.getByRole('button', { name: previous }).click()
    await shown(learner).getByRole('textbox').nth(0).fill('Seine')
    await frame.getByRole('button', { name: previous }).click()
    await frame.getByRole('radio', { name: 'True' }).click()
    await frame.getByRole('button', { name: previous }).click()
    await frame.getByRole('radio', { name: 'Volga' }).click()
    for (let i = 0; i < 3; i++) await frame.getByRole('button', { name: next }).click()
    await frame.getByRole('button', { name: finish }).click()

    // What was chosen counts as it stands: one of two in each of the last two.
    expect(await learner.result()).toEqual({ raw: 4, max: 6, success: true })
  })

  it('starts over on Retry, and reports the next go as well', async () => {
    const learner = await play('quiz')
    await answer(learner, [false, false, false, false])
    expect(await learner.result()).toEqual({ raw: 0, max: 6, success: false })

    await learner.frame.getByRole('button', { name: 'Retry' }).click()
    await learner.frame.getByRole('radio', { name: 'Volga' }).waitFor()
    expect(await learner.frame.getByRole('radio', { checked: true }).count()).toBe(0)
    await answer(learner, [true, true, true, true])

    expect(await learner.result(2)).toEqual({ raw: 6, max: 6, success: true })
  })

  it('holds a learner at a question until it is answered, where the author closed the way back', async () => {
    const { frame } = await play('forward-only')
    expect(await frame.getByRole('button', { name: /^Previous/ }).count()).toBe(0)
    expect(await frame.getByRole('button', { name: next }).isDisabled()).toBe(true)

    await frame.getByRole('radio', { name: 'Volga' }).click()
    await frame.getByRole('button', { name: check }).click()

    await expect.poll(() => frame.getByRole('button', { name: next }).isDisabled()).toBe(false)
  })

  it('scores what was chosen at Finish where the author took the Check buttons away', async () => {
    const learner = await play('no-checks')
    expect(await learner.frame.getByRole('button', { name: check }).count()).toBe(0)
    await answer(learner, [true, true, true, false], { checks: false })

    expect(await learner.result()).toEqual({ raw: 4, max: 6, success: true })
  })

  it('asks only as many questions as its pool size, and counts their points alone', async () => {
    const { frame, result } = await play('two-of-four')
    await frame.getByRole('radio', { name: 'True' }).click()
    await frame.getByRole('button', { name: check }).click()
    await frame.getByRole('button', { name: next }).click()
    await frame.getByRole('radio', { name: 'False' }).click()
    await frame.getByRole('button', { name: check }).click()
    await frame.getByRole('button', { name: finish }).click()

    expect(await result()).toEqual({ raw: 1, max: 2, success: true })
  })

  it('comes back at the question a learner had reached, with the answers before it', async () => {
    const learner = await play('quiz', { resume: 'device', 'save-interval': '1' })
    const { frame } = learner
    await frame.getByRole('radio', { name: 'Volga' }).click()
    await frame.getByRole('button', { name: check }).click()
    await frame.getByRole('button', { name: next }).click()
    await frame.getByRole('radio', { name: 'True' }).click()
    await expect.poll(() => learner.saved(), patient).toMatchObject({ progress: 1, answers: [{ answers: [0] }, { answer: true }, ['', ''], dragsWords ? [] : ['', '']] })

    await learner.comeBack()

    expect(await frame.getByRole('radio', { checked: true }).innerText()).toContain('True')
    await answer(learner, [true, true, true, true], { from: 1 })
    expect(await learner.result()).toEqual({ raw: 6, max: 6, success: true })
  })

  it('keeps the order it shuffled its questions into when a learner comes back', async () => {
    const learner = await play('shuffled', { resume: 'device', 'save-interval': '1' })
    const shown = () => learner.frame.locator('.h5p-true-false:visible .h5p-question-introduction').innerText()
    const first = await shown()
    await learner.frame.getByRole('radio', { name: 'True' }).click()
    await learner.frame.getByRole('button', { name: check }).click()
    await learner.frame.getByRole('button', { name: next }).click()
    const second = await shown()
    await expect.poll(async () => ((await learner.saved()) as { progress: number }).progress, patient).toBe(1)
    const state = (await learner.saved()) as { order: number[] }
    expect(statements[state.order[0]]).toBe(first.trim())

    await learner.comeBack()

    expect(await shown()).toBe(second)
    await learner.frame.getByRole('button', { name: /^Previous/ }).click()
    expect(await shown()).toBe(first)
  })
})
