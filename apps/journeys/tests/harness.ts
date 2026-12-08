import { mkdtemp, rm } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, firefox, webkit, type Browser, type BrowserContext, type FrameLocator, type Locator, type Page } from 'playwright'
import { afterAll, beforeAll, expect } from 'vitest'
import { buildPackage } from '@missing-elements/h5p-author'
// Reached by path, as `apps/skills` reaches the preview: the verifier exports its check alone.
import { sendArchive } from '../../../packages/verify/lib/preview.mjs'
import { librarySources, playerDist, serve } from '../../../packages/verify/lib/serve.mjs'
// The store's names, from the element's source: the built element exports none of them.
import { USER_DATA_DB_NAME, USER_DATA_STORE } from '../../../packages/player/src/shared/constants.js'

/**
 * A learner journey's stage: a real package built by h5p-author, played in the element on a page
 * the verifier's server serves, in a browser Node drives. Nothing here reaches the network.
 */

const project = resolve(import.meta.dirname, '..')
/** The repository's copy of the library pack, as this project installed it. */
const parts = resolve(project, 'node_modules/@missing-elements/h5p-libraries/parts')

export type Engine = 'chromium' | 'firefox' | 'webkit'

/** A source for h5p-author: a content type and what differs from its defaults, with the fields every source names. */
export const source = (type: string, params: Record<string, unknown>) => ({
  type,
  title: 'A journey',
  language: 'en',
  license: 'CC0 1.0',
  authors: [{ name: 'Missing Elements', role: 'Author' }],
  params
})

/** The engine of this run: Chromium, or the one `H5P_TEST_BROWSER` names, as the player's suite reads it. */
export const engine: Engine = (() => {
  const name = process.env.H5P_TEST_BROWSER?.trim() || 'chromium'
  if (name !== 'chromium' && name !== 'firefox' && name !== 'webkit') throw new Error(`H5P_TEST_BROWSER: unknown browser "${name}"`)
  return name
})()

/**
 * Whether this engine drags one word after another: in Firefox a drag selects the text it crosses,
 * and a press on a word inside that selection starts Firefox's own text drag (h5p/h5p-drag-text#231).
 */
export const dragsWords = engine !== 'firefox'

/**
 * Whether a video says `playing` each time it plays on: WebKit on Linux (GStreamer) at times plays
 * on after a jump without it, and Interactive Video, still buffering, opens nothing (#365).
 */
export const saysPlaying = !(engine === 'webkit' && process.platform === 'linux')

/** For `expect.poll` on what the content does in its own time: a save comes seconds after a change. */
export const patient = { timeout: 30_000, interval: 200 }

/** An xAPI statement, as far as a journey reads one. */
export interface Statement {
  verb: { id: string }
  object?: { id?: string; definition?: { extensions?: Record<string, unknown> } }
  context?: { contextActivities?: { parent?: { id: string }[] }; extensions?: Record<string, unknown> }
  result?: { score?: { raw: number; max: number; scaled?: number }; success?: boolean; completion?: boolean; response?: string }
}

/** What the element dispatched since the page loaded. */
export interface Heard {
  statements: Statement[]
  finished: Statement[]
  saved: { dataType: string; subContentId: string; data: string | null }[]
  errors: { code: string; message: string }[]
}

export interface Learner {
  page: Page
  /** The content's frame, where the learner clicks. */
  frame: FrameLocator
  heard(): Promise<Heard>
  /** The last part of each statement's verb, in the order sent. */
  verbs(): Promise<string[]>
  /** Waits for `count` results and gives the last: its score, and whether the content calls it passed. */
  result(count?: number): Promise<{ raw: number; max: number; success: boolean | undefined }>
  /** Waits for the question's feedback to read `text`: the line a learner sees, not its copy for a screen reader. */
  says(text: string): Promise<void>
  /** Waits for Check to go: a question changes all its buttons in one call, a tick after the press. */
  checked(): Promise<void>
  /** Waits for the content to save a state, and gives the last it saved, parsed. */
  saved(): Promise<unknown>
  /** Drags with the mouse, in steps: jQuery UI, which the content types drag with, starts on movement. */
  drag(from: Locator, to: Locator): Promise<void>
  /** Loads the page again in the same browser profile, as a learner coming back does, once the device holds what was saved. */
  comeBack(): Promise<void>
  close(): Promise<void>
}

/** The page a journey plays on: one element, set from the address, and a record of what it dispatches. */
const PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Journey</title>
  <script type="module" src="/h5p-player.js"></script>
</head>
<body>
  <h5p-player></h5p-player>
  <script type="module">
    const player = document.querySelector('h5p-player')
    const heard = (window.journey = { statements: [], finished: [], saved: [], errors: [] })
    player.addEventListener('xapi', (event) => heard.statements.push(event.detail.statement))
    player.addEventListener('finished', (event) => heard.finished.push(event.detail.statement))
    player.addEventListener('userdata', (event) => heard.saved.push(event.detail))
    player.addEventListener('error', (event) => heard.errors.push(event.detail))
    const query = new URLSearchParams(location.search)
    for (const [name, value] of query) if (name !== 'src') player.setAttribute(name, value)
    player.setAttribute('src', query.get('src'))
  </script>
</body>
</html>
`

type PlayerElement = HTMLElement & { state: string }
type JourneyWindow = Window & typeof globalThis & { journey: Heard }

/**
 * Sets the stage for a file's journeys: `build` makes a package from a source, `play` opens it in a
 * browser profile of its own. Call it at the top of a test file; it closes what it opened.
 */
export function journeys() {
  let dir: string
  let server: { url: string; close: () => void }
  let browser: Browser
  const built = new Map<string, string>()
  const open = new Set<BrowserContext>()

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'h5p-journeys-'))
    const pack = librarySources(parts)
    const own = async (path: string, request: IncomingMessage, response: ServerResponse) => {
      if (path === '/play.html') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(PAGE)
        return true
      }
      const file = built.get(path)
      if (!file) return false
      await sendArchive(file, request, response)
      return true
    }
    server = await serve(await playerDist(), pack, own)
    browser = await launch()
  })

  afterAll(async () => {
    for (const context of open) await context.close().catch(() => {})
    await browser?.close()
    server?.close()
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  /** Builds `source` with h5p-author into a package `play` finds by `name`; `base` holds its files. */
  async function build(name: string, source: unknown, base?: string): Promise<void> {
    const file = join(dir, `${name}.h5p`)
    await buildPackage(source, file, base ? { base } : {})
    built.set(`/packages/${name}.h5p`, file)
  }

  /** Opens a package in a new profile and waits for the content; `attributes` are the element's. */
  async function play(name: string, attributes: Record<string, string> = {}): Promise<Learner> {
    if (!built.has(`/packages/${name}.h5p`)) throw new Error(`No package "${name}": build it first`)
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    open.add(context)
    const page = await context.newPage()
    // The pack is the copy on this server in both modes: the default is jsDelivr's.
    const query = new URLSearchParams({ src: `/packages/${name}.h5p`, libraries: 'pack', 'pack-base': '/__pack/', ...attributes })
    const address = `${server.url}/play.html?${query}`

    const ready = async () => {
      await page.waitForFunction(() => ['ready', 'error'].includes((document.querySelector('h5p-player') as PlayerElement).state), null, { timeout: 60_000 })
      const state = await page.locator('h5p-player').evaluate((player) => (player as PlayerElement).state)
      const { errors } = await heard()
      expect({ state, errors }).toEqual({ state: 'ready', errors: [] })
    }
    const heard = () => page.evaluate(() => (window as JourneyWindow).journey)
    /**
     * Waits until the device holds each value the element last said it saved: it says so as the
     * write starts, and a reload that beats the write comes back to none of it.
     */
    const kept = () =>
      expect
        .poll(
          () =>
            page.evaluate(
              async ([name, store]) => {
                if (document.querySelector('h5p-player')?.getAttribute('resume') !== 'device') return true
                const { saved } = (window as JourneyWindow).journey
                const heard = saved.length
                const last = new Map<string, Heard['saved'][number]>()
                for (const save of saved) last.set(`${save.dataType}/${save.subContentId}`, save)
                if (!last.size) return true
                const rows = await new Promise<Heard['saved']>((resolve) => {
                  const open = indexedDB.open(name)
                  // No database yet: left unmade, as the element makes the store with it.
                  open.onupgradeneeded = () => open.transaction?.abort()
                  open.onerror = () => resolve([])
                  open.onsuccess = () => {
                    const all = open.result.transaction(store).objectStore(store).getAll()
                    all.onsuccess = () => (open.result.close(), resolve(all.result))
                  }
                })
                // A save said during the read may be queued behind it: asked again.
                if (saved.length !== heard) return false
                return [...last.values()].every((save) => {
                  const row = rows.find((row) => row.dataType === save.dataType && row.subContentId === save.subContentId)
                  return save.data === null ? !row : row?.data === save.data
                })
              },
              [USER_DATA_DB_NAME, USER_DATA_STORE] as const
            ),
          { timeout: 30_000, interval: 50 }
        )
        .toBe(true)

    await page.goto(address)
    await ready()
    return {
      page,
      frame: page.frameLocator('h5p-player iframe'),
      heard,
      verbs: async () => (await heard()).statements.map((statement) => statement.verb.id.split('/').pop() ?? ''),
      async result(count = 1) {
        await page.waitForFunction((count) => (window as JourneyWindow).journey.finished.length >= count, count, { timeout: 30_000 })
        const { finished } = await heard()
        expect(finished).toHaveLength(count)
        const { result } = finished[count - 1]
        return { raw: result?.score?.raw ?? NaN, max: result?.score?.max ?? NaN, success: result?.success }
      },
      says: (text) => page.frameLocator('h5p-player iframe').locator('.h5p-question-feedback-content-text:visible').getByText(text, { exact: true }).waitFor(),
      checked: () => page.frameLocator('h5p-player iframe').getByRole('button', { name: /^Check/ }).waitFor({ state: 'detached' }),
      async saved() {
        await page.waitForFunction(() => (window as JourneyWindow).journey.saved.some((save) => save.dataType === 'state' && save.data !== null), null, { timeout: 30_000 })
        const states = (await heard()).saved.filter((save) => save.dataType === 'state' && save.data !== null)
        return JSON.parse(states[states.length - 1].data as string)
      },
      async drag(from, to) {
        const start = await still(from)
        const end = await still(to)
        await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
        await page.mouse.down()
        await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 })
        // A hand rests before it lets go; Firefox loses a release that follows the last move at once.
        await page.waitForTimeout(100)
        await page.mouse.up()
      },
      async comeBack() {
        await kept()
        await page.goto(address)
        await ready()
      },
      async close() {
        open.delete(context)
        await context.close()
      }
    }
  }

  return { build, play }
}

/**
 * Where an element is once it has stopped moving: a frame that has just changed height moves what
 * is in it, and a press at where a word was a moment ago drags nothing.
 */
async function still(locator: Locator) {
  let last = ''
  let unchanged = 0
  for (let reads = 0; reads < 100; reads++) {
    const box = await locator.boundingBox()
    const read = JSON.stringify(box)
    unchanged = box && read === last ? unchanged + 1 : 0
    if (box && unchanged === 3) return box
    last = read
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('Nothing to drag, or nowhere to drop it: an element is not on the page, or never stops moving')
}

/**
 * A learner's pace, in ms an action: a question rebuilds its buttons for 150 ms after a press, and a
 * click inside that, which no hand makes, is lost in Firefox.
 */
const slowMo = 60

/** Chrome where it is installed, as the sweep plays: Playwright's Chromium cannot decode H.264. */
async function launch(): Promise<Browser> {
  if (engine === 'firefox') return firefox.launch({ slowMo })
  if (engine === 'webkit') return webkit.launch({ slowMo })
  return chromium.launch({ channel: 'chrome', slowMo }).catch(() => chromium.launch({ slowMo }))
}
