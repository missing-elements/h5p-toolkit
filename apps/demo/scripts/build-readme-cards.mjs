import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

/**
 * Draws the README's link cards, `docs/media/card-<name>-<scheme>.png`, from `readme-cards.html`
 * in each colour scheme, and `gap.png`, the transparent pixel that spaces them.
 */

const outDir = resolve(import.meta.dirname, '..', '..', '..', 'docs', 'media')
const cards = pathToFileURL(resolve(import.meta.dirname, 'readme-cards.html')).href

const browser = await chromium.launch()
try {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    // Twice the 480 px drawing: the README shows a card 230 px wide, and a dense screen doubles it.
    const page = await browser.newPage({ viewport: { width: 520, height: 1000 }, deviceScaleFactor: 2, colorScheme: scheme })
    await page.goto(cards)
    for (const card of await page.locator('[data-card]').all()) {
      const name = await card.getAttribute('data-card')
      await card.screenshot({ path: resolve(outDir, `card-${name}-${scheme}.png`), omitBackground: true })
      console.log(`[readme-cards] card-${name}-${scheme}.png`)
    }
    await page.close()
  }
  // GitHub pads an image floated left 20 px on its right: one pixel of nothing is the cards' gap.
  const page = await browser.newPage({ viewport: { width: 1, height: 1 } })
  await page.screenshot({ path: resolve(outDir, 'gap.png'), omitBackground: true })
} finally {
  await browser.close()
}
