/**
 * `theme-color`: one colour as H5P 1.28's theme's main colour and its steps, which the libraries
 * read for buttons, links and focus. The rule and its measurements: design/frame.md (#379).
 */

/** WCAG AA for text: what every text colour set here reaches on what it is drawn on. */
export const TEXT_CONTRAST = 4.5

// The `#` may be left out, as it has to be escaped in a URL's query.
const HEX = /^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

/** The colour as `#rrggbb` in lower case, or `undefined` for anything that is not a hex colour. */
export function themeColor(value: unknown): string | undefined {
  if (typeof value !== 'string' || !HEX.test(value.trim())) return undefined
  const hex = value.trim().replace(/^#/, '').toLowerCase()
  return `#${hex.length === 3 ? hex.replace(/./g, '$&$&') : hex}`
}

type Rgb = [number, number, number]
type Hsl = { h: number; s: number; l: number }

const rgbOf = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb
const hexOf = (rgb: Rgb) => `#${rgb.map((value) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0')).join('')}`

function hslOf([r, g, b]: Rgb): Hsl {
  const [red, green, blue] = [r / 255, g / 255, b / 255]
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l: l * 100 }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === red ? (green - blue) / d + (green < blue ? 6 : 0) : max === green ? (blue - red) / d + 2 : (red - green) / d + 4
  return { h: h * 60, s: s * 100, l: l * 100 }
}

function hexFromHsl({ h, s, l }: Hsl): string {
  const light = Math.min(100, Math.max(0, l)) / 100
  const chroma = (1 - Math.abs(2 * light - 1)) * (s / 100)
  const channel = (n: number) => {
    const k = (n + h / 30) % 12
    return 255 * (light - (chroma / 2) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return hexOf([channel(0), channel(8), channel(4)])
}

function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((value) => {
    const c = value / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG's contrast ratio of two colours, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

/**
 * The theme's variables for one colour, every text colour at 4.5:1 on what it is drawn on: the
 * colour moves a step of lightness at a time where no tint or shade of it reads on it.
 */
export function themeVariables(color: string): Record<string, string> {
  const { h, s, l: given } = hslOf(rgbOf(color))
  const at = (l: number) => hexFromHsl({ h, s, l })
  const tint = at(96)
  const shade = at(12)
  let l = given
  let steps = { base: color, light: at(given * 1.1), dark: at(given * 0.9) }
  let text = tint
  for (;;) {
    const worst = (candidate: string) => Math.min(...Object.values(steps).map((step) => contrast(candidate, step)))
    text = worst(tint) >= worst(shade) ? tint : shade
    if (worst(text) >= TEXT_CONTRAST || l <= 0 || l >= 100) break
    l = text === tint ? l - 1 : l + 1
    steps = { base: at(l), light: at(l * 1.1), dark: at(l * 0.9) }
  }
  let onWhite = steps.base
  for (let darker = l; contrast(onWhite, '#ffffff') < TEXT_CONTRAST && darker > 0; darker--) onWhite = at(darker)
  const [r, g, b] = rgbOf(steps.base)
  return {
    '--h5p-theme-main-cta-base': steps.base,
    '--h5p-theme-main-cta-light': steps.light,
    '--h5p-theme-main-cta-dark': steps.dark,
    '--h5p-theme-contrast-cta': text,
    '--h5p-theme-contrast-cta-white': onWhite,
    // A tenth of the colour on white, as `color-mix(in srgb, …, transparent 90%)` paints it.
    '--h5p-theme-contrast-cta-light': hexOf([r * 0.1 + 229.5, g * 0.1 + 229.5, b * 0.1 + 229.5]),
    '--h5p-theme-focus': steps.base
  }
}
