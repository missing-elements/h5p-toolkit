import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, errors as playwrightErrors } from 'playwright-core'
import { VerifyError, librarySources, packageFile, playerDist, sendFile, serve } from './serve.mjs'

export { VerifyError }
export { openBrowser, previewPackage } from './preview.mjs'

/** @import { DowngradedLibrary, H5PPlayerElement, PlayerErrorDetail, PlayerState, RefreshedLibrary } from '@missing-elements/h5p-offline-player' */

/**
 * Plays a package as a learner would, in a real browser, and reports what happened. It goes in as a
 * picked file, as in the installable app, so nothing needs `Range` support or a network.
 */

const require = createRequire(import.meta.url)
const here = fileURLToPath(new URL('.', import.meta.url))
const { version } = require('../package.json')

/** How many console error lines the report keeps: enough to read, not a runaway log. */
const CONSOLE_LINES_KEPT = 20
/** How much of a revision the one-line summary shows: `sha256:` and sixteen hex characters. */
const REVISION_SHOWN = 23
/** How many of the content check's changes become warnings; `report.json` keeps them all. */
const CHANGES_SHOWN = 20
/** How much of a picture's address or text alternative a warning shows: a `data:` address holds the whole file. */
const ADDRESS_SHOWN = 200
/** What a media element's error says, by its code (`MediaError`). */
const MEDIA_ERRORS = /** @type {Record<number, string>} */ ({
  1: 'its loading was stopped',
  2: 'it could not be fetched',
  3: 'it could not be decoded',
  4: 'it is no format this browser plays'
})
/** How long past the settle a video's player is waited for to say its length: a hosted one loads the host's script first. */
const LENGTH_WAIT = 5_000
/** How the runtime's boot script begins the notes it writes to the frame's console after the content check. */
const CHECK_NOTES = "<h5p-player>: the content was checked against its libraries' semantics"
/** How the runtime's console line begins that lists what it repaired in a trusted package's content. */
const REPAIR_NOTES = '<h5p-player>: the content was repaired'
/** The header the Service Worker wants before it hands an untrusted package's `content.json` over as written. */
const CONTENT_CHECK_HEADER = 'X-H5P-Content-Check'


/**
 * @typedef {object} VerifyOptions
 * @property {string} file the `.h5p` to play
 * @property {string} [libraries] where libraries come from, in order, space separated: `pack`, a
 *   bundle's URL or path, or a path to a copy of the pack's `parts/`, which plays as `pack`
 * @property {boolean} [trusted] play the package as it is, with its own code, as a site plays one it
 *   made; without it, as a site plays a package it did not make, which is the element's default
 * @property {boolean} [refreshLibraries] with the pack, play its newer versions of the libraries the
 *   package carries, as the element does unless told otherwise; default true
 * @property {boolean} [downgradeLibraries] play a library the content names at a newer minor than
 *   any source has at the newest older one, as the element does unless told otherwise; default true
 * @property {string} [out] where `report.json` and `screenshot.png` go; nothing is written without it
 * @property {string} [browser] a Chromium-based browser executable; found automatically otherwise
 * @property {number} [readyTimeout] ms allowed to reach `ready`; default 60 000
 * @property {number} [settle] ms watched after `ready` for late errors; default 3 000
 */

/**
 * What `verifyPackage` found, as `report.json` holds it. Fields may be added in a minor release,
 * none taken away or changed (docs/compatibility.md).
 * @typedef {object} VerifyReport
 * @property {string} tool `h5p-verify` and its version
 * @property {string} file the package, as an absolute path
 * @property {number} size its size in bytes
 * @property {string | null} libraries the libraries asked for; `pack` when played untrusted and none were named
 * @property {boolean} untrusted whether the element played it untrusted, read back from it
 * @property {RefreshedLibrary[]} refreshed the libraries the package carries that played at the pack's newer version
 * @property {DowngradedLibrary[]} downgraded the libraries the content names at a newer minor than any
 *   source has, which played at the newest older one; each is also a warning
 * @property {'pass' | 'fail'} verdict
 * @property {string[]} reasons why it failed; empty on a pass
 * @property {string[]} warnings what is worth reading either way
 * @property {PlayerState} state the element's state when the check ended
 * @property {number | null} readyMs from handing the file over to `ready`, in ms
 * @property {string | null} revision the build, as the element stamps it on every statement
 * @property {ReportedError[]} errors every error the element reported
 * @property {RenderedContent | null} rendered what the content drew; `null` when the frame could not be measured
 * @property {(string | null)[]} xapi the verbs of the statements the content sent, each once
 * @property {BlockedLoad[]} csp what the frame's policy blocked
 * @property {FailedRequest[]} failedRequests requests to the player's own server that failed
 * @property {string[]} console console errors not already among `errors`, the first twenty
 * @property {ContentCheck | null} contentCheck played untrusted: what the content check changed
 * @property {string | null} screenshot where `screenshot.png` was written, with `out` and a package that reached `ready`
 */

/**
 * An `error` event of the element.
 * @typedef {object} ReportedError
 * @property {PlayerErrorDetail['code']} code
 * @property {string} message
 * @property {PlayerErrorDetail['missingLibraries'] | null} missingLibraries
 * @property {boolean} afterReady whether the content was up: an error then leaves it running
 */

/**
 * @typedef {object} RenderedContent
 * @property {number} height of the content, in CSS pixels
 * @property {number} elements in the content's root
 * @property {number} text characters of text in it
 * @property {number | null} instances the H5P instances the runtime made
 */

/**
 * @typedef {object} BlockedLoad
 * @property {string} directive the frame's CSP directive that refused it
 * @property {string} blocked what it refused
 */

/**
 * @typedef {object} FailedRequest
 * @property {string} url the path asked for
 * @property {number} [status] the HTTP status, for an answer of 400 or more
 * @property {string} [error] the browser's reason, for a request that got no answer
 */

/**
 * @typedef {object} ContentCheck
 * @property {string[]} notes what the runtime's content check wrote that it changed
 * @property {ContentChange[] | null} changes the content as played against the package's own; `null` when they could not be compared
 */

/**
 * @typedef {object} ContentChange
 * @property {string} path the field, as a JSON path; empty for the content as a whole
 * @property {string} change what happened to it
 */

/**
 * @param {VerifyOptions} options
 * @returns {Promise<VerifyReport>}
 */
export async function verifyPackage(options) {
  /**
   * What `page.html` keeps of the element's events, read back from the page.
   * @typedef {{ started: number | null, states: { state: PlayerState, at: number }[], errors: (ReportedError & { at: number })[], xapi: (string | null)[] }} PageReport
   * @typedef {Window & typeof globalThis & { __verify: PageReport, __csp?: BlockedLoad[], H5P?: { instances?: unknown[] }, H5PIntegration?: { contents?: Record<string, { jsonContent?: unknown }> } }} PageWindow
   */
  const { path: file, size } = await packageFile(options.file)
  const readyTimeout = options.readyTimeout ?? 60_000
  const settle = options.settle ?? 3_000
  const untrusted = options.trusted !== true
  const sources = librarySources(options.libraries)

  const server = await serve(await playerDist(), sources, async (path, _request, response) => {
    if (path !== '/') return false
    await sendFile(join(here, 'page.html'), response)
    return true
  })
  const browser = await launch(options.browser)
  try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 800 } })
    // Runs in every document, the frame included: a CSP violation fires an event in the document
    // it happens in, and nothing else reports it.
    await context.addInitScript(() => {
      /** @type {BlockedLoad[]} */
      const list = []
      Object.defineProperty(window, '__csp', { value: list })
      document.addEventListener('securitypolicyviolation', (event) => {
        list.push({ directive: event.violatedDirective, blocked: event.blockedURI })
      })
    })
    const page = await context.newPage()

    /** @type {string[]} */
    const consoleErrors = []
    /** @type {FailedRequest[]} */
    const failedRequests = []
    /** @type {string[]} */
    const checkNotes = []
    /** @type {string[]} */
    const repairNotes = []
    page.on('console', (message) => {
      // The content check's own account of what it changed, one note to a line.
      if (message.type() === 'warning' && message.text().startsWith(CHECK_NOTES)) checkNotes.push(...message.text().split('\n- ').slice(1))
      // Trusted, what the runtime repaired in the content before the libraries read it (#376).
      if (message.type() === 'warning' && message.text().startsWith(REPAIR_NOTES)) repairNotes.push(...message.text().split('\n- ').slice(1))
      // A failed load is on the response listener, with the probe 404s filtered out; the
      // console's copy of it names no URL and would only repeat it.
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) consoleErrors.push(message.text())
    })
    page.on('response', (response) => {
      const url = response.url()
      // The runtime probes `library.json` under the versioned and the unversioned folder name and
      // takes whichever answers; one of the two is always a 404, and it is load-bearing.
      if (response.status() >= 400 && url.startsWith(server.url) && !url.endsWith('/library.json')) {
        failedRequests.push({ url: url.slice(server.url.length), status: response.status() })
      }
    })
    page.on('requestfailed', (request) => {
      const url = request.url()
      const error = request.failure()?.errorText ?? 'failed'
      // An abort is the requester's own doing — a media element drops a range request every
      // time it seeks — and says nothing about the package.
      if (url.startsWith(server.url) && error !== 'net::ERR_ABORTED') failedRequests.push({ url: url.slice(server.url.length), error })
    })

    const query = new URLSearchParams()
    if (sources.attribute) query.set('libraries', sources.attribute)
    if (sources.packBase) query.set('pack-base', sources.packBase)
    if (options.refreshLibraries === false) query.set('refresh-libraries', 'off')
    if (options.downgradeLibraries === false) query.set('downgrade-libraries', 'off')
    if (!untrusted) query.set('trusted', '')
    await page.goto(`${server.url}/${query.size ? `?${query}` : ''}`)
    await page.setInputFiles('#file', file)

    let timedOut = false
    await page
      .waitForFunction(() => /** @type {PageWindow} */ (window).__verify.states.some((s) => s.state === 'ready' || s.state === 'error'), null, { timeout: readyTimeout })
      .catch((error) => {
        // Only the time running out says something about the package. A browser that crashed
        // or a page that went away is the check failing to run, and is reported as that.
        if (!(error instanceof playwrightErrors.TimeoutError)) {
          throw new VerifyError(`The browser stopped before the package could be judged: ${error instanceof Error ? error.message : String(error)}`)
        }
        timedOut = true
      })
    if (!timedOut) await page.waitForTimeout(settle)

    const collected = await page.evaluate(() => {
      const player = /** @type {H5PPlayerElement} */ (document.querySelector('h5p-player'))
      return {
        .../** @type {PageWindow} */ (window).__verify,
        state: player.state,
        revision: player.revision,
        untrusted: player.trusted !== true,
        libraryBundle: player.libraryBundle,
        downgradedLibraries: player.downgradedLibraries
      }
    })
    const frame = page.frames().find((candidate) => candidate.url().includes('/h5p/frame/'))
    const rendered = frame
      ? await frame
          .evaluate(() => {
            const root = /** @type {HTMLElement | null} */ (document.querySelector('#h5p-root'))
            const rect = root?.getBoundingClientRect()
            return {
              height: rect ? Math.round(rect.height) : 0,
              elements: root ? root.querySelectorAll('*').length : 0,
              text: (root?.innerText ?? '').trim().length,
              instances: /** @type {PageWindow} */ (window).H5P?.instances?.length ?? null
            }
          })
          // A frame that has navigated away, or was never reachable, has nothing to measure:
          // the verdict rules read that as nothing drawn.
          .catch(() => null)
      : null
    // Each video and recording after the settle: one the browser gave up on does not play (#218),
    // but where this browser has no H.264 or AAC, that says nothing of the file.
    const media = frame
      ? await frame
          .evaluate(() => {
            /** @param {string} src a file of the package's by its path there; any other by its address */
            const named = (src) => {
              const own = URL.canParse(src) && new URL(src).origin === location.origin && src.includes('/content/')
              if (!own) return src
              const path = src.replace(/^.*?\/content\//, '')
              // As written where an escape in it is not one, `%zz`, rather than losing every warning.
              try {
                return decodeURIComponent(path)
              } catch {
                return path
              }
            }
            return {
              plays: {
                video: document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"') !== '',
                audio: document.createElement('audio').canPlayType('audio/mp4; codecs="mp4a.40.2"') !== ''
              },
              failed: [...document.querySelectorAll('video, audio')].flatMap((element) => {
                const played = /** @type {HTMLMediaElement} */ (element)
                return played.error ? [{ kind: played.localName, name: named(played.currentSrc || played.src), code: played.error.code }] : []
              }),
              // A picture done loading with nothing to show, hidden ones too (#375): with no address, no request fails.
              empty: [...document.querySelectorAll('img')].flatMap((img) => (img.complete && img.naturalWidth === 0 ? [{ name: named(img.currentSrc || img.src), alt: img.alt }] : []))
            }
          })
          .catch(() => ({ plays: { video: true, audio: true }, failed: [], empty: [] }))
      : { plays: { video: true, audio: true }, failed: [], empty: [] }
    const timed = frame && collected.state === 'ready' ? await timedVideo(frame) : null
    /** @type {BlockedLoad[]} */
    const csp = frame ? await frame.evaluate(() => /** @type {PageWindow} */ (window).__csp ?? []).catch(() => []) : []
    // Untrusted: `content.json` as written, which the Service Worker gives a request that names the
    // check, beside what the runtime was handed, which the boot script leaves in `H5PIntegration`.
    const played =
      collected.untrusted && frame && collected.state === 'ready'
        ? await frame
            .evaluate(async (header) => {
              const config = JSON.parse(document.getElementById('h5p-boot-config')?.textContent ?? 'null')
              const content = Object.values(/** @type {PageWindow} */ (window).H5PIntegration?.contents ?? {})[0]
              if (!config?.h5pJsonPath || typeof content?.jsonContent !== 'string') return null
              const response = await fetch(`${config.h5pJsonPath}/content/content.json`, { headers: { [header]: 'semantics' } })
              return response.ok ? { written: await response.text(), checked: content.jsonContent } : null
            }, CONTENT_CHECK_HEADER)
            .catch(() => null)
        : null

    let screenshot = null
    if (options.out && collected.state === 'ready') {
      await mkdir(options.out, { recursive: true })
      screenshot = join(options.out, 'screenshot.png')
      await page.locator('h5p-player').screenshot({ path: screenshot })
    }

    const ready = collected.states.find((s) => s.state === 'ready')
    /** @type {VerifyReport} */
    const report = {
      tool: `h5p-verify ${version}`,
      file,
      size,
      // Untrusted, the element takes the pack when nothing else is named.
      libraries: options.libraries ?? (untrusted ? 'pack' : null),
      // As the element played it, read back, not as asked.
      untrusted: collected.untrusted,
      // The libraries the package carries that played at the pack's newer version: what a site
      // with the pack shows, and a sign the export is older than the pack.
      refreshed: collected.libraryBundle?.refreshed ?? [],
      // Played at an older minor than it was made for: what the newer one added is left out. The
      // load's, not the bundle's: a package that carries an older minor itself has no bundle.
      downgraded: collected.downgradedLibraries ?? [],
      verdict: 'pass',
      reasons: [],
      warnings: [],
      state: collected.state,
      readyMs: ready && collected.started !== null ? Math.round(ready.at - collected.started) : null,
      revision: collected.revision ?? null,
      errors: collected.errors.map(({ at, ...error }) => error),
      rendered,
      xapi: [...new Set(collected.xapi)],
      csp,
      failedRequests,
      console: consoleErrors.filter((text) => !collected.errors.some((error) => text.includes(error.message))).slice(0, CONSOLE_LINES_KEPT),
      contentCheck: collected.untrusted
        ? { notes: checkNotes, changes: played ? contentChanges(JSON.parse(played.written), JSON.parse(played.checked)) : null }
        : null,
      screenshot
    }

    if (timedOut) {
      report.verdict = 'fail'
      report.reasons.push(`did not reach ready within ${readyTimeout / 1000} s; last state: ${collected.state}`)
    } else if (collected.state !== 'ready') {
      report.verdict = 'fail'
      for (const error of report.errors.filter((e) => !e.afterReady)) report.reasons.push(`${error.code}: ${error.message}`)
      if (report.reasons.length === 0) report.reasons.push(`state is ${collected.state}`)
    } else if (!rendered || rendered.height < 1 || rendered.elements === 0) {
      report.verdict = 'fail'
      report.reasons.push('the content started but drew nothing: the frame is empty')
    }
    // An uncaught error while the runtime boots is a defect even if the content comes up around it:
    // the part that threw is missing. One after `ready` is not, as content types throw routinely.
    const booting = report.errors.filter((e) => e.code === 'runtime' && !e.afterReady)
    if (report.verdict === 'pass' && booting.length > 0) {
      report.verdict = 'fail'
      report.reasons.push(`${booting.length} uncaught error${booting.length === 1 ? '' : 's'} while booting: ${dedupe(booting.map((e) => e.message)).join('; ')}`)
    }
    for (const { library, from, to } of report.downgraded) {
      report.warnings.push(`${library} played at ${to}, older than the ${from} the content was made for, since no library source has ${from}: what ${from} added is left out`)
    }
    for (const message of dedupe(report.errors.filter((e) => e.afterReady).map((e) => e.message))) report.warnings.push(`runtime error after ready: ${message}`)
    for (const { kind, name, code } of media.failed) {
      const audio = kind === 'audio'
      if (!media.plays[audio ? 'audio' : 'video'] && /\.(?:mp4|m4v|m4a)$/i.test(name)) report.warnings.push(`${kind} not checked: ${name}: this browser plays no ${audio ? 'AAC' : 'H.264'}; Chrome or Edge does`)
      else report.warnings.push(`${kind} does not play: ${name}: ${MEDIA_ERRORS[code] ?? `media error ${code}`}`)
    }
    /** @param {string} text */
    const shown = (text) => (text.length > ADDRESS_SHOWN ? `${text.slice(0, ADDRESS_SHOWN)}…` : text)
    const pictures = media.empty.map(({ name, alt }) => name || `it has no address${alt ? ` ("${alt}")` : ''}`)
    for (const picture of dedupe(pictures, shown)) report.warnings.push(`image does not show: ${picture}`)
    if (timed?.seconds) report.warnings.push(...lateTimes(timed.times, timed.seconds, timed.exact))
    else if (timed && !timed.failed) {
      // A video the browser gave up on is already named, and that says why its times were not held to it.
      report.warnings.push("video times not checked: the video's player did not say its length")
    }
    for (const { url, status, error } of failedRequests) report.warnings.push(`request failed: ${url} (${status ?? error})`)
    for (const { directive, blocked } of csp) report.warnings.push(`blocked by the frame's CSP: ${blocked} (${directive})`)
    for (const text of report.console) report.warnings.push(`console error: ${text.slice(0, 200)}`)
    for (const note of repairNotes.slice(0, CHANGES_SHOWN)) report.warnings.push(`content repair: ${note}`)
    if (repairNotes.length > CHANGES_SHOWN) report.warnings.push(`content repair: ${repairNotes.length - CHANGES_SHOWN} more repairs, in the browser's console`)
    // What the content lost is not a failure: it plays, as it would on the site. It is what a
    // publisher reads before handing the package over.
    if (report.contentCheck && report.state === 'ready') {
      const { notes, changes } = report.contentCheck
      for (const note of notes) report.warnings.push(`content check: ${note}`)
      if (changes === null) report.warnings.push('content check: the content as played could not be compared with the package\'s own')
      else {
        for (const { path, change } of changes.slice(0, CHANGES_SHOWN)) report.warnings.push(`content check: ${path || '(the content)'}: ${change}`)
        if (changes.length > CHANGES_SHOWN) report.warnings.push(`content check: ${changes.length - CHANGES_SHOWN} more changes in report.json`)
      }
    }

    if (options.out) {
      await mkdir(options.out, { recursive: true })
      await writeFile(join(options.out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
    }
    return report
  } finally {
    await browser.close()
    server.close()
  }
}

/**
 * An Interactive Video's times that have to be within its video: each interaction's start and end,
 * each bookmark, and where the video starts. h5p-author's build holds these to a file's length.
 * @internal
 * @param {any} params an Interactive Video's, as `content.json` holds them
 * @returns {({ path: string, from: number, to: number } | { path: string, time: number, says: 'starts at' | 'is' })[]}
 *   by JSON path, in seconds: an interaction's start and end, or its start alone with no end after it; a bookmark's or the start's time
 */
export function videoTimes(params) {
  const list = (/** @type {unknown} */ value) => (Array.isArray(value) ? value : [])
  const assets = params?.interactiveVideo?.assets
  const number = (/** @type {unknown} */ value) => typeof value === 'number' && Number.isFinite(value)
  /** @type {ReturnType<typeof videoTimes>} */
  const interactions = list(assets?.interactions).flatMap((interaction, i) => {
    const { from, to } = interaction?.duration ?? {}
    const path = `interactiveVideo.assets.interactions[${i}].duration`
    /** @type {ReturnType<typeof videoTimes>} */
    const found =
      number(from) && number(to) && from <= to
        ? [{ path, from, to }]
        : // No end after its start, so the library does not move it: it shows from its start, if ever.
          number(from) && from > 0
          ? [{ path, time: from, says: 'starts at' }]
          : []
    return found
  })
  /** @type {ReturnType<typeof videoTimes>} */
  const marks = [
    ...list(assets?.bookmarks).map((bookmark, i) => ({ path: `interactiveVideo.assets.bookmarks[${i}].time`, time: bookmark?.time, says: /** @type {const} */ ('is') })),
    { path: 'override.startVideoAt', time: params?.override?.startVideoAt, says: /** @type {const} */ ('is') }
  ].filter(({ time }) => number(time) && time > 0)
  return [...interactions, ...marks]
}

/**
 * Warnings for an Interactive Video's times against its video's length. `loaded()` in 1.28 moves an
 * interaction ending past the last whole second to end there, its start moving by as much, to 0 at least (#285).
 * @internal
 * @param {ReturnType<typeof videoTimes>} times
 * @param {number} seconds the video's length, from its player
 * @param {boolean} exact whether that is a file's length, which the browser knows exactly
 * @returns {string[]}
 */
export function lateTimes(times, seconds, exact) {
  const length = Math.round(seconds * 100) / 100
  const end = exact ? `the video ends at ${length} s` : `the video ends at about ${length} s, as its player says`
  const last = Math.floor(seconds)
  return times.flatMap((time) => {
    if ('from' in time) {
      if (time.to <= last) return []
      const from = Math.max(0, Math.round((last - (time.to - time.from)) * 100) / 100)
      return [`video time: ${time.path}: runs from ${time.from} to ${time.to} s, and ${end}: Interactive Video plays it from ${from} to ${last} s instead`]
    }
    // A host's player says its length in estimated whole seconds, so late only a second past it.
    return time.time > seconds + (exact ? 0 : 1) ? [`video time: ${time.path}: ${time.says} ${time.time} s, after ${end}`] : []
  })
}

/**
 * The times of an Interactive Video that is the content, and its length in seconds as its player
 * says it, a host's too, which a build cannot ask (#283). Waited for a little; `null` for no times.
 * @param {import('playwright-core').Frame} frame
 * @returns {Promise<{ times: ReturnType<typeof videoTimes>, seconds: number | null, exact: boolean, failed: boolean } | null>}
 */
async function timedVideo(frame) {
  const read = () =>
    frame
      .evaluate(() => {
        const page = /** @type {any} */ (window)
        const video = page.H5P?.instances?.[0]?.libraryInfo?.machineName === 'H5P.InteractiveVideo' ? page.H5P.instances[0].video : null
        if (typeof video?.getDuration !== 'function') return null
        const seconds = video.getDuration()
        const content = /** @type {any} */ (Object.values(page.H5PIntegration?.contents ?? {})[0])
        return {
          json: typeof content?.jsonContent === 'string' ? /** @type {string} */ (content.jsonContent) : null,
          seconds: typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? seconds : null,
          // H5P.Video names the handler it chose: a file's length is the browser's own, and exact.
          exact: video.getHandlerName?.() === 'Html5',
          failed: [...document.querySelectorAll('video')].some((element) => element.error !== null)
        }
      })
      .catch(() => null)
  let video = await read()
  if (!video?.json) return null
  const times = videoTimes(JSON.parse(video.json))
  if (times.length === 0) return null
  for (const until = Date.now() + LENGTH_WAIT; video && video.seconds === null && !video.failed && Date.now() < until; video = await read()) {
    await frame.page().waitForTimeout(250)
  }
  return { times, seconds: video?.seconds ?? null, exact: video?.exact === true, failed: video?.failed === true }
}

/**
 * What the content as played lost against the package's `content.json`, by JSON path. Measured, not
 * told: the runtime's notes miss the markup it strips, and the content upgrade may move fields too.
 * @internal
 * @param {unknown} written
 * @param {unknown} played
 * @returns {ContentChange[]}
 */
export function contentChanges(written, played) {
  /** @type {ContentChange[]} */
  const changes = []
  /**
   * @param {unknown} value
   * @returns {value is Record<string, unknown>}
   */
  const isContainer = (value) => value !== null && typeof value === 'object'
  /** @param {unknown} value */
  const isEmpty = (value) => value === '' || (isContainer(value) && Object.keys(value).length === 0)
  /** @param {unknown} value */
  const show = (value) => {
    const text = JSON.stringify(value) ?? String(value)
    return text.length > 40 ? `${text.slice(0, 40)}…` : text
  }
  /**
   * @param {unknown} a
   * @param {unknown} b
   * @param {string} path
   */
  const walk = (a, b, path) => {
    if (a === b) return
    if (typeof a === 'string' && typeof b === 'string') {
      // A text that lost no markup shows both values, unless it is markup, whose rewrite (an
      // entity escaped, a URL dropped) would not fit on a line.
      changes.push({ path, change: lostMarkup(a, b) ?? (/[<>]/.test(a) ? 'text rewritten' : `${show(a)} became ${show(b)}`) })
      return
    }
    if (isContainer(a) && isContainer(b) && Array.isArray(a) === Array.isArray(b)) {
      if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) {
        // Items cannot be paired once one is gone, so the list is reported whole.
        const gone = a.length - b.length
        changes.push({ path, change: gone > 0 ? `${gone} of ${a.length} items removed` : `${-gone} items added` })
        return
      }
      for (const key of Object.keys(a)) {
        const next = Array.isArray(a) ? `${path}[${key}]` : path ? `${path}.${key}` : key
        // Own keys only: `in` finds `constructor` and `toString` on every object (#58).
        if (!Object.hasOwn(b, key)) {
          // A removed empty value is left out: the check drops empty lists and groups, as upstream.
          if (!isEmpty(a[key])) changes.push({ path: next, change: 'removed' })
        } else walk(a[key], b[key], next)
      }
      for (const key of Object.keys(b)) {
        if (!Object.hasOwn(a, key)) changes.push({ path: Array.isArray(b) ? `${path}[${key}]` : path ? `${path}.${key}` : key, change: 'added' })
      }
      return
    }
    changes.push({ path, change: `${show(a)} became ${show(b)}` })
  }
  walk(written, played, '')
  return changes
}

/**
 * The markup a text lost, by name: `<form>, <input> ×2; attributes: action, type ×2; style: position`.
 * `null` when it lost none, and the text changed otherwise, an entity escaped or a URL dropped.
 * @param {string} before
 * @param {string} after
 */
function lostMarkup(before, after) {
  /**
   * @param {string[]} names
   * @returns {Map<string, number>}
   */
  const counted = (names) => names.reduce((map, name) => map.set(name, (map.get(name) ?? 0) + 1), new Map())
  /** @param {string} tag */
  const tagName = (tag) => /^<([a-z][a-z0-9]*)/i.exec(tag)?.[1].toLowerCase() ?? ''
  /** @param {string} html */
  const tags = (html) => counted([...html.matchAll(/<([a-z][a-z0-9]*)\b/gi)].map((match) => match[1].toLowerCase()))
  // Attributes and styles are counted on the kinds of tag that are still there, so a tag removed
  // whole is reported once, as a tag, and not again through everything it carried.
  const kept = tags(after)
  /** @param {string} html */
  const openings = (html) => openingTags(html).filter((tag) => kept.has(tagName(tag)))
  /** @param {string} html */
  const attributes = (html) =>
    counted(openings(html).flatMap((tag) => [...tag.slice(1).matchAll(/\s([a-z][a-z0-9:-]*)\s*=/gi)].map((match) => match[1].toLowerCase())))
  /** @param {string} html */
  const styles = (html) =>
    counted(
      openings(html).flatMap((tag) =>
        [...tag.matchAll(/\sstyle\s*=\s*"([^"]*)"/gi)].flatMap((match) =>
          match[1].split(';').map((rule) => rule.split(':')[0].trim().toLowerCase()).filter(Boolean)
        )
      )
    )
  /**
   * Each name `before` has more of than `after`, with how many more.
   * @param {Map<string, number>} before
   * @param {Map<string, number>} after
   * @returns {[string, number][]}
   */
  const lost = (before, after) =>
    [...before].flatMap(([name, count]) => (count > (after.get(name) ?? 0) ? [[name, count - (after.get(name) ?? 0)]] : []))
  /**
   * @param {[string, number][]} pairs
   * @param {(name: string) => string} [shown]
   */
  const listed = (pairs, shown = (name) => name) => pairs.map(([name, gone]) => (gone > 1 ? `${shown(name)} ×${gone}` : shown(name))).join(', ')
  /** @type {string[]} */
  const parts = []
  const tagsLost = lost(tags(before), tags(after))
  if (tagsLost.length) parts.push(`markup removed: ${listed(tagsLost, (name) => `<${name}>`)}`)
  const attributesLost = lost(attributes(before), attributes(after))
  if (attributesLost.length) parts.push(`attributes removed: ${listed(attributesLost)}`)
  const stylesLost = lost(styles(before), styles(after))
  if (stylesLost.length) parts.push(`style removed: ${listed(stylesLost)}`)
  return parts.length ? parts.join('; ') : null
}

/**
 * Every `<` and a letter up to the next `>`, as `/<[a-z][^>]*>/gi` matches, in one pass: the regex
 * is quadratic on `<a<a<a…` with no `>`, where here the scan stops once no `>` follows.
 * @param {string} html
 */
function openingTags(html) {
  /** @type {string[]} */
  const found = []
  for (let start = html.indexOf('<'); start !== -1; start = html.indexOf('<', start + 1)) {
    if (!/[a-z]/i.test(html[start + 1] ?? '')) continue
    const end = html.indexOf('>', start)
    if (end === -1) break
    found.push(html.slice(start, end + 1))
    start = end
  }
  return found
}

/**
 * The distinct messages, each with how often it occurred: `… (×4)`.
 * @param {string[]} messages
 * @param {(message: string) => string} [show] how each is written, as cut short: they are told apart whole
 */
function dedupe(messages, show = (message) => message) {
  /** @type {Map<string, number>} */
  const counts = new Map()
  for (const message of messages) counts.set(message, (counts.get(message) ?? 0) + 1)
  return [...counts].map(([message, count]) => (count > 1 ? `${show(message)} (×${count})` : show(message)))
}

/**
 * A Chromium: the one named, else Chrome or Edge installed on the machine, else Playwright's
 * own. Chrome and Edge first because they are usually there and cost no download.
 * @internal
 * @param {string | undefined} executablePath
 */
export async function launch(executablePath) {
  /** @type {import('playwright-core').LaunchOptions[]} */
  const attempts = executablePath
    ? [{ executablePath }]
    : [{ channel: 'chrome' }, { channel: 'msedge' }, {}]
  /** @type {string[]} */
  const failures = []
  for (const attempt of attempts) {
    try {
      return await chromium.launch({ headless: true, ...attempt })
    } catch (error) {
      failures.push(error instanceof Error ? error.message.split('\n')[0] : String(error))
    }
  }
  throw new VerifyError(
    'No browser could be started. Install Google Chrome or Microsoft Edge, run `npx playwright install chromium`, ' +
      `or pass --browser <path>.\n  ${failures.join('\n  ')}`
  )
}

/**
 * A one-line, human-readable account of a report, for the command and for logs.
 * @param {VerifyReport} report
 * @returns {string}
 */
export function summarize(report) {
  const name = basename(report.file)
  const took = report.readyMs !== null ? `ready in ${(report.readyMs / 1000).toFixed(2)} s` : `state ${report.state}`
  const lines = [`${report.verdict}  ${name}  ${took}${report.revision ? `  revision ${report.revision.slice(0, REVISION_SHOWN)}…` : ''}`]
  for (const reason of report.reasons) lines.push(`  ${reason}`)
  const missing = report.errors.find((error) => error.missingLibraries)?.missingLibraries
  if (missing?.carried && report.untrusted) {
    lines.push(
      `  fix: the package carries ${missing.folders.join(', ')} itself, but played untrusted its libraries come only from ` +
        `${report.libraries}, which lacks them: export it against the versions there, or the site has to play it trusted (--trusted)`
    )
  } else if (missing && report.untrusted) {
    lines.push(`  fix: neither ${report.libraries} nor the package has ${missing.folders.join(', ')}: name a source that does with --libraries, or add them to the package and check it --trusted`)
  } else if (missing) {
    lines.push(`  fix: add the library folders (${missing.folders.join(', ')}), or --libraries pack if the destination site supplies libraries`)
  }
  if (report.refreshed?.length) {
    lines.push(`  refreshed from the pack: ${report.refreshed.map(({ library, from, to }) => `${library} ${from} → ${to}`).join(', ')}`)
  }
  for (const warning of report.warnings) lines.push(`  warning: ${warning}`)
  if (report.screenshot) lines.push(`  screenshot: ${report.screenshot}`)
  return lines.join('\n')
}
