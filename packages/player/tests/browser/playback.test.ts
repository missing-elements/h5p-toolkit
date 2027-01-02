import { describe, expect, it, vi } from 'vitest'
import '../../src/h5p-offline-player'
import type { ReadyDetail } from '../../src/h5p-offline-player'
import { FIXTURES, clearPackageCaches, createPlayer, frameDocument, frameFetch, frameWindow, messageOf, play, pressComplete, virtualUrl, waitFor, waitForEvent, waitForSettled } from './utils'

/** Retries until the frame's stylesheets apply: the boot script does not wait for them, so `ready` can come first. */
const styled = (assertion: () => unknown) => vi.waitFor(assertion, { timeout: 5_000 })

/**
 * The whole pipeline, end to end: probe, index, synthesize a frame, serve every file the H5P
 * runtime asks for out of a zip that was never extracted, and carry xAPI back out.
 */
describe('playing a package', () => {
  it('plays an archive from a host that honours Range', async () => {
    const player = await play(FIXTURES.basic)

    expect(player.state).toBe('ready')
    expect(player.pkgId).toMatch(/^[0-9a-f]{32}$/)
    expect(messageOf(player)).toBe(
      'Served from the archive, never extracted to disk.'
    )
  })

  it('plays an archive from a host that ignores Range, after downloading it', async () => {
    const player = await play(FIXTURES.noRangeBasic)
    expect(frameDocument(player).querySelector('.h5p-offline-test')).toBeTruthy()
  })

  it('reports download progress for a host that ignores Range', async () => {
    // A package already in the chunk store is not downloaded again, and reports no progress.
    await clearPackageCaches()

    const player = document.createElement('h5p-player')
    player.toggleAttribute('trusted')
    document.body.innerHTML = ''
    document.body.append(player)

    const progress = waitForEvent<{ phase: string; loaded: number }>(player, 'progress')
    player.setAttribute('src', FIXTURES.noRangeBasic)

    const event = await progress
    expect(event.detail.phase).toBe('download')
    expect(event.detail.loaded).toBeGreaterThan(0)
  })

  it('applies the stylesheet from the archive, which needs a real text/css response', async () => {
    const player = await play(FIXTURES.basic)
    const message = frameDocument(player).querySelector('.h5p-offline-test-message')!

    // `offline-test.css` takes away a paragraph's own top margin. A stylesheet served as
    // octet-stream is ignored, so a wrong content type shows up here and nowhere else.
    await styled(() => expect(getComputedStyle(message).marginTop).toBe('0px'))
  })

  it('carries an xAPI statement out of the frame as a DOM event', async () => {
    const player = await play(FIXTURES.basic)

    const xapi = waitForEvent<{ statement: { verb: { id: string } } }>(player, 'xapi')
    const finished = waitForEvent(player, 'finished')

    pressComplete(player)

    const event = await xapi
    expect(event.detail.statement.verb.id).toBe('http://adlnet.gov/expapi/verbs/completed')
    await finished
  })

  it('stamps every statement with the build it came from and the player', async () => {
    const player = await play(FIXTURES.basic)
    expect(player.revision).toMatch(/^sha256:[0-9a-f]{64}$/)

    type Stamped = { statement: { context: { revision: string; platform: string } } }
    const xapi = waitForEvent<Stamped>(player, 'xapi')
    const finished = waitForEvent<Stamped>(player, 'finished')
    pressComplete(player)

    for (const event of [await xapi, await finished]) {
      expect(event.detail.statement.context.revision).toBe(player.revision)
      expect(event.detail.statement.context.platform).toMatch(/^h5p-offline-player \d+\.\d+\.\d+/)
    }
  })

  it('gives another package another revision, and the same one again on a replay', async () => {
    const basic = (await play(FIXTURES.basic)).revision
    const streamed = (await play(FIXTURES.streamed)).revision
    expect(streamed).not.toBe(basic)
    expect((await play(FIXTURES.basic)).revision).toBe(basic)
  })

  it("stamps a statement the old frame sends during the next load with the old package's revision", async () => {
    const player = await play(FIXTURES.basic)
    const oldRevision = player.revision!
    const oldButton = frameDocument(player).querySelector<HTMLButtonElement>('.h5p-offline-test-complete')!

    // Hold the next load's probe open: the old document is still in the frame and the new package
    // has no id yet (a straggler's window). Own `host=`, as other files run in parallel.
    await fetch('/stalling/__outage?ms=3000&mode=silent&host=straggler', { cache: 'no-store' })
    try {
      const xapi = waitForEvent<{ statement: { context?: { revision?: string } } }>(player, 'xapi', 2_500)
      player.setAttribute('src', '/stalling/streamed.h5p?host=straggler')
      // A learner's last click is still about the old package, but the frame is at about:blank in
      // Chromium, so it may lack `event.source` (14 runs in 15 before the element accepted it).
      oldButton.click()
      expect((await xapi).detail.statement.context?.revision).toBe(oldRevision)
    } finally {
      await fetch('/stalling/__outage?ms=0&mode=silent&host=straggler', { cache: 'no-store' })
    }
  })

  it('reloads when src is set again, and ends up on the new package', async () => {
    const player = await play(FIXTURES.basic)
    const firstPkgId = player.pkgId

    const settled = waitForEvent(player, 'ready')
    player.setAttribute('src', FIXTURES.noRangeBasic)
    await settled

    expect(player.pkgId).not.toBe(firstPkgId)
    expect(player.state).toBe('ready')
  })

  it('goes idle when src is removed, instead of failing to load nothing', async () => {
    const player = await play(FIXTURES.basic)

    const failures: unknown[] = []
    player.addEventListener('error', (event) => failures.push((event as unknown as CustomEvent).detail))
    player.removeAttribute('src')

    // A host that reloads the same URL removes the attribute and sets it again; erroring in
    // between would make that sequence unusable, and the demo's retry button does exactly it.
    expect(player.state).toBe('idle')
    expect(player.pkgId).toBeNull()
    // The two go together: a host recording both must never get one package's id beside
    // another's revision.
    expect(player.revision).toBeNull()
    expect(failures).toEqual([])
  })

  it('names the frame after the package, for assistive technology, and forgets it when cleared', async () => {
    const player = await play(FIXTURES.basic)
    const iframe = player.shadowRoot?.querySelector('iframe') as HTMLIFrameElement

    // What a screen reader announces for the frame; "H5P content" says nothing about which.
    expect(iframe.title).toBe('Offline player test')

    player.removeAttribute('src')
    expect(iframe.title).toBe('H5P content')
  })

  it('tells a page what it is playing: the source, the metadata and the build, on the element and on ready', async () => {
    const player = createPlayer()
    const ready = waitForEvent<ReadyDetail>(player, 'ready')
    player.setAttribute('src', FIXTURES.basic)
    const { detail } = await ready

    // The probe's classification, for "streams" versus "downloads whole", and the size.
    expect(detail.source).toMatchObject({ type: 'range-http', url: new URL(FIXTURES.basic, location.href).href })
    expect(detail.source?.size).toBeGreaterThan(0)
    // The manifest, as the copyright dialog reads it, plus the content type.
    expect(detail.metadata).toMatchObject({ title: 'Offline player test', mainLibrary: 'H5P.OfflineTest' })
    expect(detail.revision).toMatch(/^sha256:/)
    // The package carried its own libraries: nothing supplied them.
    expect(detail.libraryBundle).toBeNull()
    expect(player.source).toEqual(detail.source)
    expect(player.metadata).toEqual(detail.metadata)

    player.removeAttribute('src')
    expect(player.source).toBeNull()
    expect(player.metadata).toBeNull()
  })

  it("resolves a relative src and library bundle against the page's <base>, as an <img> would", async () => {
    const base = document.createElement('base')
    base.href = '/fixtures/'
    document.head.append(base)
    try {
      const player = createPlayer()
      player.setAttribute('libraries', 'libraries.h5p')
      const settled = waitForSettled(player)
      player.setAttribute('src', 'needs-libraries.h5p')
      expect(await settled).toEqual({ ok: true })
      expect(player.source).toMatchObject({ url: new URL(FIXTURES.needsLibraries, location.origin).href })
      expect(player.libraryBundle?.url).toBe(new URL(FIXTURES.libraries, location.origin).href)
    } finally {
      base.remove()
    }
  })

  it('classifies a host that ignores Range as downloaded whole', async () => {
    const player = await play(FIXTURES.noRangeBasic)
    expect(player.source?.type).toBe('chunked')
  })

  it('names the frame after the package on a host that ignores Range too, which boots early', async () => {
    const player = await play(FIXTURES.noRangeBasic)
    const iframe = player.shadowRoot?.querySelector('iframe') as HTMLIFrameElement
    expect(iframe.title).toBe('Offline player test')
  })

  it('leaves the page’s history alone, package after package and when emptied', async () => {
    // Setting the frame's `src` per package added two Back steps per switch, one per clear. WebKit
    // added one more, only in a top-level page, so the demo app's tests are what catch that.
    const before = history.length
    const player = await play(FIXTURES.basic)
    expect(history.length).toBe(before)

    let settled = waitForEvent(player, 'ready')
    player.setAttribute('src', FIXTURES.noRangeBasic)
    await settled
    settled = waitForEvent(player, 'ready')
    player.setAttribute('src', FIXTURES.basic)
    await settled
    // Emptying the frame navigates it to `about:blank`, which the iframe reports as a load.
    const emptied = waitForEvent(player.shadowRoot!.querySelector('iframe')!, 'load')
    player.removeAttribute('src')
    await emptied

    expect(history.length).toBe(before)
    expect(frameWindow(player).location.href).toBe('about:blank')
  })

  it('reloads when the same src is set again after being removed', async () => {
    const player = await play(FIXTURES.basic)
    player.removeAttribute('src')

    const settled = waitForEvent(player, 'ready')
    player.setAttribute('src', FIXTURES.basic)
    await settled

    expect(player.state).toBe('ready')
  })

  it('plays a package whose library folders carry no version', async () => {
    // Older packages are built this way: the versioned lookup's 404 sends it to the bare name, so
    // that 404 must be a clean one rather than an error.
    const player = await play(FIXTURES.unversioned)

    expect(player.state).toBe('ready')
    expect(frameDocument(player).querySelector('.h5p-offline-test')).toBeTruthy()
  })

  it('lets content evaluate a string, the way EmbeddedJS compiles templates', async () => {
    const player = await play(FIXTURES.basic)
    const view = frameWindow(player) as Window & { eval: (code: string) => unknown }

    // Not a CSP violation but a thrown EvalError is what a blocked eval looks like from inside.
    expect(view.eval('1 + 1')).toBe(2)
  })

  it("answers H5P.getContentPath with the content's own folder, where IFrame Embedder looks", async () => {
    const player = await play(FIXTURES.basic)
    type Core = Window & { H5P: { getContentPath(id: string): string }; H5PIntegration: { contents: Record<string, unknown> } }
    const view = frameWindow(player) as Core
    const id = Object.keys(view.H5PIntegration.contents)[0].slice('cid-'.length)

    // The core's own answer was `<content id>/content/<content id>`, relative to nothing.
    const path = view.H5P.getContentPath(id)
    expect(path).toBe(virtualUrl(player, 'content'))
    expect((await frameFetch(player, `${path}/content.json`)).status).toBe(200)
  })

  it('applies the H5P core styles, which are keyed on the document element', async () => {
    const player = await play(FIXTURES.basic)
    const frame = frameDocument(player)

    expect(frame.documentElement.classList.contains('h5p-iframe')).toBe(true)

    // Without the class the content renders in the browser's default serif at default metrics.
    const content = frame.querySelector('.h5p-content')!
    const styles = frame.defaultView!.getComputedStyle(content)
    await styled(() => {
      expect(styles.fontSize).toBe('16px')
      expect(styles.lineHeight).toBe('24px')
      expect(frame.defaultView!.getComputedStyle(frame.documentElement).fontFamily).toBe('sans-serif')
    })
  })

  it('declares the text faces itself and loads one on demand, past the frame CSP', async () => {
    const player = await play(FIXTURES.basic)
    const frame = frameDocument(player)

    // The document declares the faces against the URLs the element resolved; nothing is fetched
    // until a face is used, so load one as a theme would and check the browser got it.
    const faces = [...frame.fonts].filter((face) => face.family.replace(/["']/g, '') === 'Inter')
    expect(faces).toHaveLength(6)
    const loaded = await frame.fonts.load('600 16px Inter')
    expect(loaded.map((face) => `${face.weight} ${face.style}`)).toEqual(['600 normal'])
  })

  it('reports a content height over H5P\'s own resizer protocol', async () => {
    const player = createPlayer({ 'auto-resize': 'off' })
    player.style.height = '600px'

    const resized = waitForEvent<{ height: number }>(player, 'resize')
    player.setAttribute('src', FIXTURES.basic)

    // H5P will not report a size until the handshake is answered: it keeps its document at full
    // height until then, so a height below the frame's proves the exchange completed.
    const { height } = (await resized).detail
    expect(height).toBeGreaterThan(0)
    expect(height).toBeLessThan(600)
  })

  it('completes the resizer handshake, which is what frees the content to size itself', async () => {
    const player = await play(FIXTURES.basic)
    // The core sends `prepareResize` only after the element's `hello` reply and `ready` follows
    // `H5P.init()`, so the first `resize` follows `ready`; a broken handshake shows as full height.
    await waitForEvent(player, 'resize').catch(() => undefined)

    // H5P sets these on its document only once the embedder has answered its `hello`.
    const body = frameDocument(player).body
    expect(body.style.height).toBe('auto')
    expect(body.style.overflow).toBe('hidden')
  })

  it('follows the content height by default', async () => {
    const player = createPlayer()
    player.style.removeProperty('height')

    const resized = waitForEvent<{ height: number }>(player, 'resize')
    player.setAttribute('src', FIXTURES.basic)
    // The element writes its height on the line after it dispatches `resize`, so there is nothing to wait for.
    const { height } = (await resized).detail
    expect(Math.round(player.getBoundingClientRect().height)).toBe(height)
  })

  it('follows the content when a font arrives after the content was measured', async () => {
    const player = createPlayer()
    player.style.removeProperty('height')
    const resized = waitForEvent(player, 'resize')
    player.setAttribute('src', FIXTURES.basic)
    await resized

    const doc = frameDocument(player)
    const view = frameWindow(player) as Window & typeof globalThis
    const content = () => Math.round(doc.getElementById('h5p-root')!.getBoundingClientRect().height)
    const before = content()

    // A late face at three times the fallback's size, which nothing resizes for. Its file is one
    // the frame declares, so the policy passes it; the query keeps it from any cache.
    const inter = [...doc.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .find((rule): rule is CSSFontFaceRule => rule instanceof view.CSSFontFaceRule && rule.style.getPropertyValue('font-family').replace(/["']/g, '') === 'Inter')!
    const file = /url\("?([^")]+)"?\)/.exec(inter.style.getPropertyValue('src'))![1]
    // `size-adjust` is in every engine the suite runs and not yet in TypeScript's DOM types.
    const descriptors: FontFaceDescriptors & { sizeAdjust: string } = { sizeAdjust: '300%' }
    const face = new view.FontFace('Late', `url("${file}?late=${Date.now()}")`, descriptors)
    doc.fonts.add(face)
    doc.querySelector<HTMLElement>('.h5p-offline-test-message')!.style.fontFamily = 'Late, sans-serif'
    await face.loaded

    await waitFor(() => content() > before && Math.abs(Math.round(player.getBoundingClientRect().height) - content()) <= 1)
  })

  it('leaves the height to the host with auto-resize="off", and hands it back when set later', async () => {
    const player = createPlayer({ 'auto-resize': 'off' })
    player.style.height = '600px'

    const resized = waitForEvent<{ height: number }>(player, 'resize')
    player.setAttribute('src', FIXTURES.basic)
    const { height } = (await resized).detail
    expect(height).toBeLessThan(600)

    // The host's own inline height is not the element's to remove; only one it wrote is.
    expect(player.style.height).toBe('600px')
    expect(Math.round(player.getBoundingClientRect().height)).toBe(600)

    // Back to the default: the next report sizes the element.
    player.removeAttribute('auto-resize')
    const followed = waitForEvent<{ height: number }>(player, 'resize')
    window.dispatchEvent(new Event('resize'))
    await followed
    expect(Math.round(player.getBoundingClientRect().height)).toBe(height)
  })

  it('removes only the height it wrote when auto-resize is turned off, not one the host set since', async () => {
    const player = createPlayer()
    const resized = waitForEvent<{ height: number }>(player, 'resize')
    player.setAttribute('src', FIXTURES.basic)
    const { height } = (await resized).detail
    expect(player.style.height).toBe(`${height}px`)
    player.setAttribute('auto-resize', 'off')
    expect(player.style.height).toBe('')

    // Back on, and the host sizes it before the content reports again: that height is the host's.
    player.removeAttribute('auto-resize')
    player.style.height = '555px'
    player.setAttribute('auto-resize', 'off')
    expect(player.style.height).toBe('555px')

    // And after the element has written one: the host's, set over it, stays.
    player.removeAttribute('auto-resize')
    const followed = waitForEvent<{ height: number }>(player, 'resize')
    window.dispatchEvent(new Event('resize'))
    await followed
    expect(player.style.height).toBe(`${height}px`)
    player.style.height = '444px'
    player.setAttribute('auto-resize', 'off')
    expect(player.style.height).toBe('444px')
  })

  it('fills a host sized only by min-height', async () => {
    const player = createPlayer({ 'auto-resize': 'off' })
    player.style.minHeight = '420px'
    player.style.removeProperty('height')

    const ready = waitForEvent(player, 'ready')
    player.setAttribute('src', FIXTURES.basic)
    await ready

    // A percentage height would resolve against an auto height and leave the frame at an
    // iframe's intrinsic 150px, which is most of the box empty.
    const frame = player.shadowRoot!.querySelector('iframe')!
    expect(Math.round(frame.getBoundingClientRect().height)).toBe(420)
  })

  it('is not broken by a host page styling the element directly', async () => {
    // Any rule naming the element beats a :host rule, so the layout cannot live on :host. This
    // is the obvious thing for a host to write, and it used to collapse the frame.
    const style = document.createElement('style')
    style.textContent = 'h5p-player { display: block; min-height: 380px; }'
    document.head.append(style)

    try {
      const player = createPlayer()
      player.style.removeProperty('height')

      const ready = waitForEvent(player, 'ready')
      player.setAttribute('src', FIXTURES.basic)
      await ready

      const frame = player.shadowRoot!.querySelector('iframe')!
      expect(Math.round(frame.getBoundingClientRect().height)).toBe(380)
    } finally {
      style.remove()
    }
  })

  it('honours the hidden attribute', async () => {
    const player = await play(FIXTURES.basic)

    player.hidden = true
    expect(getComputedStyle(player).display).toBe('none')

    player.hidden = false
    expect(getComputedStyle(player).display).not.toBe('none')
  })

  it('loads the icon font H5P renders its UI glyphs with', async () => {
    const player = await play(FIXTURES.basic)
    const frame = frameDocument(player)

    // Fetched from the assets base, so a font-src that stopped covering it would turn every
    // H5P control — fullscreen, close, the action bar — into a tofu box and nothing else.
    await styled(async () => expect((await frame.fonts.load("16px 'h5p'")).length).toBeGreaterThan(0))

    // The core stylesheet asks for it as 'H5P' in all seven places it draws a glyph, while the
    // @font-face declares 'h5p'. Family matching is case-insensitive, so both resolve.
    expect(frame.fonts.check("16px 'H5P'")).toBe(true)
  })

  it('plays the same package again from cache', async () => {
    const first = await play(FIXTURES.basic)
    const pkgId = first.pkgId

    const second = await play(FIXTURES.basic)
    expect(second.pkgId).toBe(pkgId)
    expect(frameDocument(second).querySelector('.h5p-offline-test')).toBeTruthy()
  })

  it('passes over a message that is not an object, which a host page may post to itself', async () => {
    createPlayer()
    const thrown: string[] = []
    const onError = (event: ErrorEvent) => {
      thrown.push(event.message)
      event.preventDefault()
    }
    window.addEventListener('error', onError)

    try {
      // A bundler's hot-reload client and older schedulers post strings; the last one is ours.
      const delivered = new Promise<void>((resolve) => {
        const onMessage = (event: MessageEvent) => {
          if (event.data !== 'the last one') return
          window.removeEventListener('message', onMessage)
          resolve()
        }
        window.addEventListener('message', onMessage)
      })
      for (const data of ['webpackHotUpdate0123abcd', 42, true, 'the last one']) window.postMessage(data, location.origin)
      await delivered
    } finally {
      window.removeEventListener('error', onError)
    }

    expect(thrown).toEqual([])
  })
})
