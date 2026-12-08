import { resolve } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { engine, journeys, patient, saysPlaying, source, type Learner, type Statement } from './harness'

/**
 * Interactive Video 1.28, as `src/scripts/interactive-video.js`, `interaction.js` and `endscreen.js`
 * run it: the sum of its questions, reported only on Submit, on the screen the star opens.
 */

const { build, play } = journeys()
/** The demo's clip, ten seconds of H.264: the one video in the repository. */
const media = resolve(import.meta.dirname, '../../demo/demo/content/src/video/videos')

const choice = { library: 'H5P.MultiChoice', params: { question: 'Which river is the longest in Europe?', answers: [{ text: 'Volga', correct: true }, { text: 'Danube', correct: false }] } }
const rhine = { library: 'H5P.TrueFalse', params: { question: 'The Rhine flows into the North Sea.', correct: 'true' } }
const summary = { library: 'H5P.Summary', params: { intro: 'Choose the true statement.', summaries: [{ summary: ['The Volga is the longest river in Europe.', 'The Danube is the longest river in Europe.'] }] } }
/** A question open over the video at second `from`, which stops the video for it. */
const at = (from: number, action: unknown, more: Record<string, unknown> = {}) => ({ duration: { from, to: from + 1 }, pause: true, displayType: 'poster', action, ...more })
const video = (interactions: unknown[], override: Record<string, unknown> = {}, more: Record<string, unknown> = {}) =>
  source('H5P.InteractiveVideo', { interactiveVideo: { video: { files: [{ path: 'big-buck-bunny.mp4' }] }, assets: { interactions }, ...more }, override })

/** Whether this browser decodes the clip: Playwright's own Chromium, for one, has no H.264. */
let decodes = false

beforeAll(async () => {
  await build('lesson', video([at(1, choice), at(3, rhine)]), media)
  await build('tail', video([at(8, rhine)], { startVideoAt: 8 }), media)
  const adaptivity = {
    wrong: { seekTo: 0, message: 'Watch the start again.', seekLabel: 'Watch again' },
    correct: { seekTo: 6, message: 'Right: on to the next part.', seekLabel: 'Skip ahead' }
  }
  await build('adaptive', video([at(1, choice, { adaptivity })]), media)
  await build('strict', video([at(1, choice, { adaptivity: { requireCompletion: true } })]), media)
  await build('forward', video([at(1, choice)], { preventSkippingMode: 'forward' }), media)
  await build('still', video([at(1, choice)], { preventSkippingMode: 'both' }), media)
  await build('plain', video([at(1, choice)], { showSolutionButton: 'off', retryButton: 'off' }), media)
  await build('asked', video([{ duration: { from: 1, to: 4 }, displayType: 'button', label: '<p>The longest river</p>', action: choice }]), media)
  const aside = { duration: { from: 8, to: 9 }, displayType: 'poster', action: { library: 'H5P.Text', params: { text: '<p>The Volga ends in the Caspian Sea.</p>' } } }
  await build('watch', video([aside], { startVideoAt: 8 }), media)
  await build('summed', video([], { startVideoAt: 6 }, { summary: { displayAt: 3, task: summary } }), media)

  const learner = await play('lesson')
  decodes = await learner.frame.locator('body').evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"') !== '')
  await learner.close()
  // The pull request lane has Chrome: a skip there would hide its loss, and every case with it.
  if (!decodes && engine === 'chromium' && process.env.CI) throw new Error('No Chrome on CI: Playwright’s Chromium cannot decode the H.264 clip')
})

beforeEach(({ skip }) => skip(!decodes, 'This browser does not decode the H.264 clip'))

const check = /^Check/
const retry = /^Retry/
const solution = /^Show the solution/
const ENDING_POINT = 'http://id.tincanapi.com/extension/ending-point'
const answered = (statement: Statement) => statement.verb.id.endsWith('/answered')

/** Presses Play: on the start screen while it is up, in the control bar after. Not "Playback Rate". */
const press = ({ frame }: Learner) => frame.getByRole('button', { name: /^Play \(k\)/ }).first().click()
/** The star in the control bar: the summary task's own button over the video has the same name. */
const star = ({ frame }: Learner) => frame.getByRole('toolbar').getByRole('button', { name: 'Open summary dialog' })
/** The submit screen, which the star opens. */
const screen = ({ frame }: Learner) => frame.locator('.h5p-interactive-video-endscreen')
/** The screen once in place: it opens below the video, and a press there in its first 100 ms misses. */
const settled = ({ frame }: Learner) => frame.locator('.h5p-interactive-video-bubble-endscreen-active')
const submit = (learner: Learner) => settled(learner).getByRole('button', { name: 'Submit Answers' })
const onward = ({ frame }: Learner) => frame.getByRole('button', { name: 'Continue' })
/** The submit screen's rows: when each answered question came, what it is, and its score. */
const rows = (learner: Learner) =>
  screen(learner).locator('.h5p-theme-results-list-item').evaluateAll((items) =>
    items.map((item) => [...item.querySelectorAll('span'), item.querySelector('.h5p-theme-results-points')].map((part) => part?.textContent)))
/** The video itself: where it is, in seconds, and whether it moves. */
const clip = ({ frame }: Learner) => frame.locator('video').evaluate((video: HTMLVideoElement) => ({ at: video.currentTime, paused: video.paused, ended: video.ended }))
const paused = async (learner: Learner) => (await clip(learner)).paused
/** Waits for the video to have stopped: Play is back in the bar, and the script has moved the focus by then. */
const stopped = ({ frame }: Learner) => frame.getByRole('button', { name: 'Play (k)', exact: true }).waitFor()
const second = async (learner: Learner) => (await clip(learner)).at
/** The time the control bar shows. */
const shown = ({ frame }: Learner) => frame.locator('.h5p-control.h5p-time .human-time').first().innerText()

type Noting = Window & { jumped?: Promise<number> }
/** Has the page note where the video next jumps to: a look after the jump finds it playing on from there. */
const noteJump = ({ frame }: Learner) =>
  frame.locator('video').evaluate((video: HTMLVideoElement) => {
    ;(window as Noting).jumped = new Promise((resolve) => video.addEventListener('seeked', () => resolve(video.currentTime), { once: true }))
  })
/** Where the video jumped to, or NaN where it never did. */
const jumpedTo = ({ frame }: Learner) =>
  frame.locator('body').evaluate((_, limit) => Promise.race([(window as Noting).jumped, new Promise<number>((resolve) => setTimeout(() => resolve(NaN), limit))]), patient.timeout)

/** Chooses an answer of the question open over the video, and checks it. */
async function answer({ frame }: Learner, name: string) {
  await frame.getByRole('radio', { name }).click()
  await frame.getByRole('button', { name: check }).click()
}

describe('Interactive Video', () => {
  it('reports the sum of its questions only once the learner presses Submit, on the screen the star opens', async () => {
    const learner = await play('lesson')
    await press(learner)
    // The video stops for the question, a second in.
    await learner.frame.getByRole('radio', { name: 'Volga' }).waitFor()
    await stopped(learner)
    expect(await paused(learner)).toBe(true)
    await answer(learner, 'Volga')
    await onward(learner).click()
    await answer(learner, 'False')
    await star(learner).click()
    await screen(learner).waitFor()

    // Each question has reported its own answer, with the second it came at, and the video nothing.
    await expect.poll(async () => (await learner.heard()).statements.filter(answered).length).toBe(2)
    const { statements, finished } = await learner.heard()
    const parts = statements.filter(answered)
    expect(parts.map((part) => [part.result?.score?.raw, part.context?.extensions?.[ENDING_POINT]])).toEqual([[1, 'PT1S'], [0, 'PT3S']])
    expect(parts.every((part) => part.context?.contextActivities?.parent?.length === 1)).toBe(true)
    expect(finished).toHaveLength(0)
    expect(await rows(learner)).toEqual([['0:01', 'Multiple Choice', '1/1'], ['0:03', 'True/False Question', '0/1']])

    await submit(learner).click()
    expect(await learner.result()).toEqual({ raw: 1, max: 2, success: undefined })
    await screen(learner).getByText('Your answers have been submitted!').waitFor()
  })

  it('reports again on each Submit, with the score as it then stands', async () => {
    const learner = await play('lesson')
    await press(learner)
    await answer(learner, 'Danube')
    await onward(learner).click()
    await learner.frame.getByRole('radio', { name: 'True' }).waitFor()
    await star(learner).click()
    await submit(learner).click()
    // The question not answered counts in the most there is to get.
    expect(await learner.result()).toEqual({ raw: 0, max: 2, success: undefined })

    // By class: the close button has no name (h5p/h5p-interactive-video#428).
    await screen(learner).locator('.h5p-theme-close').click()
    await answer(learner, 'True')
    await star(learner).click()
    await submit(learner).click()
    expect(await learner.result(2)).toEqual({ raw: 1, max: 2, success: undefined })
  })

  it('starts where the author set, and opens the submit screen by itself at the end once a question has an answer', async () => {
    const learner = await play('tail')
    await expect.poll(() => shown(learner), patient).toBe('0:08')
    await press(learner)
    await answer(learner, 'True')
    await onward(learner).click()

    // The star never pressed. The screen stops the video as it opens, at times a moment before it has ended.
    await screen(learner).waitFor()
    expect(await second(learner)).toBeGreaterThan(9.5)
    expect(await rows(learner)).toEqual([['0:08', 'True/False Question', '1/1']])
    await submit(learner).click()
    expect(await learner.result()).toEqual({ raw: 1, max: 1, success: undefined })
  })

  it('opens no submit screen at the end where nothing was answered, and the star’s has no Submit: no result', async () => {
    const learner = await play('tail')
    await press(learner)
    await learner.frame.getByRole('radio', { name: 'True' }).waitFor()
    // On past the question, with no answer, to the end.
    await press(learner)
    await expect.poll(async () => (await clip(learner)).ended, patient).toBe(true)
    // Play is back in the call that would have opened the screen.
    await stopped(learner)
    expect(await screen(learner).isVisible()).toBe(false)

    await star(learner).click()
    await settled(learner).getByText('You have not answered any questions.').waitFor()
    expect(await submit(learner).count()).toBe(0)
    expect((await learner.heard()).finished).toHaveLength(0)
  })

  it('counts an answer chosen but never checked: the question is listed with its score, and reported on Submit', async () => {
    const learner = await play('lesson')
    await press(learner)
    await learner.frame.getByRole('radio', { name: 'Volga' }).click()
    // On with the video, Check never pressed.
    await press(learner)
    await star(learner).click()
    await screen(learner).waitFor()
    expect(await rows(learner)).toEqual([['0:01', 'Multiple Choice', '1/1']])
    expect((await learner.heard()).statements.filter(answered)).toHaveLength(0)

    await submit(learner).click()
    expect(await learner.result()).toEqual({ raw: 1, max: 2, success: undefined })
    expect((await learner.heard()).statements.filter(answered).map((part) => part.result?.score?.raw)).toEqual([1])
  })

  it.skipIf(!saysPlaying)('sends the learner back after a wrong answer and on after a right one, where the author set where to', async () => {
    const learner = await play('adaptive')
    const { frame } = learner
    await press(learner)
    await answer(learner, 'Danube')
    // The author's words, and their button as the one way on.
    await learner.says('Watch the start again.')
    await learner.checked()
    expect(await frame.getByRole('button', { name: retry }).count()).toBe(0)
    expect(await frame.getByRole('button', { name: solution }).count()).toBe(0)
    expect(await onward(learner).count()).toBe(0)
    await noteJump(learner)
    await frame.getByRole('button', { name: 'Watch again' }).click()
    expect(await jumpedTo(learner)).toBeLessThan(1)

    // The question comes again as the video does, with no answer in it.
    await frame.getByRole('button', { name: check }).waitFor()
    expect(await frame.getByRole('radio', { checked: true }).count()).toBe(0)
    await answer(learner, 'Volga')
    await learner.says('Right: on to the next part.')
    await frame.getByRole('button', { name: 'Skip ahead' }).click()
    await expect.poll(() => second(learner), patient).toBeGreaterThanOrEqual(6)
  })

  it('holds the learner at a question that must be right: no Continue, and a press beside it says why', async () => {
    const learner = await play('strict')
    const { frame } = learner
    await press(learner)
    await answer(learner, 'Danube')
    await learner.checked()
    expect(await onward(learner).count()).toBe(0)

    await frame.locator('.h5p-dialog-wrapper').click({ position: { x: 5, y: 5 } })
    const why = frame.getByRole('alertdialog')
    await why.getByText('You need to answer all the questions correctly before continuing.').waitFor()
    expect(await paused(learner)).toBe(true)
    await why.getByRole('button', { name: 'Back' }).click()

    await frame.getByRole('button', { name: retry }).click()
    await answer(learner, 'Volga')
    await onward(learner).click()
    await expect.poll(() => paused(learner), patient).toBe(false)
  })

  it('lets the learner back, but no further forward than they have watched, where the author said so', async () => {
    const learner = await play('forward')
    const { frame, page } = learner
    await press(learner)
    await frame.getByRole('radio', { name: 'Volga' }).waitFor()
    await stopped(learner)
    const reached = await second(learner)

    // A press far along the bar goes nowhere, and says why.
    const bar = (await frame.locator('.h5p-slider').boundingBox())!
    await frame.locator('.h5p-slider').click({ position: { x: bar.width * 0.8, y: bar.height / 2 } })
    await frame.locator('.h5p-prevent-skipping-message.h5p-show', { hasText: 'Navigating forward is disabled' }).waitFor()
    expect(await second(learner)).toBeCloseTo(reached, 1)

    // The bar's arrow keys move five seconds a press: back freely, and forward as far as was watched.
    await frame.getByRole('slider', { name: 'Video progress' }).focus()
    await page.keyboard.press('ArrowLeft')
    await expect.poll(() => second(learner), patient).toBe(0)
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => second(learner), patient).toBeCloseTo(reached, 1)
  })

  it('lets no one move in the video where the author turned navigation off', async () => {
    const learner = await play('still')
    const { frame } = learner
    await press(learner)
    await frame.getByRole('radio', { name: 'Volga' }).waitFor()
    await stopped(learner)
    const reached = await second(learner)
    expect(await frame.getByRole('slider', { name: 'Video progress' }).count()).toBe(0)

    await frame.locator('.h5p-slider').click({ position: { x: 300, y: 3 } })
    await frame.locator('.h5p-prevent-skipping-message.h5p-show', { hasText: 'Navigation is disabled' }).waitFor()
    expect(await second(learner)).toBe(reached)
  })

  it('takes the author’s overrides: a wrong answer has no Retry or Show solution, only the way on', async () => {
    const learner = await play('plain')
    const { frame } = learner
    await press(learner)
    await answer(learner, 'Danube')
    await learner.checked()
    expect(await frame.getByRole('button', { name: retry }).count()).toBe(0)
    expect(await frame.getByRole('button', { name: solution }).count()).toBe(0)
    await onward(learner).waitFor()
  })

  it('runs on past a question shown as a button until the learner opens it, waits while it is open, and plays on after', async () => {
    const learner = await play('asked')
    const { frame } = learner
    await press(learner)
    const opener = frame.locator('.h5p-overlay').getByRole('button', { name: 'The longest river' })
    await opener.waitFor()
    await expect.poll(() => second(learner), patient).toBeGreaterThan(1.5)
    expect(await paused(learner)).toBe(false)

    await opener.click()
    await stopped(learner)
    expect(await opener.getAttribute('aria-expanded')).toBe('true')
    await answer(learner, 'Volga')
    await learner.checked()
    await frame.locator('.h5p-dialog-wrapper').getByRole('button', { name: 'Close', exact: true }).click()
    await expect.poll(() => paused(learner), patient).toBe(false)
    await frame.locator('.h5p-seekbar-interaction.h5p-interaction-answered').waitFor()

    await star(learner).click()
    expect(await rows(learner)).toEqual([['0:01', 'Multiple Choice', '1/1']])
    await submit(learner).click()
    expect(await learner.result()).toEqual({ raw: 1, max: 1, success: undefined })
  })

  it('reports no result for a video with no question: no star, no submit screen, and no statement but its start', async () => {
    const learner = await play('watch')
    await press(learner)
    await expect.poll(async () => (await clip(learner)).ended, patient).toBe(true)
    await stopped(learner)

    expect(await learner.frame.getByRole('button', { name: 'Open summary dialog' }).count()).toBe(0)
    expect(await screen(learner).count()).toBe(0)
    expect(await learner.verbs()).toEqual(['attempted'])
    expect((await learner.heard()).finished).toEqual([])
  })

  it.skipIf(!saysPlaying)('counts the summary task at the video’s end as a question', async () => {
    const learner = await play('summed')
    const { frame } = learner
    await press(learner)
    // Three seconds before the end, as the author set, a button over the video opens it.
    await frame.locator('.h5p-overlay').getByRole('button', { name: 'Open summary dialog' }).click()
    await frame.getByText('The Volga is the longest river in Europe.').click()
    await onward(learner).click()

    await screen(learner).waitFor()
    expect(await rows(learner)).toEqual([['0:07', 'Summary', '1/1']])
    await submit(learner).click()
    expect(await learner.result()).toEqual({ raw: 1, max: 1, success: undefined })
  })

  it('comes back at the second a learner had reached, with the answer given before it', async () => {
    const learner = await play('lesson', { resume: 'device', 'save-interval': '1' })
    const { frame } = learner
    await press(learner)
    await answer(learner, 'Volga')
    await onward(learner).click()
    await frame.getByRole('radio', { name: 'True' }).waitFor()
    // The save taken at the second question, which the video stopped for.
    await expect.poll(async () => ((await learner.saved()) as { progress: number }).progress, patient).toBeGreaterThanOrEqual(3)

    await learner.comeBack()

    await expect.poll(() => shown(learner), patient).toBe('0:03')
    await frame.locator('.h5p-seekbar-interaction.h5p-interaction-answered').waitFor()
    await press(learner)
    await answer(learner, 'True')
    await star(learner).click()
    await screen(learner).waitFor()
    expect(await rows(learner)).toEqual([['0:01', 'Multiple Choice', '1/1'], ['0:03', 'True/False Question', '1/1']])
    await submit(learner).click()
    // The first question counts as it was answered before the learner left.
    expect(await learner.result()).toEqual({ raw: 2, max: 2, success: undefined })
  })
})
