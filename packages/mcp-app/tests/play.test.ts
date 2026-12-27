import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { buildPackage } from '@missing-elements/h5p-author'
import { readSaved } from '@missing-elements/h5p-author/browser'
import { markOf, viewOf } from '../lib/changes.mjs'
import * as verify from '@missing-elements/h5p-verify'
import type { Browser, BrowserContext, Frame, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mp4 } from '../../author/tests/helpers/mp4'
import { exportedAs, packageOf } from '../../author/tests/helpers/repack'

// The play page this package ships, served by its command, in Chromium: as a tab opens it, framed by
// a page that stands in for the card, and in the card itself (#305).

const COMMAND = resolve(import.meta.dirname, '../bin/h5p-mcp-app.mjs')
const META = { language: 'en', license: 'U', authors: [{ name: 'Unknown', role: 'Author' }] }
const QUIZ = { ...META, type: 'H5P.TrueFalse', title: 'Boiling point', params: { question: '<p>Water boils at 100 °C at sea level.</p>', correct: 'true' } }
const PICTURE = { ...META, type: 'H5P.Column', title: 'One picture', params: { content: [{ content: { library: 'H5P.Image', params: { file: { path: 'photo.png' }, alt: 'A dot' } } }] } }
const VIDEO = { ...META, type: 'H5P.Column', title: 'One clip', params: { content: [{ content: { library: 'H5P.Video', params: { sources: { path: 'clip.mp4' } } } }] } }
/** A film on YouTube, which its player plays from there. */
const FILM = { ...META, type: 'H5P.Column', title: 'One film', params: { content: [{ content: { library: 'H5P.Video', params: { sources: { path: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' } } } }] } }
/** The script of YouTube's player, which H5P.Video loads from there. */
const PLAYER_SCRIPT = 'https://www.youtube.com/iframe_api'
const BEFORE_HOST = 'YouTube will see your IP address and may set cookies, as when you watch a video on its own site.'
/** A frame on YouTube with a letter of its address written as a character reference, which H5P.IFrameEmbed reads as the letter. */
const FRAME = { ...META, type: 'H5P.IFrameEmbed', title: 'A film in a frame', params: { source: 'https://www.youtu&#98;e.com/embed/aqz-KE-bpKQ', width: '640px', minWidth: '300px', height: '360px' } }
const FRAMED = 'https://www.youtube.com/embed/aqz-KE-bpKQ'
/** A picture of one pixel, which the build reads the size of. */
/** A question 20 s into a video of 10 s, which only a build with the video in it can find. */
const LATE = { ...META, type: 'H5P.InteractiveVideo', title: 'A question too late', params: { interactiveVideo: { video: { files: [{ path: 'clip.mp4' }] }, assets: { interactions: [{ duration: { from: 20, to: 30 }, pause: true, label: 'Question', action: { library: 'H5P.TrueFalse', params: { question: '<p>Water boils at 100 °C at sea level.</p>', correct: 'true' } } }] } } } }
/** Image Hotspots as 1.10 has it: 1.11, the pack's, renamed `color` to `globalColor` and refuses it (#392). */
const HOTSPOTS = { ...META, type: 'H5P.ImageHotspots', title: 'A delta', params: { image: { path: 'delta.png' }, backgroundImageAltText: 'A river delta', color: '#981d99', hotspots: [{ position: { x: 30, y: 40 }, header: 'Channel', content: [{ library: 'H5P.Text', params: { text: 'Most of the water flows here.' } }] }] } }
/** A package with a library of its own, which no pack has: its script writes what its content says. */
const OWN: Record<string, string> = {
  'h5p.json': JSON.stringify({ title: 'Own type', language: 'en', mainLibrary: 'H5P.Own', embedTypes: ['iframe'], license: 'U', preloadedDependencies: [{ machineName: 'H5P.Own', majorVersion: 1, minorVersion: 0 }] }),
  'content/content.json': JSON.stringify({ text: 'hello' }),
  'H5P.Own-1.0/library.json': JSON.stringify({ title: 'Own', machineName: 'H5P.Own', majorVersion: 1, minorVersion: 0, patchVersion: 0, runnable: 1, embedTypes: ['iframe'], preloadedJs: [{ path: 'own.js' }] }),
  'H5P.Own-1.0/own.js': 'var H5P = H5P || {}; H5P.Own = function (params) { this.attach = function ($container) { $container.get(0).textContent = "Own scripts ran: " + params.text } }'
}
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
/** The stand-in chat's store, readable from any site as ChatGPT's is: what it holds, and what it was asked. */
const HELD: Record<string, Uint8Array> = { 'photo.png': Buffer.from(PNG, 'base64'), 'clip.mp4': mp4(true, { seconds: 10 }) }
const asked: string[] = []
/** What the chat is given of a package the store holds: its two files as saved, less what no person reads. */
const savedOf = async (name: string) => viewOf(await readSaved(new File([Buffer.from(HELD[name]!)], name)))
/** What the page's Download saves, read from its own address in the frame. */
const downloadOf = async (frame: Frame) => Buffer.from(await frame.evaluate(`(async () => {
  const bytes = new Uint8Array(await (await fetch(document.querySelector('#download').href)).arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
})()`) as string, 'base64')
/** The two files of it. */
const savedOfDownload = async (frame: Frame) => {
  const { manifest, content } = await readSaved(new File([await downloadOf(frame)], 'changed.h5p'))
  return { h5p: manifest, content }
}
/** The changes h5p_edit's card puts in the page's address. */
const changesLink = (changes: object[], mark = '') => `${origin}/h5p/play/#package&changes=${Buffer.from(JSON.stringify(changes)).toString('base64url')}${mark ? `&mark=${mark}` : ''}`
/** Answers the store holds back, for an address marked `stall`: a fetch still on its way. */
const stalled: ServerResponse[] = []

let command: ChildProcess
let origin: string
let browser: Browser
/** A stand-in chat at localhost, a secure context and another site than 127.0.0.1, and the card from 127.0.0.1. */
let chat: Server
let CHAT: string
let CARD: string
/** The page the stand-in chat serves next. */
let chatPage = ''

const link = (source: object) => `${origin}/h5p/play/#source=${encodeURIComponent(JSON.stringify(source))}`
/** As the card writes it: the source in base64url, and the libraries the result named beside it. */
const cardLink = (source: object, libraries?: string) => `${origin}/h5p/play/#source=${Buffer.from(JSON.stringify(source)).toString('base64url')}${libraries ? `&libraries=${libraries}` : ''}`
/** A stand-in card that gives the picture the page asks for, and hears what it says. */
const givingCard = (address: string) => `<!doctype html><iframe src="${address}" style="width:800px;height:600px"></iframe><script>
  window.heard = []
  addEventListener('message', (event) => {
    if (event.data?.source !== 'h5p-play') return
    window.heard.push({ type: event.data.type, state: event.data.state })
    if (event.data.type !== 'needs-files') return
    const bytes = Uint8Array.from(atob('${PNG}'), (char) => char.charCodeAt(0))
    event.source.postMessage({ source: 'h5p-play-host', type: 'files', files: [new File([bytes], 'delta.png', { type: 'image/png' })] }, '*')
  })
  window.say = (libraries) => document.querySelector('iframe').contentWindow.postMessage({ source: 'h5p-play-host', type: 'libraries', libraries }, '*')
</script>`

/** Pages whose every request beyond this machine is answered here, never by its host, and listed: a
 * video's host is asked whether the video is there, and for its player's script. */
const hostsAnswered = async (): Promise<{ context: BrowserContext, hosts: string[] }> => {
  const context = await browser.newContext()
  const hosts: string[] = []
  await context.route((url) => /^https?:$/.test(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname), (route) => {
    const address = route.request().url()
    hosts.push(address)
    if (address.startsWith('https://www.youtube.com/oembed?')) return route.fulfill({ json: { type: 'video', provider_name: 'YouTube' }, headers: { 'access-control-allow-origin': '*' } })
    return route.fulfill({ status: 200, contentType: address === PLAYER_SCRIPT ? 'text/javascript' : 'text/plain', body: '' })
  })
  return { context, hosts }
}

beforeAll(async () => {
  command = spawn(process.execPath, [COMMAND, '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] })
  let written = ''
  origin = await new Promise<string>((found, failed) => {
    const read = (chunk: Buffer) => {
      written += chunk.toString()
      const at = /on (http:\/\/\S+)\/mcp/.exec(written)
      if (at) found(at[1]!)
    }
    command.stdout!.on('data', read)
    command.stderr!.on('data', read)
    command.once('exit', (code) => failed(new Error(`the command ended with ${code}: ${written}`)))
  })
  // Served, not routed: Chromium's local network check refuses a routed page's frame of 127.0.0.1.
  const card = (await readFile(resolve(import.meta.dirname, '../lib/card.html'), 'utf8')).replaceAll('__SITE__', origin).replaceAll('__BUILD__', origin)
  chat = createServer((req, res) => {
    const name = /^\/store\/([^?]+)/.exec(req.url ?? '')?.[1]
    if (!name) return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(req.url === '/card' ? card : chatPage)
    asked.push(req.url!)
    if (/[?&]stall/.test(req.url!)) return void stalled.push(res)
    res.writeHead(200, { 'access-control-allow-origin': '*', 'content-type': 'application/octet-stream' }).end(HELD[name])
  })
  await new Promise<void>((done) => chat.listen(0, '127.0.0.1', done))
  CHAT = `http://localhost:${(chat.address() as AddressInfo).port}/`
  CARD = `http://127.0.0.1:${(chat.address() as AddressInfo).port}/card`
  browser = await (verify as unknown as { launch: () => Promise<Browser> }).launch()
  // A package of the person's own, with a picture in it; the same as another site exports it, for an
  // earlier minor of its type, which a read moves to the pack's, and for a later one, which it refuses.
  const dir = await mkdtemp(join(tmpdir(), 'h5p-play-'))
  try {
    await writeFile(join(dir, 'photo.png'), HELD['photo.png']!)
    await buildPackage(PICTURE, join(dir, 'rivers.h5p'), { base: dir })
    HELD['rivers.h5p'] = await readFile(join(dir, 'rivers.h5p'))
    await buildPackage({ ...META, type: 'H5P.MultiChoice', title: 'One question', params: { question: '<p>Which is a lake?</p>', answers: [{ text: '<p>Baikal</p>', correct: true }, { text: '<p>Nile</p>' }] } }, join(dir, 'question.h5p'), { base: dir })
    HELD['question.h5p'] = await readFile(join(dir, 'question.h5p'))
    for (const [name, by] of [['older.h5p', -1], ['later.h5p', 1]] as const) {
      HELD[name] = await exportedAs(HELD['rivers.h5p'], (manifest) => {
        const main = manifest.preloadedDependencies.find((each: { machineName: string }) => each.machineName === 'H5P.Column')
        main.minorVersion = Number(main.minorVersion) + by
      })
    }
    // One that reads, as its two files are whole, and does not play, as no library is its main one.
    HELD['nowhere.h5p'] = await exportedAs(HELD['rivers.h5p'], (manifest) => {
      manifest.mainLibrary = 'H5P.Nowhere'
    })
    // One with a film on YouTube, built with no word from there.
    await buildPackage(FILM, join(dir, 'film.h5p'), { base: dir, fetch: async () => Response.json({ type: 'video' }) })
    HELD['film.h5p'] = await readFile(join(dir, 'film.h5p'))
    // One that plays only with the library it carries, and the same without it, which nothing has.
    HELD['own.h5p'] = await packageOf(OWN)
    HELD['lacking.h5p'] = await packageOf(Object.fromEntries(Object.entries(OWN).filter(([name]) => !name.startsWith('H5P.Own-1.0/'))))
    // Image Hotspots as 1.10 saved it: its step to 1.11 renames `color`, so a step runs in the page.
    await writeFile(join(dir, 'delta.png'), HELD['photo.png']!)
    const { color: _, ...rest } = HOTSPOTS.params
    await buildPackage({ ...HOTSPOTS, params: { ...rest, globalColor: '#123456' } }, join(dir, 'delta.h5p'), { base: dir })
    HELD['delta.h5p'] = await exportedAs(await readFile(join(dir, 'delta.h5p')), (manifest) => {
      manifest.preloadedDependencies.find((each: { machineName: string }) => each.machineName === 'H5P.ImageHotspots').minorVersion = 10
    }, (content) => {
      content.color = content.globalColor
      delete content.globalColor
    })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

afterAll(async () => {
  await browser?.close()
  command?.kill()
  chat?.close()
})

/** A stand-in card for a package: it says the chat takes messages, gives the address of the one named, or says none came, and hears the rest; a chat that would not take the text in its context, where readOk is false (for a list, each read in turn). */
const packageCard = (address: string, held: string | null, toldOk = true, readOk: boolean | boolean[] = true) => `<!doctype html><iframe src="${address}" style="width:800px;height:600px"></iframe><script>
  window.heard = []
  const reads = ${JSON.stringify([readOk].flat())}
  let said = false
  addEventListener('message', (event) => {
    if (event.data?.source !== 'h5p-play') return
    const { type, state, names, title, name, text, applied, total, failed, did, inPart, problems, notes, libraries, links, checked, stopped, otherFile } = event.data
    window.heard.push({ type, state, names, title, name, text, applied, total, failed, did, inPart, problems, notes, libraries, links, checked, stopped, otherFile })
    const tell = (message) => event.source.postMessage({ source: 'h5p-play-host', ...message }, '*')
    if (!said) { said = true; tell({ type: 'asks' }) }
    if (type === 'needs-package' || type === 'needs-files') tell(${held === null ? "{ type: 'no-package' }" : `{ type: 'package', link: location.origin + '/store/${held}', name: '${held}' }`})
    if (type === 'hand') tell({ type: 'handed', id: event.data.id, ok: true })
    if (type === 'read') tell({ type: 'read-told', ok: reads.length > 1 ? reads.shift() : reads[0] })
    if (type === 'findings') tell({ type: 'told', id: event.data.id, ok: ${toldOk} })
  })
</script>`
type Problem = { path: string, message: string }
type Heard = { type: string, state?: string, names?: string[], title?: string, name?: string, text?: string, applied?: number, total?: number, failed?: Problem[], did?: Problem[], inPart?: Problem[], problems?: Problem[], notes?: Problem[], libraries?: string[], links?: string[], checked?: boolean, stopped?: string, otherFile?: boolean }

describe('the play page, with a package of the person\'s own (h5p_edit)', () => {
  it('framed, fetches the package from the address its parent gives, plays it as it is, and gives the chat its two files at once, or on a press where the chat would not take them so', async () => {
    const page = await browser.newPage()
    asked.length = 0
    try {
      chatPage = packageCard(`${origin}/h5p/play/#package`, 'rivers.h5p')
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      expect(asked).toEqual(['/store/rivers.h5p'])
      await expect.poll(() => played.textContent('#title')).toBe('One picture')
      expect(await played.textContent('#meta')).toMatch(/^Column · \d+ kB$/)
      // The person's own file: no download of it, and no build page, which has no package.
      expect(await played.isHidden('#download')).toBe(true)
      expect(await played.isHidden('#edit')).toBe(true)
      expect(await played.isHidden('#rebuild')).toBe(true)
      // At once, for the chat's context: its two files as saved, which the changes name places in.
      const read = (await page.evaluate('window.heard') as Heard[]).find((message) => message.type === 'read')!
      expect(JSON.parse(read.text!)).toEqual(await savedOf('rivers.h5p'))
      expect({ title: read.title, name: read.name }).toEqual({ title: 'One picture', name: 'rivers.h5p' })
      // The chat took it: the person is told to say what to change, with no button to press by mistake.
      await expect.poll(() => played.textContent('#keep-label')).toBe('The chat has this activity\'s text: tell it what to change.')
      expect(await played.isHidden('#hand')).toBe(true)
      // Nothing was built: the package played is the person's.
      expect((await page.evaluate('window.heard') as Heard[]).some((message) => message.type === 'built')).toBe(false)
      // A chat that takes no word of a card's that way: the text goes on a press, as a message.
      chatPage = packageCard(`${origin}/h5p/play/#package`, 'rivers.h5p', true, false)
      await page.goto(CHAT)
      const refused = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await refused.waitForSelector('#hand:not([hidden])', { timeout: 90_000 })
      await refused.click('#hand')
      await page.waitForFunction('window.heard.some((message) => message.type === "hand")')
      const hand = (await page.evaluate('window.heard') as Heard[]).find((message) => message.type === 'hand')!
      expect(hand.text).toBe(read.text)
      // Asked from here: the page's policy lets no text be evaluated in it.
      await expect.poll(() => refused.textContent('#keep-label')).toBe('The chat has the activity. Tell it what to change: the changed one comes in its reply.')
      expect(await refused.isHidden('#hand')).toBe(true)
    } finally {
      await page.close()
    }
  })

  it('applies the changes in its address to the package, plays the changed file, and tells the chat what did not apply and what the check found', async () => {
    const page = await browser.newPage()
    asked.length = 0
    try {
      const changes = [
        { op: 'replace', path: 'h5p.title', old: 'One picture', new: 'A lake' },
        // At a place a model counted wrong: the one text that holds it is changed.
        { op: 'replace', path: 'content.content[3].content.params.alt', old: 'A dot', new: 'A lake at dawn' },
        { op: 'replace', path: 'content.content[0].content.params.alt', old: 'no such words', new: 'x' },
        { op: 'add', path: 'content.content[-]', value: { content: { library: 'H5P.MultiChoice 1.16', params: { question: '<p>Which is a lake?</p>', answers: [{ text: '<p>Baikal</p>', correct: true }, { text: '<p>Nile</p>' }] }, subContentId: 'b7f3a1c2-0000-4000-8000-000000000001' } } }
      ]
      chatPage = packageCard(changesLink(changes), 'rivers.h5p')
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.state === "ready") && window.heard.some((message) => message.type === "findings")', undefined, { timeout: 90_000 })
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      expect(asked).toEqual(['/store/rivers.h5p'])
      await expect.poll(() => played.textContent('#title')).toBe('A lake')
      const heard = await page.evaluate('window.heard') as Heard[]
      // No source is built: the person's own file, changed, plays; nothing of it is handed again.
      expect(heard.some((message) => message.type === 'built' || message.type === 'read')).toBe(false)
      const report = heard.find((message) => message.type === 'findings')!
      expect({ title: report.title, applied: report.applied, total: report.total, checked: report.checked }).toEqual({ title: 'A lake', applied: 3, total: 4, checked: true })
      expect(report.failed).toEqual([{ path: 'changes[2]', message: '"no such words" is in no text of the file' }])
      expect(report.did).toEqual([{ path: 'changes[1]', message: '"A dot" was not in content.content[3].content.params.alt: replaced in content.content[0].content.params.alt, the one text that holds it' }])
      // What the file had not: the library the added question needs, which the page plays it with.
      expect(report.libraries).toEqual(['H5P.MultiChoice 1.16'])
      expect(report.stopped).toBeUndefined()
      // The person sees how many, that the chat fixes the rest at their next message, and why a build with current libraries is needed.
      await expect.poll(() => played.textContent('#keep-label')).toMatch(/^1 change could not be made yet\.( The check found (a mistake|\d+ mistakes)\.)? Write "Fix (it|them)" in the chat\. It needs H5P\.MultiChoice 1\.16, which the file lacks: "With current libraries" makes one that holds it\.$/)
      expect(await played.getAttribute('#download', 'download')).toBe('rivers.h5p')
      expect(await played.isHidden('#hand')).toBe(true)
      await played.waitForSelector('#rebuild:not([hidden])')
    } finally {
      await page.close()
    }
  })

  it('offers the changed file built again with current libraries, and says what a site needs for it; one made for a later minor cannot be', async () => {
    for (const held of ['delta.h5p', 'later.h5p']) {
      const page = await browser.newPage()
      try {
        chatPage = packageCard(changesLink([{ op: 'set', path: 'h5p.title', value: 'Changed' }]), held, false)
        await page.goto(CHAT)
        const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
        await played.waitForSelector('#rebuild:not([hidden])', { timeout: 90_000 })
        // A chat that took no word of the card's: nothing to fix is said all the same.
        await expect.poll(() => played.textContent('#keep-label')).toBe('The change is in. The check found no new mistakes.')
        await played.click('#rebuild')
        if (held === 'delta.h5p') {
          // Image Hotspots 1.10's colour, moved by the library's own step, in the page, under its policy.
          await expect.poll(() => played.textContent('#keep-label'), { timeout: 60_000 }).toMatch(/^Built again with current libraries, \d+ kB: Download saves this one\. A site needs H5P core 1\.\d+ or newer to take it\.( Building it again left out or changed \d+ things? of the file\.)?$/)
          expect(await played.getAttribute('#download', 'download')).toBe('changed.h5p')
          const rebuilt = await savedOfDownload(played)
          expect(rebuilt.h5p.title).toBe('Changed')
          expect(rebuilt.content).toMatchObject({ globalColor: '#123456' })
          expect(rebuilt.content).not.toHaveProperty('color')
          // Neither file is lost: the press goes back to the one with the file's own libraries, and forth.
          expect(await played.textContent('#rebuild')).toBe('With its own libraries')
          await played.click('#rebuild')
          await expect.poll(() => played.getAttribute('#download', 'download')).toBe('delta.h5p')
          expect(await played.textContent('#keep-label')).toBe('Download saves the changed file with its own libraries, which a site that has them takes.')
          await played.click('#rebuild')
          await expect.poll(() => played.getAttribute('#download', 'download')).toBe('changed.h5p')
        } else {
          await expect.poll(() => played.textContent('#keep-label'), { timeout: 60_000 }).toMatch(/^It could not be built again: This package's content is made for other versions of its libraries than the library pack has: H5P\.Column 1\.\d+, where the pack has 1\.\d+/)
          expect(await played.getAttribute('#download', 'download')).toBe('later.h5p')
        }
      } finally {
        await page.close()
      }
    }
  })

  it('tells the chat where the changes in its address cannot be read, and plays the file as it came', async () => {
    const page = await browser.newPage()
    try {
      chatPage = packageCard(`${origin}/h5p/play/#package&changes=not-changes`, 'rivers.h5p')
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.state === "ready") && window.heard.some((message) => message.type === "findings")', undefined, { timeout: 90_000 })
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      const heard = await page.evaluate('window.heard') as Heard[]
      const report = heard.find((message) => message.type === 'findings')!
      expect({ applied: report.applied, total: report.total, stopped: report.stopped }).toEqual({ applied: 0, total: 0, stopped: 'The card could not read the changes from its address. It plays the file as it came.' })
      // Not given as a file to change from here: the chat's changes did not come.
      expect(heard.some((message) => message.type === 'read')).toBe(false)
      await expect.poll(() => played.textContent('#title')).toBe('One picture')
      await expect.poll(() => played.textContent('#keep-label')).toBe('No change was made. The card could not read the changes from its address. It plays the file as it came. Write "Fix it" in the chat.')
      expect(await played.isHidden('#hand')).toBe(true)
      expect(await played.isHidden('#rebuild')).toBe(true)
    } finally {
      await page.close()
    }
  })

  it('applies no change written for another file\'s text, as a list sent again on a download is, and those written for its own', async () => {
    const page = await browser.newPage()
    try {
      const retitle = [{ op: 'set', path: 'h5p.title', value: 'Changed' }]
      chatPage = packageCard(changesLink(retitle, '0a1b2c3d'), 'rivers.h5p')
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.state === "ready") && window.heard.some((message) => message.type === "findings")', undefined, { timeout: 90_000 })
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      const report = (await page.evaluate('window.heard') as Heard[]).find((message) => message.type === 'findings')!
      const stopped = 'The chat\'s changes were for a different file, or for an earlier copy of this one.'
      expect({ applied: report.applied, total: report.total, stopped: report.stopped, otherFile: report.otherFile }).toEqual({ applied: 0, total: 1, stopped, otherFile: true })
      // This file's text goes with it, so the chat writes its list anew, for this one's fingerprint.
      expect(typeof report.text).toBe('string')
      await expect.poll(() => played.textContent('#title')).toBe('One picture')
      await expect.poll(() => played.textContent('#keep-label')).toBe(`No change was made. ${stopped} Write "Fix it" in the chat.`)
      expect(await played.isHidden('#rebuild')).toBe(true)
      await page.close()
      // Written for this file's text: applied.
      const again = await browser.newPage()
      chatPage = packageCard(changesLink(retitle, markOf(report.text!)), 'rivers.h5p')
      await again.goto(CHAT)
      await again.waitForFunction('window.heard.some((message) => message.type === "findings")', undefined, { timeout: 90_000 })
      const changed = (await again.evaluate('window.heard') as Heard[]).find((message) => message.type === 'findings')!
      expect({ applied: changed.applied, stopped: changed.stopped, otherFile: changed.otherFile }).toEqual({ applied: 1, stopped: undefined, otherFile: undefined })
      await again.close()
    } finally {
      if (!page.isClosed()) await page.close()
    }
  })

  it('compares each file chosen anew: after one for another text that does not play, an unreadable one says only its own trouble', async () => {
    const page = await browser.newPage()
    try {
      chatPage = packageCard(changesLink([{ op: 'set', path: 'h5p.title', value: 'Changed' }], '0a1b2c3d'), 'nowhere.h5p')
      await page.goto(CHAT)
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await expect.poll(() => played.textContent('#ask-text'), { timeout: 90_000 }).toMatch(/^It does not play here: /)
      const findings = async () => (await page.evaluate('window.heard') as Heard[]).filter((message) => message.type === 'findings')
      expect((await findings()).map((report) => report.otherFile)).toEqual([true])
      await played.setInputFiles('#files', { name: 'notes.h5p', mimeType: 'application/zip', buffer: Buffer.from('not a zip at all') })
      await expect.poll(async () => (await findings()).length, { timeout: 30_000 }).toBe(2)
      const second = (await findings())[1]!
      expect(second.otherFile).toBeUndefined()
      expect(second.stopped).toMatch(/^The card could not read the file's h5p\.json and content\.json, so no change was applied: /)
    } finally {
      await page.close()
    }
  })

  it('keeps the press that tells the chat where no word reached it and the report has only what to say, as an address', async () => {
    const page = await browser.newPage()
    try {
      chatPage = packageCard(changesLink([{ op: 'set', path: 'h5p.title', value: 'See https://example.org/more' }]), 'rivers.h5p', false)
      await page.goto(CHAT)
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await expect.poll(() => played.textContent('#keep-label'), { timeout: 90_000 }).toBe('The change is in. The changes add a web address: https://example.org/more. The check found no new mistakes.')
      expect(await played.isVisible('#keep-ask')).toBe(true)
    } finally {
      await page.close()
    }
  })

  it('gives the card each text a change altered in part, for the chat, and tells the person how many, with the words to write or the press', async () => {
    // Five of a text's whole words each, as a translation's list has: "Check" is in "Check the answers…" too, which none names.
    const labels = [['Check', 'Comprobar'], ['Submit', 'Enviar'], ['Retry', 'Reintentar'], ['Show solution', 'Mostrar solución'], ['Show tip', 'Mostrar pista']].map(([old, into]) => ({ op: 'replace', old, new: into, all: true }))
    const failing = { op: 'replace', path: 'content.question', old: 'no such words', new: 'x' }
    const PART = ['content.UI.a11yCheck', 'content.UI.a11yRetry']
    for (const [changes, toldOk, label, press] of [
      // The chat was told: any message brings it the report, so the words to write are given.
      [labels, true, /^All changes are in\. (\d+) texts? may be only partly changed\. Write "Check (it|them)" in the chat\.$/, false],
      // No word reached it: the press tells it.
      [labels, false, /^All changes are in\. (\d+) texts? may be only partly changed\. The chat does not know yet\.$/, true],
      // With a change that failed, one message brings both.
      [[...labels, failing], true, /^1 change could not be made yet\. (\d+) texts? may be only partly changed\. Write "Fix them" in the chat\.$/, false]
    ] as const) {
      const page = await browser.newPage()
      try {
        chatPage = packageCard(changesLink([...changes]), 'question.h5p', toldOk)
        await page.goto(CHAT)
        const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
        await expect.poll(() => played.textContent('#keep-label'), { timeout: 90_000 }).toMatch(label)
        expect(await played.isVisible('#keep-ask')).toBe(press)
        const report = (await page.evaluate('window.heard') as Heard[]).find((message) => message.type === 'findings')!
        expect(report.failed).toHaveLength(changes.length - labels.length)
        // Each text of the type's own that holds one of the five words beside others, and no other.
        expect(report.inPart!.map(({ path }) => path)).toEqual(PART)
        expect(report.inPart).toContainEqual({ path: 'content.UI.a11yCheck', message: expect.stringMatching(/^is now "Comprobar the answers\..*", where changes\[0\] changed only "Check"$/) })
        expect(Number(label.exec((await played.textContent('#keep-label'))!)![1])).toBe(PART.length)
      } finally {
        await page.close()
      }
    }
    // In a tab, with no chat to write to: how many, and no more.
    const tab = await browser.newPage()
    try {
      await tab.goto(changesLink(labels))
      await tab.waitForSelector('main[data-state="asking"]')
      await tab.setInputFiles('#files', { name: 'question.h5p', mimeType: 'application/zip', buffer: Buffer.from(HELD['question.h5p']!) })
      await expect.poll(() => tab.textContent('#keep-label'), { timeout: 90_000 }).toBe(`All changes are in. ${PART.length} texts may be only partly changed.`)
    } finally {
      await tab.close()
    }
  })

  it('says a changed file that does not play, to the chat and the person, with its download kept and no file asked for again', async () => {
    const page = await browser.newPage()
    asked.length = 0
    try {
      chatPage = packageCard(changesLink([{ op: 'set', path: 'h5p.mainLibrary', value: 'H5P.Nowhere' }]), 'rivers.h5p')
      await page.goto(CHAT)
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await played.waitForSelector('main[data-state="error"]', { timeout: 90_000 })
      expect(await played.textContent('#error-title')).toBe('The changed activity does not play here')
      expect(await played.isHidden('#loader')).toBe(true)
      expect(await played.isVisible('#download')).toBe(true)
      await page.waitForFunction('window.heard.some((message) => message.type === "findings" && message.stopped)', undefined, { timeout: 30_000 })
      const report = (await page.evaluate('window.heard') as Heard[]).filter((message) => message.type === 'findings').at(-1)!
      expect(report.stopped).toMatch(/^The changed file does not play: /)
      expect((await page.evaluate('window.heard') as Heard[]).some((message) => message.state === 'asking')).toBe(false)
      expect(asked).toEqual(['/store/rivers.h5p'])
    } finally {
      await page.close()
    }
  })

  it('asks the person for the package where the chat gives none, and plays the one chosen; in a tab too, with no chat to hand it to', async () => {
    for (const framed of [true, false]) {
      const page = await browser.newPage()
      try {
        chatPage = packageCard(`${origin}/h5p/play/#package`, null)
        await page.goto(framed ? CHAT : `${origin}/h5p/play/#package`)
        const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
        await played.waitForSelector('main[data-state="asking"]')
        expect(await played.textContent('#ask-title')).toBe('Add your .h5p file')
        expect(await played.textContent('#ask-text')).toBe(`Choose the H5P activity to open. ${framed ? 'The file stays in your browser; its text, up to 60,000 characters, goes to your chat, which writes the changes.' : 'It stays in your browser.'}`)
        expect(await played.getAttribute('#files', 'accept')).toBe('.h5p')
        await played.setInputFiles('#files', { name: 'rivers.h5p', mimeType: 'application/zip', buffer: Buffer.from(HELD['rivers.h5p']!) })
        await played.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
        await expect.poll(() => played.textContent('#title')).toBe('One picture')
        // Framed, the chat took its text, so no button; in a tab, no chat to hand it to.
        if (framed) await expect.poll(() => played.textContent('#keep-label')).toBe('The chat has this activity\'s text: tell it what to change.')
        expect(await played.isVisible('#hand')).toBe(false)
      } finally {
        await page.close()
      }
    }
  })

  it('gives the chat a package made for an earlier minor, or a later one, as saved, which its changes apply to', async () => {
    for (const held of ['older.h5p', 'later.h5p']) {
      const page = await browser.newPage()
      try {
        chatPage = packageCard(`${origin}/h5p/play/#package`, held)
        await page.goto(CHAT)
        const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
        await expect.poll(() => played.textContent('#keep-label'), { timeout: 90_000 }).toBe('The chat has this activity\'s text: tell it what to change.')
        const read = (await page.evaluate('window.heard') as Heard[]).find((message) => message.type === 'read')!
        expect(JSON.parse(read.text!)).toEqual(await savedOf(held))
        // Its changes, written against that text, apply to the file as it came, which then plays.
        chatPage = packageCard(changesLink([{ op: 'set', path: 'h5p.title', value: 'Changed' }]), held)
        await page.goto(CHAT)
        await page.waitForFunction('window.heard.some((message) => message.type === "findings")', undefined, { timeout: 90_000 })
        const report = (await page.evaluate('window.heard') as Heard[]).find((message) => message.type === 'findings')!
        expect({ applied: report.applied, total: report.total, failed: report.failed, stopped: report.stopped }).toEqual({ applied: 1, total: 1, failed: [], stopped: undefined })
        // With the file's text as it was given, which the report takes the place of in the chat's context.
        expect(JSON.parse(report.text!)).toEqual(await savedOf(held))
        const changed = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
        expect((await savedOfDownload(changed)).h5p.title).toBe('Changed')
      } finally {
        await page.close()
      }
    }
  })

  it('says a file that is no package is none, and another may be chosen', async () => {
    const tab = await browser.newPage()
    try {
      await tab.goto(`${origin}/h5p/play/#package`)
      await tab.waitForSelector('main[data-state="asking"]')
      await tab.setInputFiles('#files', { name: 'notes.h5p', mimeType: 'application/zip', buffer: Buffer.from('not a zip at all') })
      await expect.poll(() => tab.textContent('#ask-text'), { timeout: 30_000 }).toBe('It does not play here: notes.h5p is not a zip, as a .h5p is. Choose the H5P activity to open. It stays in your browser.')
      expect(await tab.getAttribute('main', 'data-state')).toBe('asking')
      await tab.setInputFiles('#files', { name: 'rivers.h5p', mimeType: 'application/zip', buffer: Buffer.from(HELD['rivers.h5p']!) })
      await tab.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      await expect.poll(() => tab.textContent('#title')).toBe('One picture')
    } finally {
      await tab.close()
    }
  })

  it('hears for each package chosen whether the chat took its text, so one that did not play leaves its answer behind', async () => {
    const page = await browser.newPage()
    try {
      // The chat took the text of one that does not play, and not of the one chosen next: that one has the button.
      chatPage = packageCard(`${origin}/h5p/play/#package`, 'nowhere.h5p', true, [true, false])
      await page.goto(CHAT)
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await expect.poll(() => played.textContent('#ask-text'), { timeout: 90_000 }).toMatch(/^It does not play here: /)
      await played.setInputFiles('#files', { name: 'rivers.h5p', mimeType: 'application/zip', buffer: Buffer.from(HELD['rivers.h5p']!) })
      await played.waitForSelector('#hand:not([hidden])', { timeout: 90_000 })
      expect((await page.evaluate('window.heard') as Heard[]).filter((message) => message.type === 'read').map((message) => message.name)).toEqual(['nowhere.h5p', 'rivers.h5p'])
    } finally {
      await page.close()
    }
  })

  it('runs a package\'s own scripts in a tab alone, on the person\'s press: a chat\'s reply sends the person there, saying why', async () => {
    const page = await browser.newPage()
    const tab = await browser.newPage()
    try {
      chatPage = packageCard(`${origin}/h5p/play/#package`, 'own.h5p')
      await page.goto(CHAT)
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await played.waitForSelector('main[data-state="elsewhere"]', { timeout: 90_000 })
      // The file's trouble, said as it is: not the browser's, and nothing of cookies.
      expect(await played.textContent('#elsewhere-title')).toBe('Open it in a new tab')
      expect(await played.textContent('#elsewhere-text')).toBe('This file plays only with its own scripts, and none of a file’s own run inside a chat’s reply. In a tab of its own, choose the file again: the tab asks before it runs them.')
      expect(await played.isVisible('#own')).toBe(false)
      const address = await played.inputValue('#elsewhere-address')
      expect(address).toBe(`${origin}/h5p/play/#package`)
      // The tab asks, with what the scripts could do, and nothing of the file's has run.
      await tab.goto(address)
      await tab.waitForSelector('main[data-state="asking"]')
      await tab.setInputFiles('#files', { name: 'own.h5p', mimeType: 'application/zip', buffer: Buffer.from(HELD['own.h5p']!) })
      await tab.waitForSelector('main[data-state="own"]', { timeout: 90_000 })
      expect(await tab.textContent('#own-text')).toBe('It needs H5P.Own 1.0, which this page does not have: the file brings its own copy. Those scripts would run on this site and could read or change what other activities left here in this browser. Open it only if you trust where the file came from.')
      expect(await tab.textContent('#status')).toMatch(/^This file plays only with its own scripts\. It needs H5P\.Own 1\.0/)
      const drawn = async () => (await Promise.all(tab.frames().map((frame) => frame.evaluate('document.body ? document.body.innerText : ""').catch(() => '')))).join('\n')
      expect(await drawn()).not.toContain('Own scripts ran')
      expect(await tab.evaluate('document.querySelector("#player").trusted')).toBe(false)
      // On the press it plays, its own script drawing it.
      await tab.click('#own-open')
      await tab.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      await expect.poll(drawn, { timeout: 30_000 }).toContain('Own scripts ran: hello')
      expect(await tab.evaluate('document.querySelector("#player").trusted')).toBe(true)
    } finally {
      await page.close()
      await tab.close()
    }
  })

  it('asks before a package of the person\'s own plays video from its host, and asks the host nothing before their press', async () => {
    const { context, hosts } = await hostsAnswered()
    const tab = await context.newPage()
    try {
      await tab.goto(`${origin}/h5p/play/#package`)
      await tab.waitForSelector('main[data-state="asking"]')
      await tab.setInputFiles('#files', { name: 'film.h5p', mimeType: 'application/zip', buffer: Buffer.from(HELD['film.h5p']!) })
      await tab.waitForSelector('main[data-state="outside"]', { timeout: 90_000 })
      expect(await tab.textContent('#outside-title')).toBe('This activity plays video from YouTube')
      expect(await tab.textContent('#outside-text')).toBe(BEFORE_HOST)
      expect(await tab.isHidden('#player-box')).toBe(true)
      await tab.waitForTimeout(500)
      expect(hosts).toEqual([])
      await tab.click('#outside-load')
      await tab.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      await expect.poll(() => hosts.some((address) => address === PLAYER_SCRIPT), { timeout: 30_000 }).toBe(true)
    } finally {
      await context.close()
    }
  })

  it('says a library that neither the file nor the pack has as the file\'s trouble, in a chat\'s reply too, and asks for another', async () => {
    const page = await browser.newPage()
    try {
      chatPage = packageCard(`${origin}/h5p/play/#package`, 'lacking.h5p')
      await page.goto(CHAT)
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await expect.poll(() => played.textContent('#ask-text'), { timeout: 90_000 }).toMatch(/^It does not play here: .*H5P\.Own-1\.0/)
      expect(await played.getAttribute('main', 'data-state')).toBe('asking')
    } finally {
      await page.close()
    }
  })

  it('tells the chat that a changed file plays only with its own scripts, and sends the person to a tab that makes the changes again', async () => {
    const page = await browser.newPage()
    const tab = await browser.newPage()
    const other = await browser.newPage()
    try {
      const link = changesLink([{ op: 'set', path: 'h5p.title', value: 'Changed' }], markOf(JSON.stringify(await savedOf('own.h5p'))))
      chatPage = packageCard(link, 'own.h5p')
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.type === "findings" && message.stopped)', undefined, { timeout: 90_000 })
      const report = (await page.evaluate('window.heard') as Heard[]).filter((message) => message.type === 'findings').at(-1)!
      expect({ applied: report.applied, total: report.total, stopped: report.stopped }).toEqual({ applied: 1, total: 1, stopped: 'The changed file does not play: it plays only with its own scripts, which a chat’s card does not run. Downloaded, it opens in a tab of the play page, which asks the person before it runs them.' })
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await played.waitForSelector('main[data-state="elsewhere"]')
      expect(await played.textContent('#elsewhere-text')).toBe('The changed file plays only with its own scripts, and none of a file’s own run inside a chat’s reply. In a tab of its own, choose your file again: the tab makes the same changes, and asks before it runs the scripts.')
      expect(await played.isVisible('#download')).toBe(true)
      const changed = await downloadOf(played)
      // The tab's link carries the changes and their fingerprint: the file as it came is changed there again.
      const address = await played.inputValue('#elsewhere-address')
      expect(address).toBe(link)
      const choose = async (on: typeof tab, buffer: Buffer) => {
        await on.waitForSelector('main[data-state="asking"]')
        await on.setInputFiles('#files', { name: 'own.h5p', mimeType: 'application/zip', buffer })
        await on.waitForSelector('main[data-state="own"]', { timeout: 90_000 })
      }
      await tab.goto(address)
      await choose(tab, Buffer.from(HELD['own.h5p']!))
      await expect.poll(() => tab.textContent('#keep-label'), { timeout: 30_000 }).toBe('The change is in.')
      expect((await savedOfDownload(tab.mainFrame())).h5p.title).toBe('Changed')
      await tab.click('#own-open')
      await tab.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      expect(await tab.textContent('#title')).toBe('Changed')
      // The tab drawn again: the file is the one this browser kept for that fingerprint, changed again with no question (#454).
      await tab.reload()
      await tab.waitForSelector('main[data-state="own"]', { timeout: 90_000 })
      await expect.poll(() => tab.textContent('#keep-label'), { timeout: 30_000 }).toBe('The change is in.')
      // The card's download, which holds them, is changed no second time: it is asked about as it came, in a browser that kept no file.
      await other.goto(address)
      await choose(other, changed)
      await expect.poll(() => other.textContent('#keep-label'), { timeout: 30_000 }).toBe('No change was made. The chat\'s changes were for a different file, or for an earlier copy of this one.')
      expect(await other.textContent('#title')).toBe('Changed')
    } finally {
      await page.close()
      await tab.close()
      await other.close()
    }
  })

  it('carries no changes to a tab without their fingerprint, where a download would be changed twice, and carries them where the browser keeps the player from starting', async () => {
    const retitle = [{ op: 'set', path: 'h5p.title', value: 'Changed' }]
    let page = await browser.newPage()
    try {
      chatPage = packageCard(changesLink(retitle), 'own.h5p')
      await page.goto(CHAT)
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await played.waitForSelector('main[data-state="elsewhere"]', { timeout: 90_000 })
      expect(await played.textContent('#elsewhere-text')).toBe('The changed file plays only with its own scripts, and none of a file’s own run inside a chat’s reply. Download it, then choose it in a tab of its own: the tab asks before it runs them.')
      expect(await played.inputValue('#elsewhere-address')).toBe(`${origin}/h5p/play/#package`)
      expect((await savedOfDownload(played)).h5p.title).toBe('Changed')
    } finally {
      await page.close()
    }
    page = await browser.newPage()
    try {
      // A browser that gives no Service Worker: no file is read in the reply, and the tab makes the changes.
      await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'serviceWorker', { get() { throw new Error('none') } }))
      const link = changesLink(retitle, '0a1b2c3d')
      chatPage = packageCard(link, 'own.h5p')
      await page.goto(CHAT)
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await played.waitForSelector('main[data-state="elsewhere"]', { timeout: 90_000 })
      expect(await played.inputValue('#elsewhere-address')).toBe(link)
    } finally {
      await page.close()
    }
  })
})

describe('the play page', () => {
  it('is served with its files, and nothing outside its folder', async () => {
    const bare = await fetch(`${origin}/h5p/play?theme=dark`, { redirect: 'manual' })
    expect(bare.status).toBe(301)
    expect(bare.headers.get('location')).toBe('/h5p/play/?theme=dark')
    const page = await fetch(`${origin}/h5p/play/`)
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(page.headers.get('cache-control')).toBe('no-cache')
    const html = await page.text()
    expect(html).toContain('<title>Play an H5P activity</title>')
    expect(html).toMatch(/script-src 'self' 'sha256-[\w+/=]+'/)
    const notice = await fetch(`${origin}/h5p/NOTICE.txt`)
    expect(await notice.text()).toContain('GPL-3.0-only')
    // The host's word to the pages: the package's own names nothing.
    expect(await (await fetch(`${origin}/h5p/host.json`)).json()).toEqual({})
    for (const away of ['%2e%2e/%2e%2e/package.json', '..%2F..%2Fpackage.json', 'missing.js']) {
      expect((await fetch(`${origin}/h5p/play/${away}`)).status).toBe(404)
    }
  })

  it('keeps the choice to always load a video\'s host in the browser alone, where the person ticks it, and drops it at "Ask me again"', async () => {
    const { context, hosts } = await hostsAnswered()
    const page = await context.newPage()
    const built = await context.newPage()
    const kept = (): Promise<string | null> => page.evaluate(() => (globalThis as unknown as { localStorage: { getItem: (key: string) => string | null } }).localStorage.getItem('video-hosts'))
    try {
      await page.goto(link(FILM))
      await page.waitForSelector('main[data-state="outside"]', { timeout: 90_000 })
      expect(await page.textContent('#outside-always-text')).toBe('Always load videos from YouTube in this browser')
      expect(await page.isChecked('#outside-always')).toBe(false)
      // A press with no tick holds for this page alone: nothing is kept, and the page opened again asks again.
      await page.click('#outside-load')
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      expect(await page.isHidden('#kept')).toBe(true)
      expect(await kept()).toBeNull()
      await page.reload()
      await page.waitForSelector('main[data-state="outside"]', { timeout: 90_000 })
      expect(await page.isChecked('#outside-always')).toBe(false)
      // With the tick the browser keeps the host's name, and nothing else.
      await page.check('#outside-always')
      await page.click('#outside-load')
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      expect(await kept()).toBe('["YouTube"]')
      expect(await page.textContent('#kept-text')).toBe('Videos from YouTube load without asking in this browser.')
      // Opened again, the activity plays with no question, and says under it why.
      hosts.length = 0
      await page.reload()
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      await expect.poll(() => hosts.some((address) => address === PLAYER_SCRIPT), { timeout: 30_000 }).toBe(true)
      expect(await page.isVisible('#kept')).toBe(true)
      // The build page builds at once too, and notes the choice.
      await built.goto(`${origin}/h5p/build/#source=${encodeURIComponent(JSON.stringify(FILM))}`)
      await built.waitForSelector('#status[data-state="ready"]', { timeout: 90_000 })
      expect(await built.textContent('#notes')).toContain('YouTube loads without asking in this browser, as you chose on the play page.')
      // "Ask me again" drops the choice: this video plays on, and the next visit asks before any host is asked.
      await page.click('#kept-ask')
      expect(await page.textContent('#kept-text')).toBe('You will be asked before the next video from YouTube loads.')
      expect(await page.isHidden('#kept-ask')).toBe(true)
      expect(await kept()).toBeNull()
      expect(await page.getAttribute('main', 'data-state')).toBe('ready')
      await built.close()
      hosts.length = 0
      await page.reload()
      await page.waitForSelector('main[data-state="outside"]', { timeout: 90_000 })
      await page.waitForTimeout(500)
      expect(hosts).toEqual([])
    } finally {
      await context.close()
    }
  })

  it('reads the kept choice as the browser keeps it when an activity starts: one dropped in another tab is asked for again', async () => {
    const { context, hosts } = await hostsAnswered()
    const tab = await context.newPage()
    const other = await context.newPage()
    const keep = (value: string | null): Promise<void> => other.evaluate((kept) => {
      const { localStorage } = globalThis as unknown as { localStorage: { setItem: (key: string, value: string) => void, removeItem: (key: string) => void } }
      if (kept === null) localStorage.removeItem('video-hosts')
      else localStorage.setItem('video-hosts', kept)
    }, value)
    try {
      await other.goto(`${origin}/h5p/play/#package`)
      await keep('["YouTube"]')
      // Opened while the choice is kept, and waiting for a file when it is dropped elsewhere.
      await tab.goto(`${origin}/h5p/play/#package`)
      await tab.waitForSelector('main[data-state="asking"]')
      await keep(null)
      await tab.setInputFiles('#files', { name: 'film.h5p', mimeType: 'application/zip', buffer: Buffer.from(HELD['film.h5p']!) })
      await tab.waitForSelector('main[data-state="outside"]', { timeout: 90_000 })
      await tab.waitForTimeout(500)
      expect(hosts).toEqual([])
    } finally {
      await context.close()
    }
  })

  it('offers no choice to keep where the browser gives the page no storage, and asks as before', async () => {
    const { context } = await hostsAnswered()
    // The page alone: the player in its frame keeps what it needs to start.
    await context.addInitScript(() => {
      const page = globalThis as unknown as { parent: unknown }
      if (page.parent === page) Object.defineProperty(page, 'localStorage', { get: () => { throw new Error('The browser gives this page no storage') } })
    })
    const page = await context.newPage()
    try {
      await page.goto(link(FILM))
      await page.waitForSelector('main[data-state="outside"]', { timeout: 90_000 })
      expect(await page.isHidden('#outside-always-box')).toBe(true)
      await page.click('#outside-load')
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      expect(await page.isHidden('#kept')).toBe(true)
    } finally {
      await context.close()
    }
  })

  it('builds and plays the source in its link', async () => {
    const page = await browser.newPage()
    try {
      await page.goto(link(QUIZ))
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      expect(await page.textContent('#title')).toBe('Boiling point')
      expect(await page.getAttribute('#download', 'href')).toMatch(/^blob:/)
      // The build page beside this one, with the same source.
      expect(await page.$eval('#edit', (edit) => (edit as unknown as { href: string }).href)).toBe(`${origin}/h5p/build/${new URL(link(QUIZ)).hash}`)
      expect(page.frames().length).toBeGreaterThan(1)
      // No host named a feedback page: no link.
      expect(await page.isHidden('#feedback')).toBe(true)
    } finally {
      await page.close()
    }
  })

  it('asks before a frame on a video\'s host as well, its address read as H5P.IFrameEmbed reads it', async () => {
    const { context, hosts } = await hostsAnswered()
    const page = await context.newPage()
    try {
      await page.goto(link(FRAME))
      await page.waitForSelector('main[data-state="outside"]', { timeout: 90_000 })
      expect(await page.textContent('#outside-title')).toBe('This activity plays video from YouTube')
      expect(await page.isHidden('#player-box')).toBe(true)
      await page.waitForTimeout(500)
      expect(hosts).toEqual([])
      await page.click('#outside-load')
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      await expect.poll(() => hosts.some((address) => address === FRAMED), { timeout: 30_000 }).toBe(true)
    } finally {
      await context.close()
    }
  })

  it('asks before a video\'s host is asked anything: the build and the player wait for the press, and a tab that only saves asks no host', async () => {
    const { context, hosts } = await hostsAnswered()
    const page = await context.newPage()
    const tab = await context.newPage()
    try {
      await page.goto(link(FILM))
      await page.waitForSelector('main[data-state="outside"]', { timeout: 90_000 })
      expect(await page.textContent('#outside-title')).toBe('This activity plays video from YouTube')
      expect(await page.textContent('#outside-text')).toBe(BEFORE_HOST)
      expect(await page.textContent('#status')).toBe(`This activity plays video from YouTube. ${BEFORE_HOST} Nothing is loaded from there before you press “Load the video”.`)
      // Nothing is built, so no host was asked whether the video is there, and no player is drawn.
      expect(await page.isHidden('#download')).toBe(true)
      expect(await page.isHidden('#player-box')).toBe(true)
      await page.waitForTimeout(500)
      expect(hosts).toEqual([])
      // On the press the build asks the host, and the player loads the host's own.
      await page.click('#outside-load')
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      expect(hosts.some((address) => address.startsWith('https://www.youtube.com/oembed?'))).toBe(true)
      await expect.poll(() => hosts.some((address) => address === PLAYER_SCRIPT), { timeout: 30_000 }).toBe(true)
      // A tab that only saves builds without the host's word and asks nobody; to play it there, the person is asked.
      hosts.length = 0
      await tab.goto(`${cardLink(FILM)}&save=1`)
      await tab.waitForSelector('main[data-state="saved"]', { timeout: 90_000 })
      await tab.click('#saved-stay')
      expect(hosts).toEqual([])
      await tab.click('#saved-play')
      await tab.waitForSelector('main[data-state="outside"]')
      expect(hosts).toEqual([])
      await tab.click('#outside-load')
      await tab.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      await expect.poll(() => hosts.some((address) => address === PLAYER_SCRIPT), { timeout: 30_000 }).toBe(true)
    } finally {
      await context.close()
    }
  })

  it('saves the activity without its libraries where the person ticks so, under a name of its own, and with them again once unticked', async () => {
    const page = await browser.newPage()
    try {
      await page.goto(link(QUIZ))
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      const saved = async () => {
        const [file] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
        const bytes = await readFile(await file.path())
        return { name: file.suggestedFilename(), size: bytes.length, ...await readSaved(new File([bytes], file.suggestedFilename())) }
      }
      // Offered with Download, unticked: the package as built, with its libraries.
      expect(await page.isChecked('#bare')).toBe(false)
      expect(await page.textContent('#bare-box')).toBe('Without libraries: a much smaller file, for a site that already has this content type')
      const whole = await saved()
      expect(whole.name).toBe('boiling-point.h5p')
      expect(whole.names.some((name) => name.startsWith('H5P.TrueFalse-'))).toBe(true)
      // Ticked: its two files alone, the same, under a name that tells the two apart, and its size said.
      await page.check('#bare')
      await expect.poll(() => page.textContent('#meta')).toBe('True False · 1 kB without libraries')
      await expect.poll(() => page.textContent('[data-status="page"]')).toBe('Download saves the activity without its libraries, 1 kB.')
      const bare = await saved()
      expect(bare.name).toBe('boiling-point-without-libraries.h5p')
      expect(bare.names).toEqual(['h5p.json', 'content/content.json'])
      expect([bare.manifest, bare.content]).toEqual([whole.manifest, whole.content])
      expect(bare.size).toBeLessThan(whole.size / 100)
      // Unticked: the package as built again, and its size.
      await page.uncheck('#bare')
      await expect.poll(() => page.textContent('#meta')).toMatch(/^True False · \d+ kB$/)
      await expect.poll(() => page.textContent('[data-status="page"]')).toMatch(/^Download saves the activity with its libraries, \d+ kB\.$/)
      expect(await saved()).toEqual(whole)
      // A package of the person's own, changed or not, is saved as it came: no such choice beside it.
      chatPage = packageCard(`${origin}/h5p/play/#package`, 'rivers.h5p')
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
      expect(await page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!.isHidden('#bare-box')).toBe(true)
    } finally {
      await page.close()
    }
  })

  it('framed, hands a chat that saves files the one without its libraries, and has a chat that only opens tabs open one that saves it', async () => {
    const page = await browser.newPage()
    const tab = await browser.newPage()
    try {
      const card = (says: string) => `<!doctype html><iframe src="${link(QUIZ)}" style="width:800px;height:600px"></iframe><script>
          window.heard = []
          addEventListener('message', (event) => {
            if (event.data?.source !== 'h5p-play') return
            const { type, state, id, file, href } = event.data
            window.heard.push({ type, state, name: file?.name, size: file?.size, href })
            const tell = (message) => event.source.postMessage({ source: 'h5p-play-host', ...message }, '*')
            if (state === 'ready') tell(${says})
            if (type === 'save') tell({ type: 'saved', id, ok: true })
          })
        </script>`
      type Heard = { type: string, name?: string, size?: number, href?: string }
      const framed = async (says: string) => {
        chatPage = card(says)
        await page.goto(CHAT)
        await page.waitForFunction('window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
        return page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      }
      // A chat that saves files is handed the one the tick names, and says how that went.
      const saves = await framed('{ type: "saves", max: 8388608 }')
      await saves.check('#bare')
      await expect.poll(() => saves.textContent('#meta')).toBe('True False · 1 kB without libraries')
      await saves.click('#download')
      await page.waitForFunction('window.heard.some((message) => message.type === "save")')
      const handed = (await page.evaluate('window.heard') as Heard[]).find((message) => message.type === 'save')!
      expect(handed.name).toBe('boiling-point-without-libraries.h5p')
      expect(handed.size).toBeLessThan(5000)
      await expect.poll(() => saves.textContent('#keep-label')).toBe('Saved. Look in your downloads.')
      // A chat that only opens tabs: the tab's link says which one to save, and the tab saves that one.
      const opens = await framed('{ type: "opens" }')
      await opens.check('#bare')
      await expect.poll(() => opens.textContent('#meta')).toBe('True False · 1 kB without libraries')
      await opens.click('#download')
      await page.waitForFunction('window.heard.some((message) => message.type === "open")')
      const { href } = (await page.evaluate('window.heard') as Heard[]).find((message) => message.type === 'open')!
      expect(href).toMatch(/&save=1&bare=1$/)
      const [file] = await Promise.all([tab.waitForEvent('download'), tab.goto(href!)])
      expect(file.suggestedFilename()).toBe('boiling-point-without-libraries.h5p')
      expect((await readSaved(new File([await readFile(await file.path())], 'saved.h5p'))).names).toEqual(['h5p.json', 'content/content.json'])
      await tab.waitForSelector('main[data-state="saved"]')
      expect(await tab.textContent('#saved-text')).toMatch(/^boiling-point-without-libraries\.h5p, 1 kB, is in your downloads\./)
      // The choice came with the link, and is out of the address; kept open, the tab plays the activity.
      expect(await tab.isChecked('#bare')).toBe(true)
      expect(tab.url()).not.toMatch(/save=|bare=/)
      await tab.click('#saved-stay')
      await tab.click('#saved-play')
      await tab.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      // Without the tick the link asks for the package as built.
      await opens.uncheck('#bare')
      await opens.click('#download')
      await page.waitForFunction('window.heard.filter((message) => message.type === "open").length === 2')
      expect((await page.evaluate('window.heard') as Heard[]).filter((message) => message.type === 'open')[1]!.href).toMatch(/&save=1$/)
    } finally {
      await tab.close()
      await page.close()
    }
  })

  it('framed, builds the one without its libraries with a video the chat holds in it, where the tick was set before Download', async () => {
    const page = await browser.newPage()
    try {
      chatPage = `<!doctype html><iframe src="${link(VIDEO)}" style="width:800px;height:600px"></iframe><script>
          window.heard = []
          addEventListener('message', (event) => {
            if (event.data?.source !== 'h5p-play') return
            window.heard.push({ type: event.data.type, state: event.data.state, size: event.data.file?.size })
            if (event.data.type !== 'needs-files' && event.data.type !== 'needs-bytes') return
            event.source.postMessage({ source: 'h5p-play-host', type: 'links', links: { 'clip.mp4': location.origin + '/store/clip.mp4' }, types: { 'clip.mp4': 'video/mp4' } }, '*')
          })
        </script>`
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      // A preview has no package yet: the tick is in the link a tab would save by, and in the build Download starts.
      await played.check('#bare')
      await expect.poll(() => played.getAttribute('#download', 'href')).toMatch(/&save=1&bare=1$/)
      await played.click('#download')
      await page.waitForFunction('window.heard.some((message) => message.type === "built")', undefined, { timeout: 90_000 })
      await expect.poll(() => played.getAttribute('#download', 'download')).toBe('one-clip-without-libraries.h5p')
      const kept = await downloadOf(played)
      expect((await readSaved(new File([kept], 'kept.h5p'))).names).toEqual(['h5p.json', 'content/content.json', 'content/videos/clip.mp4'])
      expect(kept.length).toBeGreaterThan(HELD['clip.mp4']!.length)
      // The chat is told of the package as built, which holds its libraries too.
      const built = (await page.evaluate('window.heard') as { type: string, size?: number }[]).find((message) => message.type === 'built')!
      expect(built.size).toBeGreaterThan(kept.length + 100_000)
    } finally {
      await page.close()
    }
  })

  it('framed, weighs the one without its libraries by all it will hold, and opens a tab for it only where the chat could not save it', async () => {
    const page = await browser.newPage()
    try {
      const clip = HELD['clip.mp4']!.length
      type Heard = { type: string, name?: string, size?: number, href?: string }
      const heard = async () => await page.evaluate('window.heard') as Heard[]
      const framed = async (max: number) => {
        chatPage = `<!doctype html><iframe src="${link(VIDEO)}" style="width:800px;height:600px"></iframe><script>
            window.heard = []
            addEventListener('message', (event) => {
              if (event.data?.source !== 'h5p-play') return
              const { type, state, id, file, href } = event.data
              window.heard.push({ type, state, name: file?.name, size: file?.size, href })
              const tell = (message) => event.source.postMessage({ source: 'h5p-play-host', ...message }, '*')
              if (state === 'ready') { tell({ type: 'saves', max: ${max} }); tell({ type: 'opens' }) }
              if (type === 'save') tell({ type: 'saved', id, ok: true })
              // The size comes with the first address alone: with a later one it would be an earlier card's report.
              const links = { type: 'links', links: { 'clip.mp4': location.origin + '/store/clip.mp4' }, types: { 'clip.mp4': 'video/mp4' } }
              if (type === 'needs-files') tell({ ...links, sizes: { 'clip.mp4': ${clip} } })
              if (type === 'needs-bytes') tell(links)
            })
          </script>`
        await page.goto(CHAT)
        await page.waitForFunction('window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
        return page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      }
      // The chat saves the video's weight and a little: the manifest and the content go over it, so
      // a tab saves the file, and nothing is fetched here for a save that could not be made.
      const tight = await framed(clip + 300)
      await tight.check('#bare')
      await tight.click('#download')
      await page.waitForFunction('window.heard.some((message) => message.type === "open")')
      expect((await heard()).find((message) => message.type === 'open')!.href).toMatch(/&save=1&bare=1$/)
      expect(await tight.textContent('#keep-label')).toMatch(/^This \.h5p is about \d+ kB, more than the chat saves\. A new tab gets your video and saves it there\.$/)
      expect((await heard()).some((message) => message.type === 'needs-bytes' || message.type === 'built')).toBe(false)
      // The chat saves more than that, and less than the package with its libraries: a tab for that
      // one, and with the tick the file is built here and handed to the chat.
      const roomy = await framed(clip + 50_000)
      await roomy.click('#download')
      await page.waitForFunction('window.heard.some((message) => message.type === "open")')
      expect((await heard()).find((message) => message.type === 'open')!.href).toMatch(/&save=1$/)
      await roomy.check('#bare')
      await roomy.click('#download')
      await page.waitForFunction('window.heard.some((message) => message.type === "save")', undefined, { timeout: 90_000 })
      const handed = (await heard()).find((message) => message.type === 'save')!
      expect(handed.name).toBe('one-clip-without-libraries.h5p')
      expect(handed.size).toBeGreaterThan(clip + 300)
      expect(handed.size).toBeLessThan(clip + 50_000)
      expect((await heard()).filter((message) => message.type === 'open')).toHaveLength(1)
    } finally {
      await page.close()
    }
  })

  it('links the feedback page its host names beside it, and none on another site', async () => {
    for (const [named, linked] of [['/feedback/', `${origin}/feedback/`], ['../feedback/?from=play', `${origin}/feedback/?from=play`], ['https://forms.example/1', null], ['javascript:alert(1)', null], [' ', null], [7, null]] as const) {
      const page = await browser.newPage()
      try {
        const asked = page.waitForResponse(`${origin}/h5p/host.json`)
        await page.route(`${origin}/h5p/host.json`, (route) => route.fulfill({ json: { feedback: named } }))
        await page.goto(link(QUIZ))
        await asked
        if (linked === null) {
          await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
          expect(await page.isHidden('#feedback'), String(named)).toBe(true)
          continue
        }
        await page.waitForSelector('#feedback:not([hidden])')
        expect(await page.$eval('#feedback', (feedback) => (feedback as unknown as { href: string }).href)).toBe(linked)
        expect(await page.getAttribute('#feedback', 'target')).toBe('_blank')
      } finally {
        await page.close()
      }
    }
  })

  it('asks after Download whether the activity worked, where its host names an address for the answer, and sends one press there', async () => {
    const more = '/feedback/more/?rating=worked&from=play'
    for (const { named, answer, pressed, said, linked, label } of [
      // The host's word that it has the answer, with its page for more: the link leads there after.
      { named: '/feedback/send', answer: { status: 200, json: { more } }, pressed: 'worked', said: 'Thank you.', linked: more, label: 'Tell us more' },
      // An answer taken with no page named, or one of another site's: the feedback page stays the link.
      { named: '../feedback/send', answer: { status: 204, body: '' }, pressed: 'failed', said: 'Thank you.', linked: '/feedback/?from=play', label: 'Feedback' },
      { named: '/feedback/send', answer: { status: 200, json: { more: 'https://forms.example/more' } }, pressed: 'worked', said: 'Thank you.', linked: '/feedback/?from=play', label: 'Feedback' },
      // Refused, or sent on to a page as a form of a browser's is: not taken, and said so.
      { named: '/feedback/send', answer: { status: 429, body: 'Not now' }, pressed: 'worked', said: 'Your answer was not sent.', linked: '/feedback/?from=play', label: 'Feedback' },
      { named: '/feedback/send', answer: { status: 303, headers: { location: '/feedback/more/' } }, pressed: 'worked', said: 'Your answer was not sent.', linked: '/feedback/?from=play', label: 'Feedback' }
    ]) {
      const page = await browser.newPage()
      try {
        const sent: Array<{ method: string, type: string | undefined, accept: string | undefined, body: string | null }> = []
        await page.route(`${origin}/h5p/host.json`, (route) => route.fulfill({ json: { feedback: '/feedback/?from=play', rating: named } }))
        await page.route(`${origin}/feedback/send`, (route) => {
          const { 'content-type': type, accept } = route.request().headers()
          sent.push({ method: route.request().method(), type: type?.split(';')[0], accept, body: route.request().postData() })
          return route.fulfill(answer)
        })
        await page.goto(link(QUIZ))
        // The host's word is read and the activity plays: nothing is asked yet, and the feedback page is linked.
        await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
        await page.waitForSelector('#rate:not([hidden])', { state: 'attached' })
        expect(await page.isVisible('#rate')).toBe(false)
        expect(await page.textContent('#feedback')).toBe('Feedback')
        // Asked once the file is saved, and said to a screen reader.
        await Promise.all([page.waitForEvent('download'), page.click('#download')])
        expect(await page.isVisible('#rate')).toBe(true)
        await expect.poll(() => page.textContent('[data-status="page"]')).toBe('Did the activity work?')
        await page.click(`#rate button[value="${pressed}"]`)
        await page.waitForSelector('#rate[data-answer]')
        expect(sent, JSON.stringify(answer)).toEqual([{ method: 'POST', type: 'application/x-www-form-urlencoded', accept: 'application/json', body: `rating=${pressed}&from=play&shown=activity&type=H5P.TrueFalse` }])
        expect(await page.textContent('#rate-said')).toBe(said)
        // Said to a screen reader too.
        await expect.poll(() => page.textContent('[data-status="page"]')).toBe(said)
        expect(await page.locator('#rate button:visible').count()).toBe(0)
        // The link to say more stands beside the thanks, and is the one link to the feedback pages.
        expect(await page.isVisible('#feedback')).toBe(true)
        expect(await page.textContent('#feedback')).toBe(label)
        expect(await page.locator('#rate #feedback').count()).toBe(linked === more ? 1 : 0)
        // A second save asks nothing again.
        await Promise.all([page.waitForEvent('download'), page.click('#download')])
        expect(await page.textContent('#rate-said')).toBe(said)
        expect(await page.$eval('#feedback', (feedback) => (feedback as unknown as { href: string }).href)).toBe(`${origin}${linked}`)
      } finally {
        await page.close()
      }
    }
    // A page that shows an error has something that did not work to answer about, and nothing to save: a link that
    // carries no activity is asked at once, and with no page to say more on, a press by key leaves the focus on the words.
    {
      const page = await browser.newPage()
      try {
        const sent: string[] = []
        await page.route(`${origin}/h5p/host.json`, (route) => route.fulfill({ json: { rating: '/feedback/send' } }))
        await page.route(`${origin}/feedback/send`, (route) => (sent.push(route.request().postData() ?? ''), route.fulfill({ status: 204, body: '' })))
        await page.goto(`${origin}/h5p/play/#source=${encodeURIComponent('{"type":')}`)
        await page.waitForSelector('main[data-state="error"]', { timeout: 90_000 })
        await page.waitForSelector('#rate:not([hidden])')
        await page.focus('#rate button[value="failed"]')
        await page.keyboard.press('Enter')
        await page.waitForSelector('#rate[data-answer="sent"]')
        // What the page shows goes with the press, and no type: the link carries none that reads.
        expect(sent).toEqual(['rating=failed&from=play&shown=error'])
        expect(await page.isHidden('#feedback')).toBe(true)
        expect(await page.$eval('#rate-said', (said) => said.matches(':focus'))).toBe(true)
      } finally {
        await page.close()
      }
    }
    // A type the pack has not is a name its file's maker wrote: the press says that an activity shows, and no type.
    // The person's file as it came has no Download, and is not asked about; changed, it has.
    for (const address of [`${origin}/h5p/play/#package`, changesLink([{ op: 'set', path: 'h5p.title', value: 'Changed' }], markOf(JSON.stringify(await savedOf('own.h5p'))))]) {
      const changed = address.includes('&changes=')
      const page = await (await browser.newContext()).newPage()
      try {
        const sent: string[] = []
        await page.route(`${origin}/h5p/host.json`, (route) => route.fulfill({ json: { rating: '/feedback/send' } }))
        await page.route(`${origin}/feedback/send`, (route) => (sent.push(route.request().postData() ?? ''), route.fulfill({ status: 204, body: '' })))
        await page.goto(address)
        await page.waitForSelector('main[data-state="asking"]')
        await page.setInputFiles('#files', { name: 'own.h5p', mimeType: 'application/zip', buffer: Buffer.from(HELD['own.h5p']!) })
        await page.waitForSelector('main[data-state="own"]', { timeout: 90_000 })
        expect(await page.textContent('#meta')).toMatch(/^Own · /)
        await page.click('#own-open')
        await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
        await page.waitForSelector('#rate:not([hidden])', { state: 'attached' })
        expect(await page.isVisible('#rate')).toBe(false)
        expect(await page.isVisible('#download')).toBe(changed)
        if (!changed) continue
        await Promise.all([page.waitForEvent('download'), page.click('#download')])
        await page.click('#rate button[value="worked"]')
        await page.waitForSelector('#rate[data-answer="sent"]')
        expect(sent).toEqual(['rating=worked&from=play&shown=activity'])
      } finally {
        await page.context().close()
      }
    }
    // No address named, or another site's: no question, and nothing sent.
    for (const named of [undefined, 'https://forms.example/send', ' ', 7]) {
      const page = await browser.newPage()
      try {
        let sent = 0
        await page.route(`${origin}/h5p/host.json`, (route) => route.fulfill({ json: { feedback: '/feedback/', rating: named } }))
        await page.route('**/send', (route) => (sent++, route.abort()))
        await page.goto(link(QUIZ))
        await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
        await Promise.all([page.waitForEvent('download'), page.click('#download')])
        expect(await page.isVisible('#rate'), String(named)).toBe(false)
        expect(await page.isVisible('#feedback'), String(named)).toBe(true)
        expect(sent).toBe(0)
      } finally {
        await page.close()
      }
    }
  })

  it('tells a screen reader the question where it shows after the save, and shows a press as on its way', async () => {
    const context = await browser.newContext()
    let hostSays!: () => void
    const said = new Promise<void>((resolve) => { hostSays = resolve })
    let taken!: () => void
    const answered = new Promise<void>((resolve) => { taken = resolve })
    const told = (page: Page) => page.textContent('[data-status="page"]')
    try {
      // The host's word comes after the save.
      const late = await context.newPage()
      await late.route(`${origin}/h5p/host.json`, async (route) => { await said; await route.fulfill({ json: { rating: '/feedback/send' } }) })
      await late.route(`${origin}/feedback/send`, async (route) => { await answered; await route.fulfill({ status: 204, body: '' }) })
      await late.goto(link(QUIZ))
      await late.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      await Promise.all([late.waitForEvent('download'), late.click('#download')])
      expect(await late.isVisible('#rate')).toBe(false)
      hostSays()
      await late.waitForSelector('#rate', { state: 'visible' })
      await expect.poll(() => told(late)).toBe('Did the activity work?')
      // Until the host has the answer the two buttons take no press, and look so.
      await late.click('#rate button[value="worked"]')
      for (const value of ['worked', 'failed']) {
        expect(await late.isDisabled(`#rate button[value="${value}"]`)).toBe(true)
        expect(await late.evaluate(`getComputedStyle(document.querySelector('#rate button[value="${value}"]')).opacity`)).toBe('0.6')
      }
      taken()
      await late.waitForSelector('#rate[data-answer="sent"]')
      await expect.poll(() => told(late)).toBe('Thank you.')
      // A tab that saved the file, kept open: the question shows once the activity plays there.
      const saved = await context.newPage()
      await saved.route(`${origin}/h5p/host.json`, (route) => route.fulfill({ json: { rating: '/feedback/send' } }))
      await Promise.all([saved.waitForEvent('download'), saved.goto(`${cardLink(QUIZ)}&save=1`)])
      await saved.waitForSelector('main[data-state="saved"]')
      expect(await saved.isVisible('#rate')).toBe(false)
      await saved.click('#saved-stay')
      await saved.click('#saved-play')
      await saved.waitForSelector('#rate', { state: 'visible', timeout: 90_000 })
      await expect.poll(() => told(saved)).toBe('Did the activity work?')
    } finally {
      await context.close()
    }
  })

  it('framed, asks whether the activity worked once the chat says how the save went, or a tab was opened for it, and not while it saves', async () => {
    const page = await browser.newPage()
    try {
      await page.route(`${origin}/h5p/host.json`, (route) => route.fulfill({ json: { feedback: '/feedback/', rating: '/feedback/send' } }))
      const framed = async (says: string) => {
        chatPage = `<!doctype html><iframe src="${link(QUIZ)}" style="width:800px;height:600px"></iframe><script>
          window.saving = []
          window.opened = []
          addEventListener('message', (event) => {
            if (event.data?.source !== 'h5p-play') return
            const tell = (message) => event.source.postMessage({ source: 'h5p-play-host', ...message }, '*')
            if (event.data.state === 'ready') tell(${says})
            if (event.data.type === 'open') window.opened.push(event.data.href)
            if (event.data.type === 'save') window.saving.push((ok) => tell({ type: 'saved', id: event.data.id, ok }))
          })
        </script>`
        await page.goto(CHAT)
        const frame = page.frames().find((one) => one.url().startsWith(`${origin}/h5p/play/`))!
        await frame.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
        await frame.waitForSelector('#rate:not([hidden])', { state: 'attached' })
        expect(await frame.isVisible('#rate')).toBe(false)
        return frame
      }
      for (const [ok, words] of [[true, 'Saved. Look in your downloads.'], [false, 'The chat did not save it. To save it, right-click Download, or press and hold it, and open the link in a new tab.']] as const) {
        const saves = await framed('{ type: "saves", max: 8388608 }')
        await saves.click('#download')
        await page.waitForFunction('window.saving.length === 1')
        expect(await saves.textContent('#keep-label')).toBe('The chat is saving the .h5p…')
        expect(await saves.isVisible('#rate')).toBe(false)
        await page.evaluate(`window.saving[0](${ok})`)
        await saves.waitForSelector('#rate', { state: 'visible' })
        // How the save went is said first, and the question with it.
        await expect.poll(() => saves.textContent('[data-status="page"]')).toBe(`${words} Did the activity work?`)
        // The row that says how the save went goes after a while: the question stands above it, and is not moved.
        const at = await saves.evaluate('document.querySelector("#rate").getBoundingClientRect().top')
        await saves.evaluate('document.querySelector("#keep").hidden = true')
        expect(await saves.evaluate('document.querySelector("#rate").getBoundingClientRect().top')).toBe(at)
      }
      const opens = await framed('{ type: "opens" }')
      await opens.click('#download')
      await page.waitForFunction('window.opened.length === 1')
      expect((await page.evaluate('window.opened') as string[])[0]).toMatch(/&save=1$/)
      await opens.waitForSelector('#rate', { state: 'visible' })
    } finally {
      await page.close()
    }
  })

  it('framed, asks its parent for the file the source names and builds with the one it gives', async () => {
    const page = await browser.newPage()
    try {
      chatPage = `<!doctype html><iframe src="${link(PICTURE)}" style="width:800px;height:600px"></iframe><script>
          window.heard = []
          addEventListener('message', (event) => {
            if (event.data?.source !== 'h5p-play') return
            window.heard.push({ type: event.data.type, names: event.data.names, title: event.data.title, state: event.data.state })
            if (event.data.type !== 'needs-files') return
            const bytes = Uint8Array.from(atob('${PNG}'), (char) => char.charCodeAt(0))
            const file = new File([bytes], 'IMG_1.png', { type: 'image/png' })
            event.source.postMessage({ source: 'h5p-play-host', type: 'files', files: [file] }, '*')
          })
        </script>`
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.type === "built") && window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
      const heard = await page.evaluate('window.heard') as { type: string, names?: string[], title?: string, state?: string }[]
      expect(heard.find((message) => message.type === 'needs-files')?.names).toEqual(['photo.png'])
      expect(heard.find((message) => message.type === 'built')?.title).toBe('One picture')
      expect(heard.some((message) => message.type === 'status' && message.state === 'ready')).toBe(true)
    } finally {
      await page.close()
    }
  })

  it('framed, asks the person at once where the card says it holds no file, and waits a moment for a card that says nothing', async () => {
    const asking = 'window.heard.some((message) => message.state === "asking")'
    for (const answers of [true, false]) {
      const page = await browser.newPage()
      try {
        // The page's moment of waiting ends when this test says so, and not before.
        await page.addInitScript(`{
          const later = setTimeout
          window.moments = []
          window.setTimeout = (run, wait, ...rest) => wait === 1200 ? (window.moments.push(run), later(() => {}, 2 ** 30)) : later(run, wait, ...rest)
        }`)
        chatPage = `<!doctype html><iframe src="${link(PICTURE)}" style="width:800px;height:600px"></iframe><script>
            window.heard = []
            addEventListener('message', (event) => {
              if (event.data?.source !== 'h5p-play') return
              window.heard.push({ type: event.data.type, state: event.data.state })
              if (event.data.type === 'needs-files' && ${answers}) event.source.postMessage({ source: 'h5p-play-host', type: 'no-files' }, '*')
            })
          </script>`
        await page.goto(CHAT)
        const played = await (await page.waitForSelector('iframe')).contentFrame()
        await played!.waitForFunction('window.moments.length === 1', undefined, { timeout: 30_000 })
        // A card that says nothing may be an earlier one, whose file is on its way: the page waits for its moment to end.
        if (!answers) {
          await page.waitForTimeout(300)
          expect(await page.evaluate(asking)).toBe(false)
          await played!.evaluate('window.moments[0]()')
        }
        // The card's word takes the moment away: asked, though it never ended.
        await page.waitForFunction(asking, undefined, { timeout: 30_000 })
      } finally {
        await page.close()
      }
    }
  })

  it('framed, fetches a picture from the address its parent gives, and builds with it', async () => {
    const page = await browser.newPage()
    asked.length = 0
    try {
      chatPage = `<!doctype html><iframe src="${link(PICTURE)}" style="width:800px;height:600px"></iframe><script>
          window.heard = []
          addEventListener('message', (event) => {
            if (event.data?.source !== 'h5p-play') return
            window.heard.push({ type: event.data.type, title: event.data.title, state: event.data.state })
            if (event.data.type !== 'needs-files') return
            event.source.postMessage({ source: 'h5p-play-host', type: 'links', links: { 'photo.png': location.origin + '/store/photo.png?asked=1' }, types: { 'photo.png': 'image/png' } }, '*')
          })
        </script>`
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.type === "built") && window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
      const heard = await page.evaluate('window.heard') as { type: string, title?: string }[]
      expect(heard.find((message) => message.type === 'built')?.title).toBe('One picture')
      // The page asked the store itself, once: a card's policy then names no store.
      expect(asked).toEqual(['/store/photo.png?asked=1'])
      expect(heard.some((message) => message.type === 'needs-bytes')).toBe(false)
    } finally {
      await page.close()
    }
  })

  it('framed, plays a video from its address, and for Download fetches it from the new one its parent gives', async () => {
    const page = await browser.newPage()
    asked.length = 0
    try {
      chatPage = `<!doctype html><iframe src="${link(VIDEO)}" style="width:800px;height:600px"></iframe><script>
          window.heard = []
          let times = 0
          addEventListener('message', (event) => {
            if (event.data?.source !== 'h5p-play') return
            window.heard.push({ type: event.data.type, names: event.data.names, state: event.data.state, size: event.data.file?.size })
            if (event.data.type !== 'needs-files' && event.data.type !== 'needs-bytes') return
            event.source.postMessage({ source: 'h5p-play-host', type: 'links', links: { 'clip.mp4': location.origin + '/store/clip.mp4?asked=' + ++times }, types: { 'clip.mp4': 'video/mp4' } }, '*')
          })
        </script>`
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
      // It plays from the address: no package with the video in it is built, and its bytes are not asked for.
      const before = await page.evaluate('window.heard') as { type: string }[]
      expect(before.some((message) => message.type === 'built' || message.type === 'needs-bytes')).toBe(false)
      expect(asked.every((address) => address === '/store/clip.mp4?asked=1')).toBe(true)
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await played.click('#download')
      await page.waitForFunction('window.heard.some((message) => message.type === "built")', undefined, { timeout: 90_000 })
      const heard = await page.evaluate('window.heard') as { type: string, names?: string[], size?: number }[]
      expect(heard.find((message) => message.type === 'needs-bytes')?.names).toEqual(['clip.mp4'])
      // The first address may have run out: the bytes come from the one given now, and are in the package.
      expect(asked.filter((address) => address === '/store/clip.mp4?asked=2')).toHaveLength(1)
      expect(heard.find((message) => message.type === 'built')!.size).toBeGreaterThan(HELD['clip.mp4']!.length)
    } finally {
      await page.close()
    }
  })

  it('framed, on Try again fetches from the new address, and drops the fetch still on its way', async () => {
    const page = await browser.newPage()
    asked.length = 0
    try {
      // Download's first address never answers, and the parent says the file failed, as a card does
      // for a second file it got no address for; Try again gets a new one.
      chatPage = `<!doctype html><iframe src="${link(VIDEO)}" style="width:800px;height:600px"></iframe><script>
          window.heard = []
          let times = 0
          addEventListener('message', (event) => {
            if (event.data?.source !== 'h5p-play') return
            window.heard.push({ type: event.data.type, state: event.data.state })
            if (event.data.type !== 'needs-files' && event.data.type !== 'needs-bytes') return
            const at = location.origin + '/store/clip.mp4?asked=' + ++times
            event.source.postMessage({ source: 'h5p-play-host', type: 'links', links: { 'clip.mp4': times === 2 ? at + '&stall' : at } }, '*')
            if (times === 2) event.source.postMessage({ source: 'h5p-play-host', type: 'failed', name: 'clip.mp4' }, '*')
          })
        </script>`
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await played.click('#download')
      await played.waitForFunction('document.querySelector("#download")?.textContent?.includes("Try again")')
      await played.click('#download')
      await page.waitForFunction('window.heard.some((message) => message.type === "built")', undefined, { timeout: 90_000 })
      expect(asked).toContain('/store/clip.mp4?asked=3')
    } finally {
      for (const res of stalled.splice(0)) res.destroy()
      await page.close()
    }
  })

  it('framed by an earlier card, fetches nothing for Download: that card brings the bytes', async () => {
    const page = await browser.newPage()
    asked.length = 0
    try {
      // An earlier card reports the sizes after the addresses, here while Download waits, and sends
      // the file itself; its report is marked, to tell a fetch from it apart.
      chatPage = `<!doctype html><iframe src="${link(VIDEO)}" style="width:800px;height:600px"></iframe><script>
          window.heard = []
          const at = location.origin + '/store/clip.mp4?asked=1'
          addEventListener('message', async (event) => {
            if (event.data?.source !== 'h5p-play') return
            window.heard.push({ type: event.data.type, state: event.data.state })
            if (event.data.type === 'needs-files') event.source.postMessage({ source: 'h5p-play-host', type: 'links', links: { 'clip.mp4': at } }, '*')
            if (event.data.type !== 'needs-bytes') return
            event.source.postMessage({ source: 'h5p-play-host', type: 'links', links: { 'clip.mp4': at + '&sized' }, sizes: { 'clip.mp4': 1000 } }, '*')
            const blob = await (await fetch(location.origin + '/store/clip.mp4?asked=card')).blob()
            event.source.postMessage({ source: 'h5p-play-host', type: 'files', files: [new File([blob], 'clip.mp4', { type: 'video/mp4' })] }, '*')
          })
        </script>`
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await played.click('#download')
      await page.waitForFunction('window.heard.some((message) => message.type === "built")', undefined, { timeout: 90_000 })
      expect(asked.some((address) => address.includes('sized'))).toBe(false)
    } finally {
      await page.close()
    }
  })

  it('framed, offers the chat for a problem its build finds with the file, and asks it on a press', async () => {
    const page = await browser.newPage()
    try {
      chatPage = `<!doctype html><iframe src="${link(LATE)}" style="width:800px;height:600px"></iframe><script>
          window.heard = []
          let said = false
          addEventListener('message', async (event) => {
            if (event.data?.source !== 'h5p-play') return
            window.heard.push({ type: event.data.type, state: event.data.state, text: event.data.text, title: event.data.title })
            const tell = (message) => event.source.postMessage({ source: 'h5p-play-host', ...message }, '*')
            if (!said) { said = true; tell({ type: 'asks' }) }
            if (event.data.type === 'needs-files') tell({ type: 'files', files: [new File([await (await fetch('/store/clip.mp4')).blob()], 'clip.mp4', { type: 'video/mp4' })] })
            if (event.data.type === 'ask') tell({ type: 'asked', id: event.data.id, ok: true })
          })
        </script>`
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.state === "error")', undefined, { timeout: 90_000 })
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      expect(await played.textContent('#error-title')).toBe('The activity has 1 problem')
      expect(await played.textContent('#error-text')).toBe('Ask the chat to fix it, or open the build page to see it.')
      await played.click('#ask')
      await page.waitForFunction('window.heard.some((message) => message.type === "ask")')
      const heard = await page.evaluate('window.heard') as { type: string, text?: string, title?: string }[]
      expect(heard.find((message) => message.type === 'ask')!.title).toBe(LATE.title)
      // The build's own words, as the server's check says a problem: the path, and what is wrong there.
      expect(heard.find((message) => message.type === 'ask')!.text).toBe('The source has 1 problem:\n  params.interactiveVideo.assets.interactions[0].duration: runs from 20 to 30 s, and the video ends at 10 s: Interactive Video plays it from 0 to 10 s instead, so end it by 10 s')
      await played.waitForSelector('#ask', { state: 'hidden' })
      expect(await played.textContent('#error-text')).toBe('The chat was asked to fix it. The activity comes again in its reply.')
    } finally {
      await page.close()
    }
  })

  it('framed, offers the chat where Download\'s build finds the problem, asks again where the chat took none, and hears no answer to an asking from before another build', async () => {
    const page = await browser.newPage()
    try {
      chatPage = `<!doctype html><iframe src="${link(LATE)}" style="width:800px;height:600px"></iframe><script>
          window.heard = []
          let said = false
          let times = 0
          addEventListener('message', (event) => {
            if (event.data?.source !== 'h5p-play') return
            window.heard.push({ type: event.data.type, state: event.data.state })
            const tell = (message) => event.source.postMessage({ source: 'h5p-play-host', ...message }, '*')
            if (!said) { said = true; tell({ type: 'asks' }) }
            if (event.data.type === 'needs-files' || event.data.type === 'needs-bytes') tell({ type: 'links', links: { 'clip.mp4': location.origin + '/store/clip.mp4?asked=' + ++times }, types: { 'clip.mp4': 'video/mp4' } })
            // A chat still writing its reply takes no message: the first asking is refused. The second is
            // answered late, when the test says, and the third taken.
            if (event.data.type === 'ask' && event.data.id === 2) window.late = () => tell({ type: 'asked', id: 2, ok: true })
            else if (event.data.type === 'ask') tell({ type: 'asked', id: event.data.id, ok: event.data.id > 1 })
          })
        </script>`
      await page.goto(CHAT)
      // The video plays from its address, its length unread: the preview is built and plays.
      await page.waitForFunction('window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await played.click('#download')
      await played.waitForSelector('#keep-ask', { timeout: 90_000 })
      const problem = 'The .h5p could not be built: The source has 1 problem:\n  params.interactiveVideo.assets.interactions[0].duration: runs from 20 to 30 s, and the video ends at 10 s: Interactive Video plays it from 0 to 10 s instead, so end it by 10 s'
      expect(await played.textContent('#keep-label')).toBe(problem)
      await played.click('#keep-ask')
      // Polled from here: the page's policy refuses the eval a waitForFunction polls with.
      await expect.poll(() => played.textContent('#keep-label')).toBe(`The chat did not take the request: try again once its reply is done. ${problem}`)
      expect(await played.isEnabled('#keep-ask')).toBe(true)
      await played.click('#keep-ask')
      await page.waitForFunction('typeof window.late === "function"')
      // Download again, before the chat answered: its build finds the problem again, and the answer to the asking before it changes nothing.
      await played.click('#download')
      await expect.poll(async () => [await played.textContent('#keep-label'), await played.isHidden('#keep-ask')], { timeout: 90_000 }).toEqual([problem, false])
      await page.evaluate('window.late()')
      await page.waitForTimeout(300)
      expect(await played.textContent('#keep-label')).toBe(problem)
      expect(await played.isEnabled('#keep-ask')).toBe(true)
      await played.click('#keep-ask')
      await played.waitForSelector('#keep-ask', { state: 'hidden' })
      expect(await played.textContent('#keep-label')).toBe('The chat was asked to fix it. The activity comes again in its reply.')
    } finally {
      await page.close()
    }
  })

  it('builds and plays a card\'s source with the libraries it was made with, named by its source, in its address or by its card after', async () => {
    const parts = (requests: string[], folder: string) => requests.filter((url) => url.includes(`/${folder}-`)).length
    // Named in the address: Image Hotspots 1.10, which the pack carries beside 1.11, builds and plays.
    let page = await browser.newPage()
    try {
      const requests: string[] = []
      page.on('request', (request) => requests.push(request.url()))
      chatPage = givingCard(cardLink(HOTSPOTS, 'H5P.ImageHotspots-1.10,H5P.Text-1.1'))
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.type === "built") && window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
      expect(parts(requests, 'H5P.ImageHotspots-1.10')).toBeGreaterThan(0)
      expect(parts(requests, 'H5P.ImageHotspots-1.11')).toBe(0)
    } finally {
      await page.close()
    }
    // Named by the card once the chat's result came: the pack's refusal is built again with them.
    page = await browser.newPage()
    try {
      chatPage = givingCard(cardLink(HOTSPOTS))
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.state === "error")', undefined, { timeout: 90_000 })
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      expect(await played.textContent('#error-title')).toBe('The activity has 1 problem')
      await page.evaluate('window.say(["H5P.ImageHotspots-1.10"])')
      await page.waitForFunction('window.heard.some((message) => message.type === "built") && window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
    } finally {
      await page.close()
    }
    // Named by the card where the player cannot start: the address it gives for a tab carries them.
    page = await browser.newPage()
    try {
      // A browser that gives no Service Worker, as an app's built-in one may not.
      await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'serviceWorker', { get() { throw new Error('none') } }))
      chatPage = givingCard(cardLink(HOTSPOTS))
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.state === "elsewhere")', undefined, { timeout: 90_000 })
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      expect(await played.inputValue('#elsewhere-address')).not.toContain('libraries=')
      await page.evaluate('window.say(["H5P.ImageHotspots-1.10"])')
      await expect.poll(() => played.inputValue('#elsewhere-address')).toContain('&libraries=H5P.ImageHotspots-1.10')
    } finally {
      await page.close()
    }
    // Named by the source itself, as a build writes it: they win over what the card says.
    page = await browser.newPage()
    try {
      const requests: string[] = []
      page.on('request', (request) => requests.push(request.url()))
      chatPage = givingCard(cardLink({ ...HOTSPOTS, builtWith: ['H5P.ImageHotspots 1.10', 'H5P.Text 1.1'] }, 'H5P.ImageHotspots-1.11'))
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.type === "built") && window.heard.some((message) => message.state === "ready")', undefined, { timeout: 90_000 })
      expect(parts(requests, 'H5P.ImageHotspots-1.10')).toBeGreaterThan(0)
      expect(parts(requests, 'H5P.ImageHotspots-1.11')).toBe(0)
    } finally {
      await page.close()
    }
  })

  it('plays in the card, in a chat that lets the card frame it', async () => {
    const page = await browser.newPage({ viewport: { width: 760, height: 700 } })
    try {
      chatPage = `<!doctype html><iframe id="card" style="display:block;width:100%;height:300px;border:0"></iframe><script>
        const card = document.getElementById('card')
        addEventListener('message', (event) => {
          const message = event.data
          if (event.source !== card.contentWindow || message?.jsonrpc !== '2.0') return
          const say = (body) => card.contentWindow.postMessage({ jsonrpc: '2.0', ...body }, '*')
          if (message.method === 'ui/initialize') say({ id: message.id, result: { protocolVersion: message.params.protocolVersion, hostInfo: { name: 'stand-in', version: '0' }, hostCapabilities: { openLinks: {} }, hostContext: { theme: 'light' } } })
          else if (message.method === 'ui/notifications/initialized') say({ method: 'ui/notifications/tool-input', params: { arguments: { source: ${JSON.stringify(QUIZ).replace(/</g, '\\u003c')} } } })
          else if (message.method === 'ui/notifications/size-changed') card.style.height = message.params.height + 'px'
        })
        card.src = ${JSON.stringify(CARD)}
      </script>`
      await page.goto(CHAT)
      await expect.poll(() => page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`)), { timeout: 30_000 }).toBeTruthy()
      const played = page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
      await played.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      expect(await played.textContent('#title')).toBe('Boiling point')
    } finally {
      await page.close()
    }
  })
})

describe('the build page', () => {
  it('is served beside the play page, with the sample and the type files', async () => {
    const bare = await fetch(`${origin}/h5p/build`, { redirect: 'manual' })
    expect(bare.headers.get('location')).toBe('/h5p/build/')
    const page = await fetch(`${origin}/h5p/build/`)
    expect(page.headers.get('cache-control')).toBe('no-cache')
    const html = await page.text()
    expect(html).toContain('<title>Build an H5P activity</title>')
    // No inline script: a host's own `script-src 'self'` takes the page as it is.
    expect(html).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>/)
    expect(html).toContain('Paste your chat\'s JSON')
    // What the person changes here reaches the chat only in the file: said to one a chat sent.
    expect(html).toMatch(/<p class="hint when-linked">\s*Changed it here\? The chat sees your changes only in the file: say there that you have a\s+new file to change, and choose the \.h5p you downloaded when its card asks for it\.\s*<\/p>/)
    // Its script under the name that stays is one line, which loads the hashed script kept for good.
    const named = await fetch(`${origin}/h5p/build/build-page.js`)
    expect(named.headers.get('cache-control')).toBe('no-cache')
    const script = /^import '\.\.\/(assets\/build-[\w-]+\.js)'\n$/.exec(await named.text())?.[1]
    expect(html).toContain(`src="../${script}"`)
    expect((await fetch(`${origin}/h5p/${script}`)).headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(JSON.parse(await (await fetch(`${origin}/h5p/build/sample.json`)).text())).toMatchObject({ type: 'H5P.CoursePresentation' })
    const types = await (await fetch(`${origin}/h5p/build/types/index.json`)).json() as { types: string[] }
    expect(types.types).toContain('H5P.TrueFalse')
    expect(await (await fetch(`${origin}/h5p/build/types/H5P.TrueFalse.md`)).text()).toMatch(/H5P\.TrueFalse/)
  })

  it('builds and plays a link\'s source, and lists a source\'s problems with its type\'s notes', async () => {
    const page = await browser.newPage()
    try {
      await page.goto(`${origin}/h5p/build/#source=${encodeURIComponent(JSON.stringify(QUIZ))}`)
      await page.waitForSelector('#status[data-state="ready"]', { timeout: 90_000 })
      expect(await page.textContent('#status')).toMatch(/^Built “Boiling point”: H5P\.TrueFalse, .* It plays below\.$/)
      expect(await page.getAttribute('#download', 'download')).toBe('boiling-point.h5p')
      expect(await page.$eval('html', (html) => html.classList.contains('linked'))).toBe(true)
      // The same without its libraries, beside it: its two files alone, under a name that tells the two apart.
      expect(await page.textContent('#download-bare')).toBe('Without libraries, 1 kB')
      expect(await page.getAttribute('#download-bare', 'download')).toBe('boiling-point-without-libraries.h5p')
      const bare = Buffer.from(await page.evaluate(`(async () => {
        const bytes = new Uint8Array(await (await fetch(document.querySelector('#download-bare').href)).arrayBuffer())
        return btoa(String.fromCharCode(...bytes))
      })()`) as string, 'base64')
      expect((await readSaved(new File([bare], 'bare.h5p'))).names).toEqual(['h5p.json', 'content/content.json'])
      // A source with a problem: listed, and the copy for the chat carries its type's notes.
      await page.goto(`${origin}/h5p/build/#source=${encodeURIComponent(JSON.stringify({ ...QUIZ, params: { ...QUIZ.params, correct: 'maybe' } }))}`)
      await page.waitForSelector('#status[data-state="error"]', { timeout: 90_000 })
      expect(await page.textContent('#problems')).toContain('params.correct')
      await page.waitForSelector('#copy-types:not([hidden])')
      expect(await page.textContent('#copy-types')).toContain('H5P.TrueFalse')
    } finally {
      await page.close()
    }
  })

  it('tells of a video\'s host before it builds, and asks the host nothing until Build is pressed after that', async () => {
    const { context, hosts } = await hostsAnswered()
    const page = await context.newPage()
    try {
      await page.goto(`${origin}/h5p/build/#source=${encodeURIComponent(JSON.stringify(FILM))}`)
      await page.waitForSelector('#status[data-state="idle"]', { timeout: 90_000 })
      expect(await page.textContent('#status')).toBe(`This activity plays video from YouTube. ${BEFORE_HOST} Nothing is asked of it yet: press Build to go on.`)
      await page.waitForTimeout(500)
      expect(hosts).toEqual([])
      await page.click('#build')
      await page.waitForSelector('#status[data-state="ready"]', { timeout: 90_000 })
      expect(hosts.some((address) => address.startsWith('https://www.youtube.com/oembed?'))).toBe(true)
      await expect.poll(() => hosts.some((address) => address === PLAYER_SCRIPT), { timeout: 30_000 }).toBe(true)
    } finally {
      await context.close()
    }
  })

  it('takes a press on Build for a yes only to what the run before it told: a notice a build has replaced is told again', async () => {
    const { context, hosts } = await hostsAnswered()
    const page = await context.newPage()
    const write = (source: unknown): Promise<void> => page.evaluate((text) => {
      (globalThis as unknown as { document: { getElementById: (id: string) => { value: string } } }).document.getElementById('source').value = text
    }, JSON.stringify(source))
    const notice = `This activity plays video from YouTube. ${BEFORE_HOST} Nothing is asked of it yet: press Build to go on.`
    try {
      await page.goto(`${origin}/h5p/build/#source=${encodeURIComponent(JSON.stringify(FILM))}`)
      await page.waitForSelector('#status[data-state="idle"]', { timeout: 90_000 })
      expect(await page.textContent('#status')).toBe(notice)
      // A source with no video is built at a press, and its status takes the notice's place.
      await write(QUIZ)
      await page.click('#build')
      await page.waitForSelector('#status[data-state="ready"]', { timeout: 90_000 })
      // The film's source again: the press before this one answered no notice, so this one is told, and asks nobody.
      await write(FILM)
      await page.click('#build')
      await page.waitForSelector('#status[data-state="idle"]', { timeout: 90_000 })
      expect(await page.textContent('#status')).toBe(notice)
      await page.waitForTimeout(500)
      expect(hosts).toEqual([])
      await page.click('#build')
      await page.waitForSelector('#status[data-state="ready"]', { timeout: 90_000 })
      await expect.poll(() => hosts.some((address) => address === PLAYER_SCRIPT), { timeout: 30_000 }).toBe(true)
    } finally {
      await context.close()
    }
  })

  it('opened with no source, holds the sample\'s source to build or paste over', async () => {
    const page = await browser.newPage()
    try {
      await page.goto(`${origin}/h5p/build/`)
      await page.waitForFunction(() => /H5P\.CoursePresentation/.test((globalThis as unknown as { document: { getElementById: (id: string) => { value: string } } }).document.getElementById('source').value))
      expect(await page.$eval('html', (html) => html.classList.contains('linked'))).toBe(false)
      // The editor, in place of the textarea, which stays as the field the page reads.
      await page.waitForSelector('.source-editor')
      expect(await page.$eval('#source', (field) => (field as unknown as { hidden: boolean }).hidden)).toBe(true)
    } finally {
      await page.close()
    }
  })
})

describe('the build page, with a file of the person\'s own', () => {
  it('takes a .jpg picked after a .jpeg as the one picture the source names, the two being one kind', async () => {
    const page = await browser.newPage()
    const jpg = (name: string) => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from(PNG, 'base64') })
    const source = { ...PICTURE, params: { content: [{ content: { library: 'H5P.Image', params: { file: { path: 'photo.jpg' }, alt: 'A dot' } } }] } }
    try {
      await page.goto(`${origin}/h5p/build/#source=${encodeURIComponent(JSON.stringify(source))}`)
      await page.waitForSelector('#file-list li')
      await page.setInputFiles('#files', jpg('IMG_1.jpeg'))
      await expect.poll(() => page.textContent('#file-list li')).toMatch(/^photo\.jpg chosen: IMG_1\.jpeg, /)
      // The second choice replaces the first: both left, neither would be taken, and nothing could be built.
      await page.setInputFiles('#files', jpg('IMG_2.jpg'))
      await expect.poll(() => page.textContent('#file-list li')).toMatch(/^photo\.jpg chosen: IMG_2\.jpg, /)
      expect(await page.textContent('#files-note')).toBe('')
    } finally {
      await page.close()
    }
  })
})

describe('the play page, with several files of the person\'s own, and a copy of them in the browser (#454)', () => {
  const GAME = { ...META, type: 'H5P.MemoryGame', title: 'Three animals', params: { cards: ['fox', 'owl', 'hare'].map((name) => ({ image: { path: `${name}.png` }, imageAlt: `A ${name}` })) } }
  const png = (name: string) => ({ name, mimeType: 'image/png', buffer: Buffer.from(PNG, 'base64') })
  const rows = (page: { $$eval: Frame['$$eval'] }) => page.$$eval('#ask-list li', (list) => list.map((row) => `${(row as unknown as { dataset: Record<string, string> }).dataset.here === '' ? 'here' : 'needed'} ${row.querySelector('.play-file-name > span')?.firstChild?.textContent}${row.querySelector('small') ? ` (${row.querySelector('small')!.textContent})` : ''}`))
  const KEPT = 'kept in this browser for 30 days, so a later card need not ask.'
  const FROM = 'from this browser, kept here from an earlier card.'
  const played = (page: Page): Frame => page.frames().find((frame) => frame.url().startsWith(`${origin}/h5p/play/`))!
  const heardReady = 'window.heard.some((message) => message.state === "ready")'
  /** A card around the page that hears it, and answers what `answers` says: nothing where it says none. */
  const card = (source: object, answers = '') => `<!doctype html><iframe src="${link(source)}" style="width:800px;height:600px"></iframe><script>
    window.heard = []
    addEventListener('message', (event) => {
      if (event.data?.source !== 'h5p-play') return
      window.heard.push({ type: event.data.type, state: event.data.state })
      const tell = (message) => event.source.postMessage({ source: 'h5p-play-host', ...message }, '*')
      ${answers}
    })
  </script>`
  /** Files kept in the copy a card's page has, which a browser holds apart for each site on top: chosen in a card that gives none. */
  const keptInCard = async (context: BrowserContext, source: object, files: ReturnType<typeof png>[], said: string) => {
    const page = await context.newPage()
    chatPage = card(source)
    await page.goto(CHAT)
    await page.waitForFunction('window.heard.some((message) => message.state === "asking")', undefined, { timeout: 30_000 })
    await played(page).setInputFiles('#files', files)
    await page.waitForFunction(heardReady, undefined, { timeout: 90_000 })
    await expect.poll(() => played(page).textContent('#kept-files-text')).toBe(said)
    await page.close()
  }

  it('lists the files by the names the activity uses, takes those so named, and has the person say which a file of another name is', async () => {
    const page = await browser.newPage()
    try {
      await page.goto(link(GAME))
      await page.waitForSelector('main[data-state="asking"]')
      expect(await page.textContent('#ask-text')).toBe('This activity uses 3 files of yours. They stay in your browser.')
      expect(await page.textContent('#choose')).toBe('Choose the files')
      expect(await page.textContent('#ask-drop')).toBe('or drop them here')
      expect(await rows(page)).toEqual(['needed fox.png', 'needed owl.png', 'needed hare.png'])
      expect(await page.isHidden('#ask-spare')).toBe(true)
      // One with its name, two as a camera named them: no name says which of the two is which.
      await page.setInputFiles('#files', [png('fox.png'), png('IMG_1.png'), png('IMG_2.png')])
      await expect.poll(() => page.textContent('#ask-text')).toBe('1 of 3 files are here. Choose the other 2.')
      expect(await rows(page)).toEqual(['here fox.png', 'needed owl.png', 'needed hare.png'])
      expect(await page.textContent('#ask-spare-text')).toBe('2 files you chose have another name than the activity uses. Say which each is.')
      expect(await page.$$eval('#ask-spare-list li', (list) => list.map((row) => `${row.querySelector('.play-file-name > span')?.textContent}: ${[...row.querySelectorAll('option')].map((option) => option.textContent).join(', ')}`))).toEqual(['IMG_1.png: Which is it?, owl.png, hare.png', 'IMG_2.png: Which is it?, owl.png, hare.png'])
      expect(await page.textContent('#status')).toBe('2 files you chose have another name than the activity uses. Say which each is. Still needed: owl.png and hare.png.')
      // More than are listed at once are counted, and those that may be one of the missing come first.
      const many = await browser.newPage()
      try {
        await many.goto(link(GAME))
        await many.waitForSelector('main[data-state="asking"]')
        await many.setInputFiles('#files', [...Array.from({ length: 12 }, (_, at) => ({ name: `song${at}.mp3`, mimeType: 'audio/mpeg', buffer: Buffer.from('a song') })), png('IMG_1.png'), png('IMG_2.png')])
        await expect.poll(() => many.textContent('#ask-spare-text')).toBe('14 files you chose have another name than the activity uses. Say which each is. The first 12 are here, and the others follow as you place these.')
        expect(await many.$$eval('#ask-spare-list li', (list) => list.map((row) => row.querySelector('.play-file-name > span')?.textContent).slice(0, 3))).toEqual(['IMG_1.png', 'IMG_2.png', 'song0.mp3'])
      } finally {
        await many.close()
      }
      // A row's own button takes one file for it; one of another kind is not what its name says, and is said.
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#ask-list button[aria-label="Choose the file for hare.png"]')])
      expect(await page.getAttribute('#one-file', 'accept')).toBe('.png')
      await chooser.setFiles({ name: 'hare.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(PNG, 'base64') })
      await expect.poll(() => page.textContent('#ask-text')).toBe('hare.jpg is a .jpg file, and hare.png is a .png one: it was not taken. 1 of 3 files are here. Choose the other 2.')
      // The person's word for one: the other is then the one file left for the one name left, and the activity is built.
      await page.selectOption('#ask-spare-list select[aria-label="Which file IMG_2.png is"]', { label: 'owl.png' })
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      expect(await page.textContent('#title')).toBe('Three animals')
    } finally {
      await page.close()
    }
  })

  it('says why the one file given was not taken, where it is of another kind than the one named', async () => {
    const page = await browser.newPage()
    try {
      await page.goto(link(PICTURE))
      await page.waitForSelector('main[data-state="asking"]')
      expect(await page.isHidden('#ask-list')).toBe(true)
      await page.setInputFiles('#files', { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(PNG, 'base64') })
      await expect.poll(() => page.textContent('#ask-text')).toBe('photo.jpg is a .jpg file, and this activity uses a .png one. Still needed: photo.png.')
      // Several given for the one named: each is said, those of another kind, and those of its kind, of which no name says the one.
      await page.setInputFiles('#files', [{ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(PNG, 'base64') }, { name: 'notes.gif', mimeType: 'image/gif', buffer: Buffer.from(PNG, 'base64') }])
      await expect.poll(() => page.textContent('#ask-text')).toBe('photo.jpg and notes.gif are not .png files: this activity uses a .png one. Still needed: photo.png.')
      await page.setInputFiles('#files', [png('one.png'), png('two.png'), { name: 'notes.gif', mimeType: 'image/gif', buffer: Buffer.from(PNG, 'base64') }])
      await expect.poll(() => page.textContent('#ask-text')).toBe('notes.gif is a .gif file, and this activity uses a .png one. one.png and two.png are 2 .png files, and this activity uses one: choose that one alone. Still needed: photo.png.')
      // One of that kind is taken whatever it is called.
      await page.setInputFiles('#files', png('holiday.png'))
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
    } finally {
      await page.close()
    }
  })

  it('keeps the files the person gave in the browser: the same activity plays with no question, another is offered them for a press, and they are forgotten on a press', async () => {
    const context = await browser.newContext()
    const opened = async (source: object) => {
      const page = await context.newPage()
      await page.goto(link(source))
      await page.waitForSelector('main[data-state="asking"], main[data-state="ready"]', { timeout: 90_000 })
      return page
    }
    try {
      let page = await opened(PICTURE)
      expect(await page.isChecked('#keep-files')).toBe(true)
      await page.setInputFiles('#files', png('holiday.png'))
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      await expect.poll(() => page.textContent('#kept-files-text')).toBe(`Your picture is ${KEPT}`)
      expect(await page.textContent('#kept-files-forget')).toBe('Forget it')
      await page.close()
      // The same activity, as a card drawn again: built with the file it was built with, and nothing asked.
      page = await opened(PICTURE)
      expect(await page.getAttribute('main', 'data-state')).toBe('ready')
      await expect.poll(() => page.textContent('#kept-files-text')).toBe(`Your picture comes ${FROM}`)
      await page.close()
      // Another activity that names a file so: a name does not say it is the one meant, so it is shown and offered.
      page = await opened({ ...PICTURE, title: 'Another picture' })
      expect(await page.getAttribute('main', 'data-state')).toBe('asking')
      expect(await page.textContent('#ask-text')).toBe('This activity uses photo.png. It stays in your browser. photo.png was kept in this browser from an earlier card: use it, or choose another.')
      expect(await page.textContent('#use-kept')).toBe('Use the kept file')
      expect(await rows(page)).toEqual(['needed photo.png (kept in this browser: holiday.png)'])
      // Its picture is drawn small from its bytes: the page loads no address of the file.
      await expect.poll(() => page.$eval('#ask-list canvas', (canvas) => (canvas as unknown as { width: number }).width)).toBe(128)
      expect(await page.$('#ask-list img')).toBeNull()
      await page.click('#use-kept')
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      await expect.poll(() => page.textContent('#kept-files-text')).toBe(`Your picture comes ${FROM}`)
      // Forgotten: said, with the focus on the words, and the next card asks.
      await page.click('#kept-files-forget')
      await expect.poll(() => page.textContent('#kept-files-text')).toBe('Forgotten: this browser keeps none of your files now. A later card asks for them.')
      expect(await page.isHidden('#kept-files-forget')).toBe(true)
      expect(await page.evaluate('document.activeElement.id')).toBe('kept-files')
      await page.close()
      page = await opened({ ...PICTURE, title: 'Another picture' })
      expect(await page.getAttribute('main', 'data-state')).toBe('asking')
      expect(await page.isHidden('#use-kept')).toBe(true)
      expect(await page.isHidden('#ask-list')).toBe(true)
      // Unticked: nothing is kept, and the tick is remembered.
      await page.uncheck('#keep-files')
      await page.setInputFiles('#files', png('photo.png'))
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      await page.waitForTimeout(500)
      expect(await page.isHidden('#kept-files')).toBe(true)
      expect(await page.evaluate('caches.open("h5p-play-kept-files-v1").then((cache) => cache.keys()).then((keys) => keys.length)')).toBe(0)
      await page.close()
      page = await opened({ ...PICTURE, title: 'Another picture' })
      expect(await page.getAttribute('main', 'data-state')).toBe('asking')
      expect(await page.isChecked('#keep-files')).toBe(false)
      await page.close()
    } finally {
      await context.close()
    }
  })

  it('drops what was kept where the person unticks, and offers it no more', async () => {
    const context = await browser.newContext()
    const keys = 'caches.open("h5p-play-kept-files-v1").then((cache) => cache.keys()).then((keys) => keys.length)'
    try {
      const first = await context.newPage()
      await first.goto(link(PICTURE))
      await first.waitForSelector('main[data-state="asking"]')
      await first.setInputFiles('#files', png('holiday.png'))
      await expect.poll(() => first.textContent('#kept-files-text'), { timeout: 90_000 }).toBe(`Your picture is ${KEPT}`)
      expect(await first.evaluate(keys)).toBeGreaterThan(0)
      await first.close()
      const page = await context.newPage()
      await page.goto(link({ ...PICTURE, title: 'Another picture' }))
      await page.waitForSelector('#use-kept:visible')
      await page.uncheck('#keep-files')
      await expect.poll(() => page.evaluate(keys)).toBe(0)
      await expect.poll(() => page.isHidden('#use-kept')).toBe(true)
      expect(await page.textContent('#ask-text')).toBe('This activity uses photo.png. It stays in your browser.')
      expect(await page.isChecked('#keep-files')).toBe(false)
      // Dropped by one card while another offers the file: that one's press finds it gone, and asks.
      await page.check('#keep-files')
      const other = await context.newPage()
      await other.goto(link(PICTURE))
      await other.setInputFiles('#files', png('holiday.png'))
      await expect.poll(() => other.textContent('#kept-files-text'), { timeout: 90_000 }).toBe(`Your picture is ${KEPT}`)
      const third = await context.newPage()
      await third.goto(link({ ...PICTURE, title: 'A third picture' }))
      await third.waitForSelector('#use-kept:visible')
      await other.click('#kept-files-forget')
      await expect.poll(() => other.evaluate(keys)).toBe(0)
      await third.click('#use-kept')
      await expect.poll(() => third.isHidden('#use-kept')).toBe(true)
      expect(await third.getAttribute('main', 'data-state')).toBe('asking')
      // Ticked again: it is asked for as before, and kept once given.
      await page.setInputFiles('#files', png('photo.png'))
      await expect.poll(() => page.textContent('#kept-files-text'), { timeout: 90_000 }).toBe(`Your picture is ${KEPT}`)
    } finally {
      await context.close()
    }
  })

  it('builds with the file given while a press on the kept one looks for it, and not with the kept one', async () => {
    const context = await browser.newContext()
    try {
      const first = await context.newPage()
      await first.goto(link(PICTURE))
      await first.setInputFiles('#files', png('holiday.png'))
      await expect.poll(() => first.textContent('#kept-files-text'), { timeout: 90_000 }).toBe(`Your picture is ${KEPT}`)
      await first.close()
      const page = await context.newPage()
      await page.goto(link({ ...PICTURE, title: 'Another picture' }))
      await page.waitForSelector('#use-kept:visible')
      // The copy answers when this test says so: the person has chosen another by then.
      await page.evaluate(`{
        const match = Cache.prototype.match
        const answer = new Promise((done) => { window.answer = done })
        Cache.prototype.match = async function (...asked) { await answer; return match.apply(this, asked) }
      }`)
      await page.click('#use-kept')
      await page.setInputFiles('#files', png('photo.png'))
      await page.evaluate('window.answer()')
      await page.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      await expect.poll(() => page.textContent('#kept-files-text')).toBe(`Your picture is ${KEPT}`)
    } finally {
      await context.close()
    }
  })

  it('builds with the file the parent gives, not with one this browser kept under its name', async () => {
    const context = await browser.newContext()
    try {
      // A file kept for this activity, where a card's page looks for it.
      await keptInCard(context, PICTURE, [png('photo.png')], `Your picture is ${KEPT}`)
      // Framed by a card that gives the file: the card's is the one built from, and nothing is said of a copy.
      const page = await context.newPage()
      chatPage = givingCard(link(PICTURE))
      await page.goto(CHAT)
      await page.waitForFunction(heardReady, undefined, { timeout: 90_000 })
      expect((await page.evaluate('window.heard') as { state?: string }[]).some((message) => message.state === 'asking')).toBe(false)
      await page.waitForTimeout(500)
      expect(await played(page).isHidden('#kept-files')).toBe(true)
    } finally {
      await context.close()
    }
  })

  it('waits for a file the chat is bringing, and looks in this browser\'s copy only where that does not come', async () => {
    const context = await browser.newContext()
    const bringing = (query: string) => card(PICTURE, `if (event.data.type === 'needs-files') tell({ type: 'links', links: { 'photo.png': location.origin + '/store/photo.png?${query}' }, types: { 'photo.png': 'image/png' } })`)
    stalled.length = 0
    try {
      await keptInCard(context, PICTURE, [png('photo.png')], `Your picture is ${KEPT}`)
      // The store is slow, past the moment the page waits for its parent: nothing is built from the copy meanwhile.
      let page = await context.newPage()
      chatPage = bringing('slow&stall')
      await page.goto(CHAT)
      await expect.poll(() => stalled.length, { timeout: 10_000 }).toBe(1)
      await page.waitForTimeout(2500)
      expect(await page.evaluate(heardReady)).toBe(false)
      // It comes: built from the chat's, and nothing is said of a copy.
      stalled.splice(0)[0]!.writeHead(200, { 'access-control-allow-origin': '*', 'content-type': 'application/octet-stream' }).end(HELD['photo.png'])
      await page.waitForFunction(heardReady, undefined, { timeout: 90_000 })
      await page.waitForTimeout(500)
      expect(await played(page).isHidden('#kept-files')).toBe(true)
      await page.close()
      // It does not come, each try cut off: the copy is looked in then, and the activity is built from it.
      page = await context.newPage()
      chatPage = bringing('gone&stall')
      const cut = setInterval(() => { for (const res of stalled.splice(0)) res.destroy() }, 100)
      try {
        await page.goto(CHAT)
        await page.waitForFunction(heardReady, undefined, { timeout: 90_000 })
      } finally {
        clearInterval(cut)
      }
      await expect.poll(() => played(page).textContent('#kept-files-text')).toBe(`Your picture comes ${FROM}`)
    } finally {
      await context.close()
    }
  })

  it('builds with what this browser kept once it is read, though a file from the parent began a build meanwhile', async () => {
    const context = await browser.newContext()
    try {
      await keptInCard(context, GAME, [png('fox.png'), png('owl.png'), png('hare.png')], `Your files are ${KEPT}`)
      // The copy answers slowly, and the parent gives one file while it is read: that build asks for the other two.
      await context.addInitScript(`{
        const match = Cache.prototype.match
        Cache.prototype.match = async function (request, options) {
          if (String(request.url ?? request).includes('/kept/built/')) await new Promise((done) => setTimeout(done, 1500))
          return match.call(this, request, options)
        }
      }`)
      const page = await context.newPage()
      chatPage = card(GAME, `if (event.data.type !== 'needs-files' || window.gave) return
        window.gave = true
        const bytes = Uint8Array.from(atob('${PNG}'), (char) => char.charCodeAt(0))
        setTimeout(() => tell({ type: 'files', files: [new File([bytes], 'fox.png', { type: 'image/png' })] }), 1800)`)
      await page.goto(CHAT)
      await page.waitForFunction('window.heard.some((message) => message.state === "asking")', undefined, { timeout: 30_000 })
      // The two it kept are found after that: built with them, and the question goes.
      await page.waitForFunction(heardReady, undefined, { timeout: 60_000 })
      await expect.poll(() => played(page).textContent('#kept-files-text'), { timeout: 20_000 }).toBe(`Your files come ${FROM}`)
    } finally {
      await context.close()
    }
  })

  it('takes a file the chat gives, or the person chooses, by its name over the one this browser kept for it', async () => {
    const context = await browser.newContext()
    try {
      await keptInCard(context, GAME, [png('fox.png'), png('owl.png'), png('hare.png')], `Your files are ${KEPT}`)
      const page = await context.newPage()
      chatPage = card(GAME, 'window.tell = tell')
      // Of the three it kept, the browser has dropped one: the other two are here, and the question stays for it.
      await context.addInitScript(`{
        const match = Cache.prototype.match
        Cache.prototype.match = async function (request, options) { return String(request.url ?? request).includes(encodeURIComponent('|hare.png')) ? undefined : match.call(this, request, options) }
      }`)
      await page.goto(CHAT)
      await expect.poll(() => rows(played(page)), { timeout: 30_000 }).toEqual(['here fox.png (from this browser)', 'here owl.png (from this browser)', 'needed hare.png'])
      await page.evaluate(`window.tell({ type: 'files', files: [new File([Uint8Array.from(atob('${PNG}'), (char) => char.charCodeAt(0))], 'fox.png', { type: 'image/png' })] })`)
      await expect.poll(() => rows(played(page))).toEqual(['here fox.png', 'here owl.png (from this browser)', 'needed hare.png'])
      // Unticked, the one from the copy is asked for too: the chat's own stays.
      await played(page).uncheck('#keep-files')
      await expect.poll(() => rows(played(page))).toEqual(['here fox.png', 'needed owl.png', 'needed hare.png'])
      await played(page).setInputFiles('#files', png('owl.png'))
      await expect.poll(() => rows(played(page))).toEqual(['here fox.png', 'here owl.png', 'needed hare.png'])
      expect(await played(page).isHidden('#ask-spare')).toBe(true)
      await played(page).setInputFiles('#files', png('hare.png'))
      await page.waitForFunction(heardReady, undefined, { timeout: 90_000 })
    } finally {
      await context.close()
    }
  })

  it('keeps the file the person gave where the activity plays its video from the chat, as after a whole build', async () => {
    const context = await browser.newContext()
    const BOTH = { ...META, type: 'H5P.Column', title: 'A picture and a clip', params: { content: [PICTURE.params.content[0], VIDEO.params.content[0]] } }
    try {
      const page = await context.newPage()
      chatPage = card(BOTH, `if (event.data.type === 'needs-files') tell({ type: 'links', links: { 'clip.mp4': location.origin + '/store/clip.mp4' }, types: { 'clip.mp4': 'video/mp4' } })`)
      await page.goto(CHAT)
      await played(page).waitForSelector('main[data-state="asking"]', { timeout: 30_000 })
      expect(await played(page).textContent('#ask-title')).toBe('Add your picture')
      await played(page).setInputFiles('#files', png('photo.png'))
      await page.waitForFunction(heardReady, undefined, { timeout: 90_000 })
      expect(await played(page).textContent('#meta')).toMatch(/its video plays from the chat/)
      await expect.poll(() => played(page).textContent('#kept-files-text')).toBe(`Your picture is ${KEPT}`)
    } finally {
      await context.close()
    }
  })

  it('opens the package this browser kept for the fingerprint a card\'s changes name, and asks where it kept none for it', async () => {
    const context = await browser.newContext()
    try {
      const first = await context.newPage()
      await first.goto(`${origin}/h5p/play/#package`)
      await first.waitForSelector('main[data-state="asking"]')
      expect(await first.isVisible('#keep-files-box')).toBe(true)
      await first.setInputFiles('#files', { name: 'rivers.h5p', mimeType: 'application/zip', buffer: Buffer.from(HELD['rivers.h5p']!) })
      await first.waitForSelector('main[data-state="ready"]', { timeout: 90_000 })
      await expect.poll(() => first.textContent('#kept-files-text')).toBe(`Your file is ${KEPT}`)
      await first.close()
      // A later card, with the changes the chat wrote for that file's text: it is opened with no question.
      const mark = markOf(JSON.stringify(await savedOf('rivers.h5p')))
      const retitle = [{ op: 'set', path: 'h5p.title', value: 'Changed' }]
      const second = await context.newPage()
      await second.goto(changesLink(retitle, mark))
      await second.waitForSelector('main[data-state="ready"], main[data-state="asking"]', { timeout: 90_000 })
      expect(await second.getAttribute('main', 'data-state')).toBe('ready')
      await expect.poll(() => second.textContent('#title')).toBe('Changed')
      await expect.poll(() => second.textContent('#kept-files-text')).toBe(`Your file comes ${FROM}`)
      await second.close()
      // Changes for another file's text: none is kept for it, and the person is asked.
      const third = await context.newPage()
      await third.goto(changesLink(retitle, '0a1b2c3d'))
      await third.waitForSelector('main[data-state="ready"], main[data-state="asking"]', { timeout: 90_000 })
      expect(await third.getAttribute('main', 'data-state')).toBe('asking')
      expect(await third.textContent('#ask-title')).toBe('Add your .h5p file')
    } finally {
      await context.close()
    }
  })
})
