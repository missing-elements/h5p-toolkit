import { beforeAll, describe, expect, it } from 'vitest'
import { journeys, patient, source, type Learner, type Statement } from './harness'

/**
 * Column 1.22, as `scripts/h5p-column.js` runs it: it scores nothing itself, counts the content
 * it knows as tasks, and reports the sum of their last results once each of them has one.
 */

const { build, play } = journeys()

const text = { content: { library: 'H5P.AdvancedText', params: { text: '<p>Two questions about rivers.</p>' } } }
const rhine = { content: { library: 'H5P.TrueFalse', metadata: { title: 'The Rhine' }, params: { question: 'The Rhine flows into the North Sea.', correct: 'true' } } }
const longest = {
  content: {
    library: 'H5P.MultiChoice',
    metadata: { title: 'The longest river' },
    params: {
      question: 'Which river is the longest in Europe?',
      answers: [
        { text: 'Volga', correct: true },
        { text: 'Danube', correct: false }
      ]
    }
  }
}
/** A row of one column, as the editor writes one: its pieces bare, with no separator beside each. */
const row = (...pieces: { content: unknown }[]) => ({
  content: { library: 'H5P.Row', params: { columns: [{ content: { library: 'H5P.RowColumn', params: { content: pieces.map((piece) => piece.content) } } }] } }
})

beforeAll(async () => {
  await build('page', source('H5P.Column', { content: [text, rhine, longest] }))
  await build('reading', source('H5P.Column', { content: [text] }))
  await build('rows', source('H5P.Column', { content: [rhine, row(text, longest)] }))
})

const check = /^Check/
const retry = /^Retry/
/** A question of the page, by its words. */
const task = ({ frame }: Learner, words: string) => frame.locator('.h5p-column-content', { hasText: words })
const answer = async (learner: Learner, words: string, choice: string) => {
  await task(learner, words).getByRole('radio', { name: choice }).click()
  await task(learner, words).getByRole('button', { name: check }).click()
}
/** How far the page says the learner is: the place of the task each `progressed` names. */
const progress = (statements: Statement[]) =>
  statements
    .filter((statement) => statement.verb.id.endsWith('/progressed'))
    .map((statement) => statement.object?.definition?.extensions?.['http://id.tincanapi.com/extension/ending-point'])

describe('Column', () => {
  it('reports once every task has a result: the sum of them, with the text counted as no task', async () => {
    const learner = await play('page')
    await answer(learner, 'The Rhine', 'True')
    await task(learner, 'The Rhine').getByRole('button', { name: check }).waitFor({ state: 'detached' })
    // One task of two: the page says how far, and nothing of a result.
    await expect.poll(async () => progress((await learner.heard()).statements)).toEqual([1])
    expect((await learner.heard()).finished).toEqual([])

    await answer(learner, 'longest', 'Volga')
    expect(await learner.result()).toEqual({ raw: 2, max: 2, success: undefined })
    const { statements } = await learner.heard()
    expect(progress(statements)).toEqual([1, 2])
    // Each question's own answer names the page as what it is a part of.
    const page = statements.find((statement) => statement.verb.id.endsWith('/completed'))?.object?.id
    const answered = statements.filter((statement) => statement.verb.id.endsWith('/answered'))
    // An xAPI activity id is an address: none, or one with no host, would let the parents match vacuously.
    const address = page && URL.canParse(page) ? new URL(page) : null
    expect(address?.protocol).toMatch(/^https?:$/)
    expect(answered.map((statement) => statement.context?.contextActivities?.parent?.[0].id)).toEqual([page, page])
  })

  it('reports again each time a task is checked after that, with the sum as it then stands', async () => {
    const learner = await play('page')
    await answer(learner, 'The Rhine', 'False')
    await answer(learner, 'longest', 'Volga')
    expect(await learner.result()).toEqual({ raw: 1, max: 2, success: undefined })

    await task(learner, 'The Rhine').getByRole('button', { name: retry }).click()
    await answer(learner, 'The Rhine', 'True')
    expect(await learner.result(2)).toEqual({ raw: 2, max: 2, success: undefined })
  })

  it('reports nothing for a page with no task on it', async () => {
    const learner = await play('reading')
    await learner.frame.getByText('Two questions about rivers.').waitFor()
    // Nothing to wait for: a page of text has no result to send, at the start or later.
    await learner.page.waitForTimeout(1500)
    const { statements, finished } = await learner.heard()
    expect(finished).toEqual([])
    expect(statements.filter((statement) => /\/(completed|progressed)$/.test(statement.verb.id))).toEqual([])
  })

  it('counts a task in a row beside the tasks of the page', async () => {
    const learner = await play('rows')
    await answer(learner, 'longest', 'Volga')
    expect((await learner.heard()).finished).toEqual([])

    await answer(learner, 'The Rhine', 'True')
    expect(await learner.result()).toEqual({ raw: 2, max: 2, success: undefined })
  })

  it('comes back with each task as a learner had left it', async () => {
    const learner = await play('page', { resume: 'device', 'save-interval': '1' })
    await task(learner, 'longest').getByRole('radio', { name: 'Volga' }).click()
    // One state for the page, with each piece's own by its place: none for the text.
    await expect.poll(async () => ((await learner.saved()) as { instances: unknown[] }).instances.length, patient).toBe(3)

    await learner.comeBack()

    await expect.poll(() => task(learner, 'longest').getByRole('radio', { name: 'Volga' }).isChecked()).toBe(true)
    await task(learner, 'longest').getByRole('button', { name: check }).click()
    await answer(learner, 'The Rhine', 'True')
    expect(await learner.result()).toEqual({ raw: 2, max: 2, success: undefined })
  })
})
