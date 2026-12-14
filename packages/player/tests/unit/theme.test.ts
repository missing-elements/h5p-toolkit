import { describe, expect, it } from 'vitest'
import { TEXT_CONTRAST, contrast, themeColor, themeVariables } from '../../src/shared/theme'

describe('theme-color (#379)', () => {
  it('takes a hex colour, with or without its #, and nothing else', () => {
    expect(themeColor('#B00020')).toBe('#b00020')
    expect(themeColor(' b00020 ')).toBe('#b00020')
    expect(themeColor('#f60')).toBe('#ff6600')
    for (const value of ['red', '#b0002', 'rgb(176, 0, 32)', '#b00020; color: red', '', undefined, 3]) expect(themeColor(value)).toBeUndefined()
  })

  it('keeps a colour that text reads on as the main colour, and sets the theme\'s seven main variables', () => {
    const theme = themeVariables('#b00020')
    expect(Object.keys(theme).sort()).toEqual(
      ['contrast-cta', 'contrast-cta-light', 'contrast-cta-white', 'focus', 'main-cta-base', 'main-cta-dark', 'main-cta-light'].map((name) => `--h5p-theme-${name}`)
    )
    expect(theme['--h5p-theme-main-cta-base']).toBe('#b00020')
    expect(theme['--h5p-theme-contrast-cta-white']).toBe('#b00020')
  })

  it('reaches 4.5:1 for text on the button and its hover steps, and for the colour on white, whatever the colour', () => {
    // Every 17th step of each channel, from black to white: mid-tones, greys and pale colours.
    const steps = Array.from({ length: 16 }, (_, i) => (i * 17).toString(16).padStart(2, '0'))
    for (const r of steps) for (const g of steps) for (const b of steps) {
      const theme = themeVariables(`#${r}${g}${b}`)
      const text = theme['--h5p-theme-contrast-cta']
      for (const step of ['main-cta-base', 'main-cta-light', 'main-cta-dark']) {
        expect(contrast(text, theme[`--h5p-theme-${step}`]), `#${r}${g}${b} ${step}`).toBeGreaterThanOrEqual(TEXT_CONTRAST)
      }
      expect(contrast(theme['--h5p-theme-contrast-cta-white'], '#ffffff'), `#${r}${g}${b} on white`).toBeGreaterThanOrEqual(TEXT_CONTRAST)
    }
  })
})
