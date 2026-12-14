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

  it('darkens a colour too pale for light text or to read on white, in its own hue', () => {
    expect(themeVariables('#ff6600')['--h5p-theme-main-cta-base']).toBe('#ad4500')
    expect(themeVariables('#ffcc00')['--h5p-theme-main-cta-base']).toBe('#806600')
    expect(themeVariables('#ffffff')['--h5p-theme-main-cta-base']).toBe('#666666')
  })

  it('reaches 4.5:1 for every pair H5P draws with these colours, whatever the colour', () => {
    // Every 17th step of each channel, from black to white: mid-tones, greys and pale colours.
    const steps = Array.from({ length: 16 }, (_, i) => (i * 17).toString(16).padStart(2, '0'))
    for (const r of steps) for (const g of steps) for (const b of steps) {
      const theme = themeVariables(`#${r}${g}${b}`)
      const of = (name: string) => theme[`--h5p-theme-${name}`]
      const reads = (text: string, on: string, what: string) => expect(contrast(text, on), `#${r}${g}${b} ${what}`).toBeGreaterThanOrEqual(TEXT_CONTRAST)
      for (const step of ['main-cta-base', 'main-cta-light', 'main-cta-dark']) {
        reads(of('contrast-cta'), of(step), `text on ${step}`)
        // The core, Question Set and JoubelUI draw the steps as text on the page.
        reads(of(step), '#ffffff', `${step} on white`)
      }
      reads(of('contrast-cta-white'), '#ffffff', 'on white')
      // H5P.Components' progress counter, and its secondary button when pressed.
      reads(of('contrast-cta-white'), of('contrast-cta-light'), 'on the pale tint')
      reads(of('contrast-cta'), of('contrast-cta-white'), 'text on the colour for white')
    }
  })
})
