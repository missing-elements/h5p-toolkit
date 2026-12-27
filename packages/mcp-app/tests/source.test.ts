import { PARSED_MAX_SIZE } from '@missing-elements/h5p-offline-player/plan'
import { describe, expect, it } from 'vitest'
import { bareName, beforeHosts, fragmentFromSource, fragmentWithLinks, hostsKept, linksFromFragment, matchNamed, sameKind, sourceFromFragment, videoHosts } from '../play/source'

/**
 * A link's `#source=`, read with no browser: what the play page and the build page take from it,
 * and the most they read (#382).
 */

const refused = `more than ${PARSED_MAX_SIZE} bytes`
const padded = (bytes: number) => `{"a":"${' '.repeat(bytes - 8)}"}`
const base64url = (text: string) => Buffer.from(text).toString('base64url')

describe('a link\'s source', () => {
  it('is read back as it was written into the link, deflated or not', async () => {
    const source = JSON.stringify({ type: 'H5P.TrueFalse', title: 'Rivers', params: { question: 'The Rhine flows north.'.repeat(40) } })
    const deflated = await fragmentFromSource(source)
    expect(deflated.length).toBeLessThan(source.length)
    expect(await sourceFromFragment(deflated)).toBe(source)
    expect(await sourceFromFragment(`#source=${base64url(source)}`)).toBe(source)
    expect(await sourceFromFragment(`#source=${encodeURIComponent(source)}`)).toBe(source)
    expect(await sourceFromFragment('#other=1')).toBeNull()
  })

  it('is read up to the player\'s JSON limit, deflated to a link of a few kB', async () => {
    const source = padded(PARSED_MAX_SIZE)
    const link = await fragmentFromSource(source)
    expect(link.length).toBeLessThan(PARSED_MAX_SIZE / 100)
    expect(await sourceFromFragment(link)).toBe(source)
  })

  it('is refused over the limit, and inflated no further than it', async () => {
    const link = await fragmentFromSource(padded(PARSED_MAX_SIZE + 1))
    expect(link.length).toBeLessThan(PARSED_MAX_SIZE / 100)
    await expect(sourceFromFragment(link)).rejects.toThrow(refused)
    // Cut short, the deflate would fail at its end: refused for its size, it was not read that far.
    const whole = Buffer.from((await fragmentFromSource(padded(PARSED_MAX_SIZE * 4))).slice('#source='.length), 'base64url')
    const cut = whole.subarray(0, whole.length / 2).toString('base64url')
    await expect(sourceFromFragment(`#source=${cut}`)).rejects.toThrow(refused)
    await expect(sourceFromFragment(`#source=${whole.subarray(0, 100).toString('base64url')}`)).rejects.toThrow('neither JSON nor deflated JSON')
  })

  it('is refused over the limit written as it is, too', async () => {
    const source = padded(PARSED_MAX_SIZE + 1)
    await expect(sourceFromFragment(`#source=${base64url(source)}`)).rejects.toThrow(refused)
    await expect(sourceFromFragment(`#source=${source}`)).rejects.toThrow(refused)
  })

  it('is refused for its length in base64 before it is decoded, and read at the limit', async () => {
    const atLimit = padded(PARSED_MAX_SIZE)
    expect(await sourceFromFragment(`#source=${Buffer.from(atLimit).toString('base64')}`)).toBe(atLimit)
    // Not base64 at all: said to be too large, so it was never handed to the decoder.
    await expect(sourceFromFragment(`#source=${'!'.repeat(Math.ceil(PARSED_MAX_SIZE / 3) * 4 + 1)}`)).rejects.toThrow(refused)
    await expect(sourceFromFragment('#source=!!!!')).rejects.toThrow('not base64url')
  })

  it('is counted in UTF-8 bytes, as the player counts a file, not in characters', async () => {
    // "é" is two bytes: at the limit in bytes, and a byte over it, with half as many characters.
    const atLimit = `{"a":"${'é'.repeat((PARSED_MAX_SIZE - 8) / 2)}"}`
    expect(Buffer.byteLength(atLimit)).toBe(PARSED_MAX_SIZE)
    expect(await sourceFromFragment(`#source=${atLimit}`)).toBe(atLimit)
    const over = `{"a":"x${atLimit.slice(6)}`
    expect(over.length).toBeLessThan(PARSED_MAX_SIZE / 2 + 8)
    await expect(sourceFromFragment(`#source=${over}`)).rejects.toThrow(refused)
    await expect(sourceFromFragment(`#source=${encodeURIComponent(over)}`)).rejects.toThrow(refused)
    await expect(sourceFromFragment(`#source=${base64url(over)}`)).rejects.toThrow(refused)
  })
})

describe('the video hosts an activity plays from', () => {
  it('are named for each file\'s address H5P.Video plays from one and each frame on one, once each', () => {
    const film = { library: 'H5P.Video', params: { sources: [{ path: ' https://www.youtube.com/watch?v=aqz-KE-bpKQ ' }] } }
    const frame = { library: 'H5P.IFrameEmbed 1.0', params: { source: 'https://player.vimeo.com/video/76979871' } }
    expect(videoHosts({ type: 'H5P.Column', params: { content: [{ content: film }, { content: film }, { content: frame }] } })).toEqual(['Vimeo', 'YouTube'])
    // An address a package saved elsewhere may hold, which the player takes too, and a school's own server.
    expect(videoHosts({ sources: [{ path: 'https://y2u.be/aqz-KE-bpKQ' }], more: { path: 'https://video.school.example/Panopto/Pages/Viewer.aspx?id=1' } })).toEqual(['Panopto at video.school.example', 'YouTube'])
    // A type that is itself a frame: a source's by `type`, a package's as its main library with its content.
    expect(videoHosts({ type: 'H5P.IFrameEmbed', params: { source: 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ' } })).toEqual(['YouTube'])
    // A type's name as a build takes it, spaces around it, and as saved content may write its version, after a hyphen.
    for (const name of [' H5P.IFrameEmbed', 'H5P.IFrameEmbed ', 'H5P.IFrameEmbed-1.0']) {
      expect(videoHosts({ type: name, params: { source: 'https://www.youtube.com/embed/aqz-KE-bpKQ' } })).toEqual(['YouTube'])
      expect(videoHosts({ library: name, params: { source: 'https://www.youtube.com./embed/aqz-KE-bpKQ' } })).toEqual(['YouTube'])
    }
    expect(videoHosts({ type: 'H5P.IFrameEmbedded', params: { source: 'https://www.youtube.com/embed/aqz-KE-bpKQ' } })).toEqual([])
    // What loads nothing from a host: a link, a text, a copyright's source, a page of a host that is no video, a file.
    expect(videoHosts({ params: {
      link: { library: 'H5P.Link 1.3', params: { linkWidget: { protocol: 'https://', url: 'https://www.youtube.com/@channel' } } },
      text: '<p>See <a href="https://youtu.be/aqz-KE-bpKQ">the film</a></p>',
      image: { path: 'photo.png', copyright: { source: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' } },
      list: { path: 'https://www.youtube.com/playlist?list=PL1' },
      file: { path: 'clip.mp4' },
      frame: { library: 'H5P.IFrameEmbed 1.0', params: { source: 'https://example.org/page' } },
      n: 3,
      none: null
    } })).toEqual([])
    expect(videoHosts(undefined)).toEqual([])
    // Content nested deeper than a call stack is walked all the same.
    let deep: unknown = { path: 'https://vimeo.com/76979871' }
    for (let level = 0; level < 20_000; level++) deep = [deep]
    expect(videoHosts(deep)).toEqual(['Vimeo'])
  })

  it('read a frame\'s address as its content type does, character references decoded', () => {
    const hidden = { library: 'H5P.IFrameEmbed 1.0', params: { source: 'https://www.youtu&#98;e.com/embed/aqz-KE-bpKQ' } }
    expect(videoHosts(hidden)).toEqual([])
    expect(videoHosts(hidden, (text) => text.replaceAll('&#98;', 'b'))).toEqual(['YouTube'])
  })

  it('are said by name, with what one learns and the words of the choice to always load them', () => {
    expect(beforeHosts(['YouTube'])).toEqual({
      named: 'YouTube',
      heading: 'This activity plays video from YouTube',
      learns: 'YouTube will see your IP address and may set cookies, as when you watch a video on its own site.',
      always: 'Always load videos from YouTube in this browser',
      kept: 'Videos from YouTube load without asking in this browser.',
      asks: 'You will be asked before the next video from YouTube loads.'
    })
    expect(beforeHosts(['Panopto at video.school.example', 'Vimeo', 'YouTube'])).toEqual({
      named: 'Panopto at video.school.example, Vimeo and YouTube',
      heading: 'This activity plays video from Panopto at video.school.example, Vimeo and YouTube',
      learns: 'Panopto at video.school.example, Vimeo and YouTube will see your IP address and may set cookies, as when you watch a video on their own sites.',
      always: 'Always load videos from Panopto at video.school.example, Vimeo and YouTube in this browser',
      kept: 'Videos from Panopto at video.school.example, Vimeo and YouTube load without asking in this browser.',
      asks: 'You will be asked before the next video from Panopto at video.school.example, Vimeo and YouTube loads.'
    })
  })

  it('are read from what a browser kept as names alone, once each, and as none from anything else', () => {
    expect(hostsKept('["YouTube","Vimeo","YouTube"]')).toEqual(['YouTube', 'Vimeo'])
    expect(hostsKept(JSON.stringify(['YouTube', 3, null, '', { host: 'Vimeo' }, 'x'.repeat(301)]))).toEqual(['YouTube'])
    for (const other of [null, '', 'YouTube', '{"YouTube":true}', '"YouTube"', '[']) expect(hostsKept(other)).toEqual([])
    expect(hostsKept(JSON.stringify(Array.from({ length: 150 }, (_, at) => `Panopto at ${at}.example`)))).toHaveLength(100)
  })
})

describe('a link for a tab that saves the package', () => {
  it('says whether to save it without its libraries, beside the wish to save alone, and keeps neither in the address', () => {
    const links = { 'clip.mp4': 'https://files.example/clip.mp4' }
    const whole = fragmentWithLinks('#source=abc', links)
    const bare = fragmentWithLinks('#source=abc', links, true, true)
    expect(whole).toMatch(/^#source=abc&links=[\w-]+&save=1$/)
    expect(bare).toBe(`${whole}&bare=1`)
    expect(linksFromFragment(whole)).toEqual({ links, save: true, bare: false, rest: '#source=abc' })
    expect(linksFromFragment(bare)).toEqual({ links, save: true, bare: true, rest: '#source=abc' })
    // A link that asks for no save asks for neither file: the tick is the person's, on the page.
    expect(fragmentWithLinks('#source=abc', links, false, true)).not.toMatch(/save|bare/)
    expect(linksFromFragment('#source=abc&links=e30&bare=1')).toEqual({ links: {}, save: false, bare: false, rest: '#source=abc' })
    expect(linksFromFragment('#source=abc&save=1&bare=yes').bare).toBe(false)
  })

  it('names the file without its libraries after the package, so that the two are told apart', () => {
    expect(bareName('die-größten-flüsse.h5p')).toBe('die-größten-flüsse-without-libraries.h5p')
    expect(bareName('Rivers.H5P')).toBe('Rivers-without-libraries.h5p')
    expect(bareName('activity')).toBe('activity-without-libraries.h5p')
  })
})

describe('the files given for the names a source uses', () => {
  it('are matched by name, then the one left of a kind to the one name of that kind, a .jpeg being a .jpg', () => {
    expect(sameKind('a.jpg', 'B.JPEG')).toBe(true)
    expect(sameKind('a.jpg', 'b.png')).toBe(false)
    const given = (...names: string[]) => names.map((name) => [name, name] as const)
    expect(matchNamed(['fox.png', 'owl.png'], given('owl.png', 'IMG_1.png'))).toEqual({ matched: { 'owl.png': 'owl.png', 'fox.png': 'IMG_1.png' }, missing: [], unused: [] })
    expect(matchNamed(['photo.jpg'], given('IMG_1.jpeg'))).toEqual({ matched: { 'photo.jpg': 'IMG_1.jpeg' }, missing: [], unused: [] })
    // Two names and two files of other names: no name says which is which, so neither is taken.
    expect(matchNamed(['fox.png', 'owl.png'], given('IMG_1.png', 'IMG_2.png'))).toEqual({ matched: {}, missing: ['fox.png', 'owl.png'], unused: ['IMG_1.png', 'IMG_2.png'] })
    expect(matchNamed(['photo.png'], given('IMG_1.jpg'))).toEqual({ matched: {}, missing: ['photo.png'], unused: ['IMG_1.jpg'] })
  })
})
