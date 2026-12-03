import { beforeAll, describe, expect, it } from 'vitest'
import { journeys, patient, source, type Learner } from './harness'

/**
 * Dialog Cards 1.9, as `src/scripts/h5p-dialogcards.js` and its card manager run it: cards to
 * turn and leaf through, or, in repetition, rounds that bring a card back until it is known.
 */

const { build, play } = journeys()

const card = (front: string, back: string) => ({ text: `<p>${front}</p>`, answer: `<p>${back}</p>` })
const backs: Record<string, string> = { source: 'where a river begins', mouth: 'where a river ends', delta: 'where it fans out', bank: 'its edge' }
const cards = (...fronts: string[]) => fronts.map((front) => card(front, backs[front]))

beforeAll(async () => {
  await build('cards', source('H5P.Dialogcards', { dialogs: cards('source', 'mouth') }))
  await build('drill', source('H5P.Dialogcards', { dialogs: cards('source', 'mouth', 'delta', 'bank'), mode: 'repetition' }))
  await build('one', source('H5P.Dialogcards', { dialogs: cards('source'), mode: 'repetition', behaviour: { maxProficiency: 3 } }))
})

/** A button on the card in front: every card has its own Turn, and the one before is still sliding away. */
const onCard = ({ frame }: Learner, name: string) => frame.locator('.h5p-dialogcards-current').getByRole('button', { name })
/** Presses a button under the cards, or on the summary. */
const press = ({ frame }: Learner, name: string | RegExp) => frame.getByRole('button', { name }).filter({ visible: true }).first().click()
const offered = ({ frame }: Learner, name: string | RegExp) => frame.getByRole('button', { name }).filter({ visible: true }).count()
/** The words on the card in front: its front, or its back once turned. */
const shown = async ({ frame }: Learner) => (await frame.locator('.h5p-dialogcards-current .h5p-dialogcards-card-text').first().innerText()).trim()
/** The line under the cards: which card of how many, or the round and how many cards it still holds. */
const footer = async ({ frame }: Learner) => (await frame.locator('.h5p-dialogcards-round:visible, .h5p-theme-progress:visible').allInnerTexts()).join(', ')
/** Turns the card in front and says whether the learner knew it, in a round. */
const answer = async (learner: Learner, knew: (front: string) => boolean) => {
  const front = await shown(learner)
  await onCard(learner, 'Turn').click()
  await expect.poll(() => shown(learner)).toBe(backs[front])
  await onCard(learner, knew(front) ? 'I got it right!' : 'I got it wrong').click()
  return front
}

describe('Dialog Cards', () => {
  it('shows a card’s back on Turn, and its front again on the next', async () => {
    const learner = await play('cards')
    expect(await shown(learner)).toBe('source')

    await onCard(learner, 'Turn').click()
    await expect.poll(() => shown(learner)).toBe('where a river begins')
    await onCard(learner, 'Turn').click()
    await expect.poll(() => shown(learner)).toBe('source')
  })

  it('leafs through the cards with Next and Previous, counting them, and offers Retry once the last is turned', async () => {
    const learner = await play('cards')
    expect(await footer(learner)).toBe('Card 1 of 2')
    expect(await offered(learner, 'Previous')).toBe(0)

    await press(learner, 'Next')
    await expect.poll(() => footer(learner)).toBe('Card 2 of 2')
    await expect.poll(() => shown(learner)).toBe('mouth')
    expect(await offered(learner, 'Next')).toBe(0)
    // On the last card, and Retry not there until it has been turned.
    expect(await offered(learner, 'Retry')).toBe(0)

    await onCard(learner, 'Turn').click()
    await press(learner, 'Retry')
    await expect.poll(() => footer(learner)).toBe('Card 1 of 2')
    await expect.poll(() => shown(learner)).toBe('source')
  })

  it('asks whether the learner knew a card only once it is turned, in repetition', async () => {
    const learner = await play('drill')
    expect(await footer(learner)).toBe('Round 1, Cards left: 4')
    expect(await onCard(learner, 'I got it right!').isDisabled()).toBe(true)
    expect(await onCard(learner, 'I got it wrong').isDisabled()).toBe(true)

    await onCard(learner, 'Turn').click()
    await expect.poll(() => onCard(learner, 'I got it right!').isEnabled()).toBe(true)
    await onCard(learner, 'I got it right!').click()
    await expect.poll(() => footer(learner)).toBe('Round 1, Cards left: 3')
  })

  it('ends a round on a summary, and brings into the next every card got wrong and half of those got right', async () => {
    const learner = await play('drill')
    const known = new Set(['source', 'mouth'])
    for (let turn = 0; turn < 4; turn++) await answer(learner, (front) => known.has(front))
    // After the last card its Turn gives way to a Next, which shows the round's summary.
    await onCard(learner, 'Next').click()
    const summary = () => learner.frame.locator('.h5p-dialogcards-summary-screen:visible').innerText()
    await expect.poll(async () => (await summary()).replace(/\s+/g, ' ')).toMatch(/Cards you got right: 2 \/ 4 .*Cards you got wrong: 2 \/ 4 .*Cards you have completed learning: 0 \/ 4/)

    await press(learner, 'Proceed to round 2')
    // Two wrong, and one of the two got right once: a card known is asked half as often.
    await expect.poll(() => footer(learner)).toBe('Round 2, Cards left: 3')
    const asked: string[] = []
    for (let turn = 0; turn < 3; turn++) asked.push(await answer(learner, () => true))
    expect(asked).toEqual(expect.arrayContaining(['delta', 'bank']))
    expect(asked.filter((front) => known.has(front))).toHaveLength(1)
  })

  it('counts a card completed once it was known as many rounds running as the author set, and then offers only Retry', async () => {
    const learner = await play('one')
    const summary = async () => (await learner.frame.locator('.h5p-dialogcards-summary-screen:visible').innerText()).replace(/\s+/g, ' ')
    for (const round of [1, 2]) {
      await answer(learner, () => true)
      await onCard(learner, 'Next').click()
      await expect.poll(summary).toMatch(/Cards you have completed learning: 0 \/ 1/)
      await press(learner, `Proceed to round ${round + 1}`)
      await expect.poll(() => footer(learner)).toBe(`Round ${round + 1}, Cards left: 1`)
    }
    await answer(learner, () => true)
    await onCard(learner, 'Next').click()

    await expect.poll(summary).toMatch(/Well done! You have mastered all 1 cards by getting them correct 3 times!/)
    // No further round and no Start over: Retry, which begins again at round 1.
    expect(await offered(learner, /^Proceed to round/)).toBe(0)
    expect(await offered(learner, 'Start over')).toBe(0)
    await press(learner, 'Retry')
    await expect.poll(() => footer(learner)).toBe('Round 1, Cards left: 1')
  })

  it('comes back in the round and on the card a learner had reached, and has no result to report', async () => {
    const learner = await play('drill', { resume: 'device', 'save-interval': '1' })
    const first = await answer(learner, () => true)
    await expect.poll(() => footer(learner)).toBe('Round 1, Cards left: 3')
    const second = await shown(learner)
    type Saved = { round: number; currentCardId: number; results: { result: boolean }[] }
    await expect.poll(async () => { const state = (await learner.saved()) as Saved; return [state.round, state.currentCardId, state.results.map((each) => each.result)] }, patient).toEqual([1, 1, [true]])
    const { statements, finished } = await learner.heard()
    expect(statements.filter((statement) => statement.result)).toEqual([])
    expect(finished).toEqual([])

    await learner.comeBack()

    await expect.poll(() => footer(learner)).toBe('Round 1, Cards left: 3')
    expect(await shown(learner)).toBe(second)
    expect(second).not.toBe(first)
  })
})
