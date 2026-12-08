import { beforeAll, describe, expect, it } from 'vitest'
import { journeys, patient, source, type Learner, type Statement } from './harness'

/**
 * Interactive Book 1.15, as `src/scripts/app.js` and `summary.js` run it: each chapter says when
 * it is done, and the book reports its own result only from Submit Report on its summary.
 */

const { build, play } = journeys()

const page = (title: string, ...pieces: unknown[]) => ({ library: 'H5P.Column', metadata: { title }, params: { content: pieces.map((content) => ({ content })) } })
const text = { library: 'H5P.AdvancedText', params: { text: '<p>A river begins at its source.</p>' } }
const rhine = { library: 'H5P.TrueFalse', metadata: { title: 'The Rhine' }, params: { question: 'The Rhine flows into the North Sea.', correct: 'true' } }
const chapters = [page('Sources', text), page('Check yourself', rhine)]

beforeAll(async () => {
  await build('book', source('H5P.InteractiveBook', { chapters }))
  await build('by-hand', source('H5P.InteractiveBook', { chapters, behaviour: { progressAuto: false } }))
  await build('covered', source('H5P.InteractiveBook', { chapters, showCoverPage: true, bookCover: { coverDescription: '<p>Rivers, from source to sea.</p>' } }))
})

const check = /^Check/
/** The bar's own button of that name: the bar is drawn above the page and again below it. */
const bar = ({ frame }: Learner, name: string) => frame.getByRole('button', { name }).first()
/** Waits for the page to stop moving: a chapter slides in, and the book ignores a press while one does. */
const settled = ({ frame }: Learner) => expect.poll(() => frame.locator('.h5p-interactive-book-animate').count()).toBe(0)
const next = async (learner: Learner) => {
  await settled(learner)
  await bar(learner, 'Next page').click()
  await settled(learner)
}
const summary = async (learner: Learner) => {
  await settled(learner)
  await bar(learner, 'Summary & submit').click()
  await settled(learner)
}
/** Each `completed` a chapter or the book has sent, as its score. */
const completed = (statements: Statement[]) =>
  statements.filter((statement) => statement.verb.id.endsWith('/completed')).map((statement) => `${statement.result?.score?.raw}/${statement.result?.score?.max}`)
const chapterShown = ({ frame }: Learner) => frame.locator('.h5p-interactive-book-navigation-current').innerText()

describe('Interactive Book', () => {
  it('counts a chapter done once each of its tasks has an answer, checked or not, and one with no task on moving on', async () => {
    const learner = await play('book')
    expect(completed((await learner.heard()).statements)).toEqual([])

    await next(learner)
    await expect.poll(async () => completed((await learner.heard()).statements)).toEqual(['0/0'])

    // An answer chosen, and Check not pressed: the chapter is done, with the score it would get.
    await learner.frame.getByRole('radio', { name: 'True' }).click()
    await expect.poll(async () => completed((await learner.heard()).statements)).toEqual(['0/0', '1/1'])
    // Nothing of that is the book's own result.
    expect((await learner.heard()).finished).toEqual([])
  })

  it('reports itself only from Submit Report on its summary: the sum of its chapters, once', async () => {
    const learner = await play('book', { reporting: '' })
    await next(learner)
    await learner.frame.getByRole('radio', { name: 'True' }).click()
    await learner.frame.getByRole('button', { name: check }).click()
    await summary(learner)
    // The summary lists each task with its score.
    await expect.poll(() => learner.frame.locator('.h5p-interactive-book-summary-section-score:visible').allInnerTexts()).toEqual(['1 / 1'])
    expect((await learner.heard()).finished).toEqual([])

    await learner.frame.getByRole('button', { name: 'Submit Report' }).click()
    expect(await learner.result()).toEqual({ raw: 1, max: 1, success: undefined })
    await learner.frame.getByText('Your answers are submitted for review!').waitFor()
    // Sent once: the button goes with it.
    await learner.frame.getByRole('button', { name: 'Submit Report' }).waitFor({ state: 'hidden' })
  })

  it('offers no Submit Report where the host takes no reports, so the book has no result of its own', async () => {
    const learner = await play('book')
    await next(learner)
    await learner.frame.getByRole('radio', { name: 'True' }).click()
    await learner.frame.getByRole('button', { name: check }).click()
    await summary(learner)

    await learner.frame.getByRole('button', { name: 'Restart' }).waitFor()
    expect(await learner.frame.getByRole('button', { name: 'Submit Report' }).count()).toBe(0)
    expect((await learner.heard()).finished).toEqual([])
  })

  it('starts every chapter over on Restart, from the first', async () => {
    const learner = await play('book', { reporting: '' })
    await next(learner)
    await learner.frame.getByRole('radio', { name: 'False' }).click()
    await learner.frame.getByRole('button', { name: check }).click()
    await summary(learner)
    await learner.frame.getByRole('button', { name: 'Restart' }).click()
    await expect.poll(() => chapterShown(learner)).toContain('Sources')

    await next(learner)
    await expect.poll(() => learner.frame.getByRole('radio', { name: 'False' }).isChecked()).toBe(false)
    await learner.frame.getByRole('radio', { name: 'True' }).click()
    await learner.frame.getByRole('button', { name: check }).click()
    await summary(learner)
    await learner.frame.getByRole('button', { name: 'Submit Report' }).click()
    expect(await learner.result()).toEqual({ raw: 1, max: 1, success: undefined })
  })

  it('leaves it to the learner to say a page is finished where the author turned automatic progress off', async () => {
    const learner = await play('by-hand')
    await next(learner)
    await learner.frame.getByRole('radio', { name: 'True' }).click()
    // An answer chosen, which is a chapter done where progress is automatic: here it is not. The
    // book hears the choice before the page does, so a chapter done would have been said by now.
    await expect.poll(() => learner.verbs()).toContain('interacted')
    expect(completed((await learner.heard()).statements)).toEqual([])

    await learner.frame.getByRole('checkbox', { name: 'I have finished this page' }).check()
    await expect.poll(async () => completed((await learner.heard()).statements)).toEqual(['1/1'])
  })

  it('opens on its cover where the author asked for one, and on the first chapter from Read', async () => {
    const learner = await play('covered')
    await learner.frame.getByText('Rivers, from source to sea.').waitFor()
    expect(await learner.frame.getByText('A river begins at its source.').isVisible()).toBe(false)

    await learner.frame.getByRole('button', { name: 'Read' }).click()
    await learner.frame.getByText('A river begins at its source.').waitFor()
  })

  it('comes back on the chapter a learner was reading, with what they had answered', async () => {
    const learner = await play('book', { resume: 'device', 'save-interval': '1' })
    await next(learner)
    await learner.frame.getByRole('radio', { name: 'True' }).click()
    type Saved = { chapters: { completed: boolean | null }[]; score?: number }
    // The place in the book, each chapter's own state, and the score so far once past the first.
    await expect.poll(async () => { const state = (await learner.saved()) as Saved; return [state.chapters.map((chapter) => chapter.completed), state.score] }, patient).toEqual([[true, true], 1])

    await learner.comeBack()

    await expect.poll(() => chapterShown(learner)).toContain('Check yourself')
    await expect.poll(() => learner.frame.getByRole('radio', { name: 'True' }).isChecked()).toBe(true)
  })
})
