import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { buildPackage } from '@missing-elements/h5p-author'
import { chromium } from 'playwright'
import { preview } from 'vite'

/**
 * Records the README's header, `docs/media/player.webp`: the site's `/embed` playing the course
 * presentation in `readme-presentation.json`, three slides and two questions answered. Run
 * `pnpm build:demo` first; the frames are joined by img2webp.
 */

const rootDir = resolve(import.meta.dirname, '..')
const out = resolve(rootDir, '..', '..', 'docs', 'media', 'player.webp')
// Built into the built site for its preview to serve, and removed after.
const served = resolve(rootDir, 'dist-demo', 'readme')
// A presentation is 16:9 and its bar 40 px: 800 px is about the README's width.
const width = 800
const height = 450
const scale = 1.5
// A frame shown 10 ms or less is drawn for 100 ms by browsers, so frames are kept 30 a second at most.
const slot = 1 / 30

if (spawnSync('img2webp', ['-version']).error) {
  throw new Error('img2webp is missing: brew install webp, or apt install webp')
}

const work = await mkdtemp(join(tmpdir(), 'readme-video-'))
await rm(served, { recursive: true, force: true })
await mkdir(served)
const source = JSON.parse(await readFile(resolve(import.meta.dirname, 'readme-presentation.json'), 'utf8'))
await buildPackage(source, join(served, 'presentation.h5p'))

const server = await preview({ root: rootDir, logLevel: 'warn', preview: { port: 4398, strictPort: false } })
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale, colorScheme: 'light' })
  // A session opened before the page is on the site's origin is lost when it moves there.
  await page.goto(`${base}/robots.txt`)
  const cdp = await page.context().newCDPSession(page)
  await page.goto(`${base}/embed.html?src=/readme/presentation.h5p&fullscreen=off`)
  await page.waitForFunction(() => /** @type {any} */ (document.querySelector('h5p-player'))?.state === 'ready', null, { timeout: 60_000 })
  const frame = page.frames().find((candidate) => candidate.url().includes('/h5p/frame/'))
  if (!frame) throw new Error('the player has no frame')
  const next = frame.getByRole('button', { name: 'Next slide' })
  await next.waitFor()

  let at = { x: width * 0.66, y: height * 0.55 }
  await page.evaluate(drawPointer, at)
  await page.mouse.move(at.x, at.y)
  // The recording opens on the first slide drawn, the loader and the pointer's fade-in over.
  await page.waitForTimeout(600)

  /** Each frame, with the second it was taken at. */
  /** @type {{ data: string, at: number }[]} */
  const frames = []
  let recording = true
  // Screenshots, not a screencast: this session draws at 1x unless a clip names the scale.
  const clip = { x: 0, y: 0, width, height, scale }
  const recorder = (async () => {
    while (recording) {
      const at = Date.now() / 1000
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip })
      frames.push({ data: shot.data, at })
    }
  })()
  /** Moves the drawn pointer and the mouse together, timed by the clock so that a slow step does not slow the motion. */
  /** @param {{ x: number, y: number }} to */
  const glide = async (to) => {
    const from = at
    const duration = Math.min(800, 300 + Math.hypot(to.x - from.x, to.y - from.y) * 0.9)
    const start = Date.now()
    for (let t = 0; t < 1; ) {
      t = Math.min(1, (Date.now() - start) / duration)
      const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
      const x = from.x + (to.x - from.x) * eased
      const y = from.y + (to.y - from.y) * eased
      await page.mouse.move(x, y)
      await page.evaluate(([x, y]) => /** @type {any} */ (window).readmePointer.to(x, y), [x, y])
      await page.waitForTimeout(8)
    }
    at = to
  }
  /** @param {import('playwright').Locator} target */
  const centre = async (target) => {
    const box = await target.boundingBox()
    if (!box) throw new Error('nothing to point at')
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const ring = () => page.evaluate(() => /** @type {any} */ (window).readmePointer.ring())
  /** @param {import('playwright').Locator} target */
  const press = async (target) => {
    await glide(await centre(target))
    await page.waitForTimeout(120)
    await ring()
    await page.mouse.down()
    await page.mouse.up()
  }
  /** @param {import('playwright').Locator} word @param {import('playwright').Locator} gap */
  const drag = async (word, gap) => {
    await glide(await centre(word))
    await page.waitForTimeout(120)
    await ring()
    await page.mouse.down()
    await glide(await centre(gap))
    await page.mouse.up()
  }
  // Each question has its own Check, and only the one on screen is visible.
  const check = frame.getByRole('button', { name: 'Check' }).filter({ visible: true })

  await page.waitForTimeout(1800)
  await press(next)
  await page.waitForTimeout(700)
  await press(frame.getByRole('radio', { name: 'In your browser, straight out of the zip' }))
  await page.waitForTimeout(300)
  await press(check)
  await page.waitForTimeout(1800)
  await press(next)
  await page.waitForTimeout(700)
  const gaps = frame.locator('.ui-droppable').filter({ visible: true })
  await drag(frame.locator('.ui-draggable').filter({ hasText: 'Jobs worker' }), gaps.nth(0))
  await page.waitForTimeout(300)
  await drag(frame.locator('.ui-draggable').filter({ hasText: 'Service Worker' }), gaps.nth(1))
  await page.waitForTimeout(300)
  await press(check)
  await page.waitForTimeout(1200)
  recording = false
  await recorder

  // The last frame of each slot, shown from the slot's start until the next kept frame's.
  /** @type {{ data: string, at: number }[]} */
  const kept = []
  for (const shot of frames) {
    const slotStart = frames[0].at + Math.floor((shot.at - frames[0].at) / slot) * slot
    if (kept.length && kept[kept.length - 1].at === slotStart) kept[kept.length - 1] = { data: shot.data, at: slotStart }
    else kept.push({ data: shot.data, at: slotStart })
  }
  // Lossless: a lossy frame built on the one before leaves ghosts of earlier slides on flat colour.
  const args = ['-loop', '0', '-lossless']
  for (const [index, shot] of kept.entries()) {
    const following = kept[index + 1]?.at
    const ms = following === undefined ? 1300 : Math.round((following - shot.at) * 1000)
    const file = join(work, `${String(index).padStart(4, '0')}.png`)
    await writeFile(file, Buffer.from(shot.data, 'base64'))
    args.push('-d', String(ms), file)
  }
  const joined = spawnSync('img2webp', [...args, '-o', out], { encoding: 'utf8' })
  if (joined.status !== 0) throw new Error(`img2webp failed: ${joined.stderr}`)
  console.log(`[readme-video] player.webp ${width * scale}x${height * scale}, ${kept.length} frames`)
} finally {
  await browser.close()
  await server.close()
  await rm(served, { recursive: true, force: true })
  await rm(work, { recursive: true, force: true })
}

/**
 * A pointer over the page, which a headless browser does not draw, with a ring for a press.
 * @param {{ x: number, y: number }} start
 */
function drawPointer(start) {
  const ns = 'http://www.w3.org/2000/svg'
  const arrow = document.createElementNS(ns, 'svg')
  arrow.setAttribute('width', '22')
  arrow.setAttribute('height', '26')
  arrow.setAttribute('viewBox', '0 0 22 26')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', 'M2 2v18.5l5-4.6 3.4 7.6 3.3-1.5-3.3-7.4h6.8z')
  path.setAttribute('fill', '#15171c')
  path.setAttribute('stroke', '#fff')
  path.setAttribute('stroke-width', '1.6')
  path.setAttribute('stroke-linejoin', 'round')
  arrow.append(path)
  Object.assign(arrow.style, { position: 'absolute', left: '-2px', top: '-2px', filter: 'drop-shadow(0 1px 1.5px rgb(0 0 0 / 0.3))' })
  const halo = document.createElement('div')
  Object.assign(halo.style, { position: 'absolute', left: '-16px', top: '-16px', width: '32px', height: '32px', borderRadius: '50%', border: '2px solid #2f6df6', opacity: '0' })
  const pointer = document.createElement('div')
  pointer.setAttribute('aria-hidden', 'true')
  Object.assign(pointer.style, { position: 'fixed', left: '0', top: '0', pointerEvents: 'none', zIndex: '2147483647' })
  pointer.append(halo, arrow)
  document.body.append(pointer)
  pointer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, fill: 'forwards' })
  const readmePointer = {
    /** @param {number} x @param {number} y */
    to(x, y) {
      pointer.style.transform = `translate(${x}px, ${y}px)`
    },
    ring() {
      halo.animate([{ transform: 'scale(0.3)', opacity: 0.9 }, { transform: 'scale(1.3)', opacity: 0 }], { duration: 450, easing: 'ease-out' })
      arrow.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.86)' }, { transform: 'scale(1)' }], { duration: 180 })
    }
  }
  readmePointer.to(start.x, start.y)
  Object.assign(window, { readmePointer })
}
