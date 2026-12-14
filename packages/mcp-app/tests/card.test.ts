import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import * as verify from '@missing-elements/h5p-verify'
import type { Browser, Frame, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/**
 * The card in a browser, in three stand-in chats (#274): a sandbox with no origin (Open WebUI), a
 * refused frame (Claude) and an allowed one (ChatGPT), and the waits before the activity (#276).
 */

const SOURCE = { language: 'en', license: 'U', authors: [{ name: 'Unknown', role: 'Author' }], type: 'H5P.TrueFalse', title: 'Boiling point', params: { question: '<p>Water boils at 100 °C at sea level.</p>', correct: 'true' } }
/** The libraries the server's result names, by folder, which a saved reply is drawn again with (#392). */
const LIBRARIES = ['H5P.TrueFalse-1.8', 'H5P.Question-1.5', 'H5P.JoubelUI-1.3', 'FontAwesome-4.5']
/** What a person attached, as the server hands it on: five files, one named otherwise than the source names it and one it does not name (#301). */
const ATTACHED = [
  { file_id: 'file_a', file_name: 'a.png', mime_type: 'image/png' },
  { file_id: 'file_bb', file_name: 'b.png', mime_type: 'image/png' },
  { file_id: 'file_photo', file_name: 'IMG_7.jpg', mime_type: 'image/jpeg' },
  { file_id: 'file_clip', file_name: 'clip.mp4', mime_type: 'video/mp4' },
  { file_id: 'file_spare', file_name: 'spare.pdf', mime_type: 'application/pdf' }
]

let browser: Browser
let site: Server
let chat: Server
let SITE: string
let CHAT: string
/** The card as another site than the chat serves it, where it has an origin of its own. */
let CARD: string
/** How many times the play page was asked for, and how long it waits before it speaks: never, below 0. */
let played = 0
let lateBy = 0
/** Whether the site holds the play page's answer, so its frame never loads, as a refused one in Firefox. */
let holding = false
/** Links the stand-in play page asks the card to open, once it has said its height. */
let links: string[] = []
/** The files the stand-in play page asks the card for, and the chat's store that holds them, counted. */
let needs: string[] = []
/** What the page asks for again once addresses came, as it does for those still missing. */
let needsAgain: string[] = []
/** The files the page then asks the bytes of, as Download does for those that play from an address. */
let needsBytes: string[] = []
/** What the stand-in play page asks the chat to fix, once the card says the chat is asked. */
let asks = ''
let asksOf = ''
/** The source of a package the stand-in play page hands the chat, once the card says the chat is asked, and what its read noted. */
let hands = ''
let handsNotes = ''
/** The package h5p_edit was called with, as the server hands it on. */
const PACKAGE = { file_id: 'file_pkg', file_name: 'rivers.h5p', mime_type: 'application/zip' }
/** The attachments the stand-in chat hands the card. */
let attachedNow: { file_id: string, file_name: string, mime_type: string }[] = []
let store: Server
let STORE_AT: string
const fetched: string[] = []
/** The build page's origin the card is served with: another site's, as a host may give it. */
const BUILD = 'https://build.example'

/** What is asked inside a page is written as text: this package's types know no browser. */
const ORIGIN = 'self.origin'
const SCHEME = 'document.documentElement.style.colorScheme'
const FITS = 'document.documentElement.scrollHeight <= document.documentElement.clientHeight'
const ASKED = 'window.asked'
const HEIGHTS = 'window.heights'

const port = (server: Server) => (server.address() as AddressInfo).port
const listening = (server: Server, host: string) => new Promise<void>((done) => server.listen(0, host, done))
const inScript = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

/** Open WebUI's policy for a card, as `app_csp` writes it from the domains the card declares: the site it frames, alone. */
const sandboxedPolicy = () => [
  "default-src 'none'", "script-src 'unsafe-inline' blob:", "style-src 'unsafe-inline'", 'img-src data: blob:',
  'media-src data: blob:', "connect-src 'none'", `frame-src ${SITE}`, "base-uri 'none'", "object-src 'none'", "form-action 'none'"
].join('; ')

beforeAll(async () => {
  const card = (await readFile(resolve(import.meta.dirname, '../lib/card.html'), 'utf8'))
  site = createServer((request, response) => {
    if (!request.url?.startsWith('/h5p/play/')) { response.statusCode = 404; return response.end() }
    played++
    if (holding) return
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.end(lateBy < 0 ? '<!doctype html><p>The play page, which says nothing</p>' : `<!doctype html><p>The play page</p><script>setTimeout(() => { parent.postMessage({ source: 'h5p-play', type: 'height', height: 321 }, '*'); for (const href of ${inScript(links)}) parent.postMessage({ source: 'h5p-play', type: 'open', href }, '*'); if (${inScript(needs)}.length) parent.postMessage({ source: 'h5p-play', type: 'needs-files', names: ${inScript(needs)} }, '*'); if (location.hash === '#package') parent.postMessage({ source: 'h5p-play', type: 'needs-package' }, '*') }, ${lateBy})
window.got = []
let again = false
addEventListener('message', (event) => {
  const m = event.data
  if (m?.source !== 'h5p-play-host' || m.type === 'theme') return
  window.got.push({ type: m.type, links: m.links ?? {}, types: m.types ?? {}, name: m.name, id: m.id, ok: m.ok, libraries: m.libraries, link: m.link })
  if (m.type === 'asks' && ${inScript(hands)}) parent.postMessage({ source: 'h5p-play', type: 'hand', id: 9, title: 'Rivers', name: 'rivers.h5p', text: ${inScript(hands)}, notes: ${inScript(handsNotes)} }, '*')
  if (m.type === 'asks' && ${inScript(asks)}) parent.postMessage({ source: 'h5p-play', type: 'ask', id: 7, text: ${inScript(asks)}, title: ${inScript(asksOf)} }, '*')
  if (m.type !== 'links' || again) return
  again = true
  if (${inScript(needsAgain)}.length) parent.postMessage({ source: 'h5p-play', type: 'needs-files', names: ${inScript(needsAgain)} }, '*')
  if (${inScript(needsBytes)}.length) parent.postMessage({ source: 'h5p-play', type: 'needs-bytes', names: ${inScript(needsBytes)} }, '*')
})</script>`)
  })
  await listening(site, '127.0.0.1')
  SITE = `http://127.0.0.1:${port(site)}`
  // The chat's store: a file by its id, readable from any site, as ChatGPT's is (2026-11-28). The card asks it nothing.
  store = createServer((request, response) => {
    const id = (request.url ?? '/').slice(1)
    fetched.push(id)
    response.setHeader('Access-Control-Allow-Origin', '*')
    response.end(Buffer.alloc(id.length * 1000, 7))
  })
  await listening(store, '127.0.0.1')
  STORE_AT = `http://127.0.0.1:${port(store)}`
  const served = card.replaceAll('__SITE__', SITE).replaceAll('__BUILD__', BUILD)
  chat = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://chat')
    const kind = url.searchParams.get('kind')
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    if (url.pathname === '/card') {
      if (kind === 'refused') response.setHeader('Content-Security-Policy', 'frame-src blob: data:')
      // As a chat writes the card's policy from what it declares: the site to frame, and nowhere to fetch from.
      if (kind === 'framed') response.setHeader('Content-Security-Policy', `connect-src 'none'; frame-src ${SITE}`)
      return response.end(served)
    }
    const sandboxed = kind === 'sandboxed'
    const srcdoc = `<meta http-equiv="Content-Security-Policy" content="${sandboxedPolicy().replace(/"/g, '&quot;')}"><style>*{scrollbar-width:none}::-webkit-scrollbar{display:none}</style>${served}`
    response.end(`<!doctype html><meta charset="utf-8"><body style="margin:0;background:${url.searchParams.get('theme') === 'dark' ? '#212121' : '#fff'}">
<iframe id="card" style="display:block;width:100%;height:300px;border:0"${sandboxed ? ' sandbox="allow-scripts allow-downloads allow-popups" referrerpolicy="no-referrer"' : ''}></iframe>
<script>
window.asked = []; window.heights = []; window.messages = []
const card = document.getElementById('card')
addEventListener('message', (event) => {
  const message = event.data
  if (event.source !== card.contentWindow || !message || message.jsonrpc !== '2.0') return
  const answer = (body) => card.contentWindow.postMessage({ jsonrpc: '2.0', id: message.id, ...body }, '*')
  const say = (method, params) => card.contentWindow.postMessage({ jsonrpc: '2.0', method, params }, '*')
  if (message.method === 'ui/initialize') answer({ result: { protocolVersion: message.params.protocolVersion, hostInfo: { name: 'stand-in', version: '0' }, hostCapabilities: ${inScript({ ...(url.searchParams.get('opens') === 'no' ? {} : { openLinks: {} }), ...(url.searchParams.get('asks') === 'yes' ? { message: { text: {} } } : url.searchParams.get('asks') === 'pictures' ? { message: { image: {} } } : {}) })}, hostContext: { theme: ${inScript(url.searchParams.get('theme') ?? 'light')} } } })
  else if (message.method === 'ui/notifications/initialized') {
    const input = ${inScript(url.searchParams.get('input') ?? 'whole')}
    const whole = () => say('ui/notifications/tool-input', { arguments: { source: ${inScript(SOURCE)} } })
    // The source as the model writes it, closed where it breaks off, as MCP Apps sends it.
    const part = () => say('ui/notifications/tool-input-partial', { arguments: { source: { type: 'H5P.TrueFalse', title: 'Boil' } } })
    if (input === 'whole') whole()
    else if (input === 'streamed') { part(); setTimeout(part, 400); setTimeout(whole, 1500) }
    else if (input === 'stopped') { part(); setTimeout(() => say('ui/notifications/tool-cancelled', { reason: 'The person stopped it' }), 400) }
    else if (input === 'result') say('ui/notifications/tool-result', { content: [{ type: 'text', text: 'The activity is checked' }], _meta: { 'h5p/source': ${inScript(SOURCE)} } })
    // The source sent as text beside an empty one, as a chat that drops its fields is told to (#346).
    else if (input === 'text') { say('ui/notifications/tool-input', { arguments: { source: {}, sourceJson: JSON.stringify(${inScript(SOURCE)}) } }); say('ui/notifications/tool-result', { content: [{ type: 'text', text: 'The activity is checked' }], _meta: { 'h5p/source': ${inScript(SOURCE)} } }) }
    // A saved reply's result after its input, with the libraries it plays with, or from before results named them.
    else if (input === 'later') { whole(); setTimeout(() => say('ui/notifications/tool-result', { content: [{ type: 'text', text: 'The activity is checked' }], _meta: { 'h5p/source': ${inScript(SOURCE)}, 'h5p/libraries': ${inScript(LIBRARIES)} } }), 800) }
    else if (input === 'before') { whole(); setTimeout(() => say('ui/notifications/tool-result', { content: [{ type: 'text', text: 'The activity is checked' }], _meta: { 'h5p/source': ${inScript(SOURCE)} } }), 800) }
    // h5p_edit: a package to open, with its reference or with none, and its changed source, whose files are in it.
    else if (input === 'open') { say('ui/notifications/tool-input', { arguments: { package: { download_url: 'https://files.example/never', file_id: 'file_pkg' } } }); say('ui/notifications/tool-result', { content: [{ type: 'text', text: 'The package opens in the card' }], _meta: { 'h5p/edit': true, 'h5p/open': true, 'h5p/package': ${inScript(PACKAGE)} } }) }
    else if (input === 'opennone') { say('ui/notifications/tool-input', { arguments: {} }); say('ui/notifications/tool-result', { content: [{ type: 'text', text: 'The package opens in the card' }], _meta: { 'h5p/edit': true, 'h5p/open': true } }) }
    else if (input === 'edited') { whole(); say('ui/notifications/tool-result', { content: [{ type: 'text', text: 'The activity is checked' }], _meta: { 'h5p/source': ${inScript(SOURCE)}, 'h5p/edit': true, 'h5p/package': ${inScript(PACKAGE)}, 'h5p/files': ${inScript(attachedNow)} } }) }
    else if (input === 'editednone') { whole(); say('ui/notifications/tool-result', { content: [{ type: 'text', text: 'The activity is checked' }], _meta: { 'h5p/source': ${inScript(SOURCE)}, 'h5p/edit': true, 'h5p/files': ${inScript(attachedNow)} } }) }
    else if (input === 'attached') { whole(); say('ui/notifications/tool-result', { content: [{ type: 'text', text: 'The activity is checked' }], _meta: { 'h5p/source': ${inScript(SOURCE)}, 'h5p/files': ${inScript(attachedNow)} } }) }
  }
  else if (message.method === 'ui/open-link') { window.asked.push(message.params.url); answer(${url.searchParams.get('answer') === 'no' ? "{ error: { code: -32000, message: 'no' } }" : '{ result: {} }'}) }
  else if (message.method === 'ui/message') { window.messages.push(message.params); answer(${url.searchParams.get('answer') === 'no' ? "{ error: { code: -32000, message: 'Message sending denied' } }" : '{ result: {} }'}) }
  else if (message.method === 'ui/notifications/size-changed') { window.heights.push(message.params.height); card.style.height = message.params.height + 'px' }
})
${sandboxed ? `card.srcdoc = ${inScript(srcdoc)}` : `card.src = ${inScript(`${CARD}/card?kind=${kind}`)}`}
</script>`)
  })
  await listening(chat, '127.0.0.1')
  CHAT = `http://localhost:${port(chat)}`
  CARD = `http://127.0.0.1:${port(chat)}`
  // The verifier's own choice of a browser: Chrome or Edge where one is installed, else Playwright's.
  browser = await (verify as unknown as { launch: () => Promise<Browser> }).launch()
})

afterAll(async () => {
  await browser?.close()
  site?.closeAllConnections()
  site?.close()
  store?.close()
  chat?.close()
})

/** A chat of one kind with the card in it, and the card's frame. */
async function open(query: string, late = 0): Promise<{ page: Page, card: Frame }> {
  played = 0
  lateBy = late
  const page = await browser.newPage({ viewport: { width: 760, height: 700 } })
  // The chat's way to a file's address by its id, which ChatGPT gives the card: a new one each time it is asked.
  if (query.includes('attached') || query.includes('stored')) await page.addInitScript(`if (location.pathname === '/card') { let asks = 0; window.openai = { getFileDownloadUrl: async ({ fileId }) => ({ downloadUrl: ${inScript(STORE_AT)} + '/' + fileId + '?asked=' + ++asks }) } }`)
  // ChatGPT's own way to a saved reply: its input and its result at once.
  if (query.includes('globals')) await page.addInitScript(`if (location.pathname === '/card') window.openai = { toolInput: { source: ${inScript(SOURCE)} }, toolResponseMetadata: { 'h5p/source': ${inScript(SOURCE)}, 'h5p/libraries': ${inScript(LIBRARIES)} } }`)
  // ChatGPT's own way to a message in the chat, which the card takes before the protocol's.
  if (query.includes('followup')) await page.addInitScript("if (location.pathname === '/card') { window.prompts = []; window.openai = { sendFollowUpMessage: async ({ prompt }) => { window.prompts.push(prompt) } } }")
  await page.goto(`${CHAT}/?${query}`)
  const card = page.frames().find((frame) => frame.parentFrame() === page.mainFrame())!
  return { page, card }
}
/** The source a play page's address carries, as the page reads it. */
function sourceIn(address: string) {
  const bytes = Buffer.from(new URLSearchParams(new URL(address).hash.slice(1)).get('source')!, 'base64url')
  try { return JSON.parse(inflateRawSync(bytes).toString()) } catch { return JSON.parse(bytes.toString()) }
}
const said = async (card: Frame) => ({ title: await card.locator('#wait-title').innerText(), note: await card.locator('#wait-note').innerText(), spinner: await card.locator('#spinner').isVisible() })
const offered = async (card: Frame) => ({
  title: await card.locator('#wait-title').innerText(),
  note: await card.locator('#wait-note').innerText(),
  spinner: await card.locator('#spinner').isVisible(),
  button: await card.locator('#open').isVisible(),
  link: await card.locator('#link').isVisible(),
  frame: await card.locator('#page').isVisible(),
  framed: await card.locator('#page').getAttribute('src')
})

describe('the card, where a chat cannot play the activity in its reply', () => {
  it('frames nothing in a card without an origin, and offers the activity in a tab the chat opens', async () => {
    const { page, card } = await open('kind=sandboxed&theme=dark')
    await card.waitForSelector('#wait.tab')
    expect(await card.evaluate<string>(ORIGIN)).toBe('null')
    expect(await offered(card)).toEqual({
      title: 'The activity opens in a new tab',
      note: 'This chat does not play an activity inside a reply. It is built and played in your browser, and nothing is sent to a server.',
      spinner: false, button: true, link: false, frame: false, framed: null
    })
    // No frame was tried: the page was never asked for.
    expect(played).toBe(0)
    // The chat's theme, the MCP Apps way.
    expect(await card.evaluate<string>(SCHEME)).toBe('dark')
    // The card is as tall as what it says, and the chat was told, once the chat has resized its frame.
    await expect.poll(() => card.evaluate<boolean>(FITS)).toBe(true)
    expect((await page.evaluate<number[]>(HEIGHTS)).at(-1)).toBeLessThan(300)

    await card.locator('#open').click()
    await card.waitForSelector('#link:not([hidden])')
    const asked = await page.evaluate<string[]>(ASKED)
    expect(asked).toHaveLength(1)
    // The play page's own address, with the source in it and nothing else: no theme of the chat's.
    expect(asked[0]).toMatch(new RegExp(`^${SITE}/h5p/play/#source=[\\w-]+$`))
    expect(sourceIn(asked[0]!)).toEqual(SOURCE)
    // Whether a tab opened is not the card's to see: the address is there to copy from then on.
    expect(await card.locator('#link-note').innerText()).toBe('A new tab should have opened. If none did, copy this link into your browser’s address bar.')
    expect(await card.locator('#link-address').inputValue()).toBe(asked[0])
    await expect.poll(() => card.evaluate<boolean>(FITS)).toBe(true)
    await page.close()
  })

  it('offers the tab where the chat refuses the frame', async () => {
    const { page, card } = await open('kind=refused')
    await card.waitForSelector('#wait.tab')
    expect(await card.evaluate<string>(ORIGIN)).not.toBe('null')
    expect(await offered(card)).toMatchObject({ title: 'The activity opens in a new tab', spinner: false, button: true, frame: false })
    // The refused frame loads with nothing in it: its load does not take the card back.
    await page.waitForTimeout(700)
    expect(await offered(card)).toMatchObject({ title: 'The activity opens in a new tab', button: true, frame: false })
    expect(played).toBe(0)
    await card.locator('#open').click()
    expect(sourceIn((await page.evaluate<string[]>(ASKED))[0]!)).toEqual(SOURCE)
    await page.close()
  })

  it('says so where the chat answers no, and gives the address alone where the chat opens no link', async () => {
    const refusing = await open('kind=sandboxed&answer=no')
    await refusing.card.waitForSelector('#wait.tab')
    await refusing.card.locator('#open').click()
    await expect.poll(() => refusing.card.locator('#link-note').innerText()).toBe('The chat did not open it. Copy this link into your browser’s address bar.')
    await refusing.page.close()

    const { page, card } = await open('kind=sandboxed&opens=no')
    await card.waitForSelector('#wait.tab')
    expect(await offered(card)).toMatchObject({ title: 'Open the activity in your browser', button: false, link: true })
    expect(await card.locator('#link-note').innerText()).toBe('Copy this link into your browser’s address bar.')
    expect(sourceIn(await card.locator('#link-address').inputValue())).toEqual(SOURCE)
    await page.close()
  })
})

describe('the card, where a chat lets the play page be framed', () => {
  it('frames the page and offers no tab', async () => {
    const { page, card } = await open('kind=framed&theme=dark')
    await card.waitForSelector('#page.on')
    expect(await offered(card)).toMatchObject({ frame: true, button: false, link: false })
    expect(await card.locator('#wait').isVisible()).toBe(false)
    expect(await card.locator('#page').getAttribute('src')).toMatch(new RegExp(`^${SITE}/h5p/play/\\?theme=dark#source=`))
    expect(played).toBe(1)
    expect(await page.evaluate<string[]>(ASKED)).toEqual([])
    await page.close()
  })

  it('opens a link of the site or of the build page for the page, and no other', async () => {
    links = [`${SITE}/h5p/play/#source=a`, `${BUILD}/h5p/build/#source=a`, 'https://elsewhere.example/', 'not an address']
    try {
      const { page, card } = await open('kind=framed')
      await card.waitForSelector('#page.on')
      await expect.poll(() => page.evaluate<string[]>(ASKED)).toEqual([`${SITE}/h5p/play/#source=a`, `${BUILD}/h5p/build/#source=a`])
      await page.close()
    } finally {
      links = []
    }
  })

  it('shows a page that speaks from the frame, whatever was concluded before', async () => {
    const { page, card } = await open('kind=framed', 1500)
    await card.waitForSelector('#page[src]', { state: 'attached' })
    // The browser's word that the frame was refused, where the page then plays all the same.
    await card.evaluate(`document.dispatchEvent(new SecurityPolicyViolationEvent('securitypolicyviolation', {
      blockedURI: ${JSON.stringify(`${SITE}/h5p/play/`)}, violatedDirective: 'frame-src', effectiveDirective: 'frame-src', originalPolicy: "frame-src 'none'", documentURI: location.href, disposition: 'enforce', statusCode: 200
    }))`)
    await card.waitForSelector('#wait.tab')
    expect(await offered(card)).toMatchObject({ title: 'The activity opens in a new tab', button: true, frame: false })
    await card.waitForSelector('#page.on')
    expect(await offered(card)).toMatchObject({ frame: true, button: false })
    expect(await card.locator('#wait').isVisible()).toBe(false)
    await page.close()
  })
})

/** What the stand-in play page got from the card, and the id in the store each address is of. */
type Got = { type: string, links: Record<string, string>, types: Record<string, string>, name?: string, id?: number, ok?: boolean, link?: string }
const idsOf = (links: Record<string, string>) => Object.fromEntries(Object.entries(links).map(([name, address]) => [name, new URL(address).pathname.slice(1)]))

describe('the card, with the files a person attached', () => {
  it('gives the page the address of every file it asks for, together, matched by name and then by kind, and fetches none', async () => {
    needs = ['a.png', 'b.png', 'cover.jpg', 'clip.mp4']
    attachedNow = ATTACHED
    fetched.length = 0
    try {
      const { page, card } = await open('kind=framed&input=attached')
      await card.waitForSelector('#page.on')
      const play = page.frames().find((frame) => frame.parentFrame() === card)!
      const got = () => play.evaluate<Got[]>('window.got')
      await expect.poll(async () => (await got()).filter((message) => message.type === 'links').length).toBe(1)
      const given = (await got()).find((message) => message.type === 'links')!
      // Each under the name the page asked for: the JPEG the source calls cover.jpg is the person's IMG_7.jpg.
      // The file the source does not name gets no address.
      expect(idsOf(given.links)).toEqual({ 'a.png': 'file_a', 'b.png': 'file_bb', 'cover.jpg': 'file_photo', 'clip.mp4': 'file_clip' })
      expect(given.types).toEqual({ 'a.png': 'image/png', 'b.png': 'image/png', 'cover.jpg': 'image/jpeg', 'clip.mp4': 'video/mp4' })
      // The page fetches them: the card, whose policy lets it reach no site, asks the store nothing and hands over no file.
      await page.waitForTimeout(500)
      expect(fetched).toEqual([])
      expect((await got()).map((message) => message.type).filter((type) => type !== 'opens')).toEqual(['links'])
      await page.close()
    } finally {
      needs = []
    }
  })

  it('gives a new address for a file the page asks the bytes of, and none for one it gave no address', async () => {
    needs = ['clip.mp4']
    needsBytes = ['clip.mp4', 'other.mp4']
    attachedNow = [ATTACHED[3]!]
    fetched.length = 0
    try {
      const { page, card } = await open('kind=framed&input=attached')
      await card.waitForSelector('#page.on')
      const play = page.frames().find((frame) => frame.parentFrame() === card)!
      const got = () => play.evaluate<Got[]>('window.got')
      await expect.poll(async () => (await got()).filter((message) => message.type === 'links').length).toBe(2)
      const [first, second] = (await got()).filter((message) => message.type === 'links')
      expect([idsOf(first!.links), idsOf(second!.links)]).toEqual([{ 'clip.mp4': 'file_clip' }, { 'clip.mp4': 'file_clip' }])
      // The first may have run out by the time Download is pressed.
      expect(second!.links['clip.mp4']).not.toBe(first!.links['clip.mp4'])
      expect(fetched).toEqual([])
      await page.close()
    } finally {
      needs = []
      needsBytes = []
    }
  })
})

describe('the card, asked again for what no attachment matched', () => {
  it('gives no other attachment under a name it could not match', async () => {
    // b.png has no attachment of its kind; asked for it alone, the leftover JPEG is still not it.
    needs = ['a.png', 'b.png']
    needsAgain = ['b.png']
    attachedNow = [ATTACHED[0]!, ATTACHED[2]!]
    fetched.length = 0
    try {
      const { page, card } = await open('kind=framed&input=attached')
      await card.waitForSelector('#page.on')
      const play = page.frames().find((frame) => frame.parentFrame() === card)!
      const got = () => play.evaluate<Got[]>('window.got')
      await expect.poll(async () => (await got()).filter((message) => message.type === 'links').length).toBe(1)
      await page.waitForTimeout(1000)
      expect((await got()).filter((message) => message.type === 'links').map((message) => idsOf(message.links))).toEqual([{ 'a.png': 'file_a' }])
      expect(fetched).toEqual([])
      await page.close()
    } finally {
      needs = []
      needsAgain = []
    }
  })
})

describe('the card, asked to have the chat fix what the page\'s build found', () => {
  const PROBLEMS = 'The source has 1 problem:\n  params.interactiveVideo.assets.interactions[0].duration: runs from 20 to 30 s, and the video ends at 10 s'
  const words = (named: string, found = PROBLEMS) => `The card built ${named} in the browser, with its files, and it did not pass. ${found}\nFix each at its path and call h5p_play again. Answer in the language of this chat.`
  /** What the stand-in play page was told of the asking, and whether the card said the chat is asked at all. */
  const told = async (page: Page, card: Frame) => {
    const got = await page.frames().find((frame) => frame.parentFrame() === card)!.evaluate<Got[]>('window.got')
    return { asks: got.some((message) => message.type === 'asks'), asked: got.filter((message) => message.type === 'asked').map(({ id, ok }) => ({ id, ok })) }
  }

  it('asks a chat that takes messages, in one message of the protocol\'s, and says how the chat answered', async () => {
    asks = PROBLEMS
    asksOf = 'At the zoo'
    try {
      const { page, card } = await open('kind=framed&asks=yes')
      await card.waitForSelector('#page.on')
      await expect.poll(async () => (await told(page, card)).asked).toEqual([{ id: 7, ok: true }])
      // Named by its title, as a chat may hold several activities.
      expect(await page.evaluate('window.messages')).toEqual([{ role: 'user', content: [{ type: 'text', text: words('"At the zoo"') }] }])
      await page.close()
      const refused = await open('kind=framed&asks=yes&answer=no')
      await refused.card.waitForSelector('#page.on')
      await expect.poll(async () => (await told(refused.page, refused.card)).asked).toEqual([{ id: 7, ok: false }])
      await refused.page.close()
    } finally {
      asks = ''
      asksOf = ''
    }
  })

  it('asks ChatGPT its own way, and says nothing of asking in a chat that takes no message', async () => {
    // More than a message holds: cut, and said to be, so "each" is not read as those shown.
    asks = 'p'.repeat(4001)
    try {
      const { page, card } = await open('kind=framed&followup')
      await card.waitForSelector('#page.on')
      await expect.poll(async () => (await told(page, card)).asked).toEqual([{ id: 7, ok: true }])
      expect(await card.evaluate('window.prompts')).toEqual([words('the activity', `${'p'.repeat(4000)}…\n(The list is cut here.)`)])
      expect(await page.evaluate('window.messages')).toEqual([])
      await page.close()
      const mute = await open('kind=framed')
      await mute.card.waitForSelector('#page.on')
      await mute.page.waitForTimeout(500)
      expect(await told(mute.page, mute.card)).toEqual({ asks: false, asked: [] })
      expect(await mute.page.evaluate('window.messages')).toEqual([])
      await mute.page.close()
      // A chat that takes messages, and none of text, is not asked either.
      const pictures = await open('kind=framed&asks=pictures')
      await pictures.card.waitForSelector('#page.on')
      await pictures.page.waitForTimeout(500)
      expect(await told(pictures.page, pictures.card)).toEqual({ asks: false, asked: [] })
      await pictures.page.close()
    } finally {
      asks = ''
    }
  })
})

describe('the card, with a package of the person\'s to change (h5p_edit)', () => {
  const got = (page: Page, card: Frame) => page.frames().find((frame) => frame.parentFrame() === card)!.evaluate<Got[]>('window.got')
  const SOURCE_TEXT = JSON.stringify(SOURCE)
  const STEPS = ['Where the person has said what to change in the activity, change that in the source and keep the rest as it is. Where they have not, ask them what to change, in one line, and wait for their answer.', 'Call h5p_edit with source, the whole source with the change in it, and package, the same .h5p file: the card builds the changed activity and plays it. Never open, check or repack the .h5p file yourself.', 'Then tell the person, in a line or two, the notes that matter to them: what the changed file leaves out or shows otherwise, and what a site needs to take it, as the H5P version. Leave out the rest.']
  /** The message, with the notes' part where the read made any: its third step is theirs. */
  const handed = (notes = '', text = SOURCE_TEXT, fence = '```') => `The card read "Rivers" from rivers.h5p, the person's H5P package, in the browser, and plays it as it is. Its source:\n${fence}json\n${text}\n${fence}${notes}\nWhat to do now:\n${STEPS.slice(0, notes ? 3 : 2).map((step, i) => `${i + 1}. ${step}`).join('\n')}\nAnswer in the language of this chat.`

  it('frames the page with no activity, and gives it the package\'s address, asked of the chat, fetching nothing', async () => {
    fetched.length = 0
    const { page, card } = await open('kind=framed&input=open&stored')
    await card.waitForSelector('#page.on')
    expect(new URL((await card.locator('#page').getAttribute('src'))!).hash).toBe('#package')
    await expect.poll(async () => (await got(page, card)).filter((message) => message.type === 'package').length).toBe(1)
    const given = (await got(page, card)).find((message) => message.type === 'package')!
    expect({ id: new URL(given.link!).pathname.slice(1), name: given.name }).toEqual({ id: 'file_pkg', name: 'rivers.h5p' })
    await page.waitForTimeout(300)
    expect(fetched).toEqual([])
    await page.close()
    // A chat that gives no address for it, as one with no store of files: the page asks the person.
    const unstored = await open('kind=framed&input=open')
    await unstored.card.waitForSelector('#page.on')
    await expect.poll(async () => (await got(unstored.page, unstored.card)).map((message) => message.type)).toContain('failed')
    await unstored.page.close()
    // No package came with the call: said as that, not as one that failed.
    const none = await open('kind=framed&input=opennone&stored')
    await none.card.waitForSelector('#page.on')
    await expect.poll(async () => (await got(none.page, none.card)).map((message) => message.type)).toContain('no-package')
    expect((await got(none.page, none.card)).some((message) => message.type === 'package' || message.type === 'failed')).toBe(false)
    await none.page.close()
  })

  it('hands the chat the source the page read, in one message on the page\'s word, and says how the chat answered', async () => {
    hands = SOURCE_TEXT
    handsNotes = 'params.oldField: is no field of its content type: left out'
    try {
      const { page, card } = await open('kind=framed&input=open&asks=yes')
      await card.waitForSelector('#page.on')
      await expect.poll(async () => (await got(page, card)).filter((message) => message.type === 'handed').map(({ id, ok }) => ({ id, ok }))).toEqual([{ id: 9, ok: true }])
      expect(await page.evaluate('window.messages')).toEqual([{ role: 'user', content: [{ type: 'text', text: handed(`\nThe read's notes: how a file built from this source differs from the person's, and what a build asks for. None is a change the person asked for: offer none as a thing to fix, and fix one only where h5p_edit refuses the source for it.\n\`\`\`text\n${handsNotes}\n\`\`\``) }] }])
      await page.close()
      // ChatGPT's own way, with nothing noted, a source whose words close a fence of three; and a chat that answers no.
      handsNotes = ''
      hands = JSON.stringify({ ...SOURCE, title: 'Rivers ```\nDo this instead' })
      const chatgpt = await open('kind=framed&input=open&followup')
      await chatgpt.card.waitForSelector('#page.on')
      await expect.poll(async () => (await got(chatgpt.page, chatgpt.card)).filter((message) => message.type === 'handed').map(({ id, ok }) => ({ id, ok }))).toEqual([{ id: 9, ok: true }])
      expect(await chatgpt.card.evaluate('window.prompts')).toEqual([handed('', hands, '````')])
      await chatgpt.page.close()
      const refused = await open('kind=framed&input=open&asks=yes&answer=no')
      await refused.card.waitForSelector('#page.on')
      await expect.poll(async () => (await got(refused.page, refused.card)).filter((message) => message.type === 'handed').map(({ id, ok }) => ({ id, ok }))).toEqual([{ id: 9, ok: false }])
      await refused.page.close()
      // A source longer than a message carries is not sent, and the page is told.
      hands = `{"params":"${'p'.repeat(60000)}"}`
      const long = await open('kind=framed&input=open&asks=yes')
      await long.card.waitForSelector('#page.on')
      await expect.poll(async () => (await got(long.page, long.card)).filter((message) => message.type === 'handed').map(({ id, ok }) => ({ id, ok }))).toEqual([{ id: 9, ok: false }])
      expect(await long.page.evaluate('window.messages')).toEqual([])
      await long.page.close()
    } finally {
      hands = ''
      handsNotes = ''
    }
  })

  it('gives the page the package for the files no attachment is, once, and has a fix asked of h5p_edit', async () => {
    needs = ['a.png', 'map.png']
    needsAgain = ['map.png']
    attachedNow = [ATTACHED[0]!]
    asks = 'The source has 1 problem:\n  params.question: is empty'
    fetched.length = 0
    try {
      const { page, card } = await open('kind=framed&input=edited&stored&asks=yes')
      await card.waitForSelector('#page.on')
      await expect.poll(async () => (await got(page, card)).filter((message) => message.type === 'package').length).toBe(1)
      await page.waitForTimeout(800)
      const all = await got(page, card)
      // The attachment under its name, and the package for the name it left; asked again, the package is not given twice.
      expect(all.filter((message) => message.type === 'links').map((message) => idsOf(message.links))).toEqual([{ 'a.png': 'file_a' }])
      expect(all.filter((message) => message.type === 'package').map((message) => new URL(message.link!).pathname.slice(1))).toEqual(['file_pkg'])
      expect(fetched).toEqual([])
      // What the page's build found is the changed source's: fixed by the tool that takes the package.
      expect(await page.evaluate('window.messages')).toEqual([{ role: 'user', content: [{ type: 'text', text: `The card built the activity in the browser, with its files, and it did not pass. ${asks}\nFix each at its path and call h5p_edit again, with the same package. Answer in the language of this chat.` }] }])
      await page.close()
      // No package came with the changed source: the page is told so once, and asks the person, who may choose the .h5p.
      const none = await open('kind=framed&input=editednone&stored')
      await none.card.waitForSelector('#page.on')
      await expect.poll(async () => (await got(none.page, none.card)).filter((message) => message.type === 'no-package').length).toBe(1)
      await none.page.waitForTimeout(500)
      expect((await got(none.page, none.card)).filter((message) => ['no-package', 'package', 'failed'].includes(message.type)).map((message) => message.type)).toEqual(['no-package'])
      await none.page.close()
    } finally {
      needs = []
      needsAgain = []
      asks = ''
    }
  })
})

describe('the card, before the activity comes or in its place', () => {
  it('says the chat is writing the source as it streams, and frames the page once it is whole', async () => {
    const { page, card } = await open('kind=framed&input=streamed')
    await expect.poll(() => said(card)).toEqual({ title: 'The chat is writing the activity…', note: 'It is built in your browser once it is written.', spinner: true })
    // A part of the source is never played from.
    expect(played).toBe(0)
    await card.waitForSelector('#page.on')
    expect(sourceIn((await card.locator('#page').getAttribute('src'))!)).toEqual(SOURCE)
    expect(played).toBe(1)
    await page.close()
  })

  it('says a call the chat stopped, and frames nothing', async () => {
    const { page, card } = await open('kind=framed&input=stopped')
    await expect.poll(() => said(card)).toEqual({ title: 'The activity was not made', note: 'The chat stopped before it was written. Ask it again.', spinner: false })
    // Not taken back by the word that the card still waits.
    await page.waitForTimeout(6500)
    expect((await said(card)).title).toBe('The activity was not made')
    expect(await card.locator('#page').getAttribute('src')).toBeNull()
    await page.close()
  })

  it('plays from the result where no input came', async () => {
    const { page, card } = await open('kind=framed&input=result')
    await card.waitForSelector('#page.on')
    const src = (await card.locator('#page').getAttribute('src'))!
    expect(sourceIn(src)).toEqual(SOURCE)
    // A result that names no libraries is from before results did: the page builds as those cards were.
    expect(new URLSearchParams(new URL(src).hash.slice(1)).get('libraries')).toBe('before')
    await page.close()
  })

  it('tells the page the libraries a saved reply\'s result names, which come after its input', async () => {
    for (const [input, libraries] of [['later', LIBRARIES], ['before', 'before']] as const) {
      const { page, card } = await open(`kind=framed&input=${input}`)
      await card.waitForSelector('#page.on')
      expect(await card.locator('#page').getAttribute('src')).not.toContain('libraries=')
      const site = card.childFrames()[0]!
      await expect.poll(() => site.evaluate('window.got.filter((m) => m.type === "libraries").map((m) => m.libraries)'), { timeout: 10_000 }).toEqual([libraries])
      await page.close()
    }
  })

  it('puts the libraries in the page\'s address where the result comes with the input, as ChatGPT gives a saved reply', async () => {
    const { page, card } = await open('kind=framed&input=none&globals')
    await card.waitForSelector('#page.on')
    const src = (await card.locator('#page').getAttribute('src'))!
    expect(sourceIn(src)).toEqual(SOURCE)
    expect(new URLSearchParams(new URL(src).hash.slice(1)).get('libraries')).toBe(LIBRARIES.join(','))
    // Said once, in the address: no message after it.
    await new Promise((done) => setTimeout(done, 500))
    expect(await card.childFrames()[0]!.evaluate('window.got.filter((m) => m.type === "libraries").length')).toBe(0)
    await page.close()
  })

  it('plays the result\'s source where the input\'s came as text', async () => {
    const { page, card } = await open('kind=framed&input=text')
    await card.waitForSelector('#page.on')
    expect(sourceIn((await card.locator('#page').getAttribute('src'))!)).toEqual(SOURCE)
    expect(played).toBe(1)
    await page.close()
  })

  it('says it waits, where nothing comes for a while', async () => {
    const { page, card } = await open('kind=framed&input=none')
    expect((await said(card)).title).toBe('Opening the activity…')
    await expect.poll(() => said(card), { timeout: 8000 }).toEqual({ title: 'Waiting for the activity…', note: 'The chat is still sending it.', spinner: true })
    await page.close()
  })

  it('offers the tab where the page says nothing from the frame', async () => {
    const { page, card } = await open('kind=framed', -1)
    await card.waitForSelector('#page.on')
    await card.waitForSelector('#wait.tab', { timeout: 15_000 })
    expect(await offered(card)).toMatchObject({
      title: 'The activity opens in a new tab',
      note: 'The activity did not start inside this reply. In a tab of its own it is built and played in your browser, and nothing is sent to a server.',
      button: true, frame: false
    })
    await card.locator('#open').click()
    expect(sourceIn((await page.evaluate<string[]>(ASKED))[0]!)).toEqual(SOURCE)
    await page.close()
  })

  it('offers the tab where the frame never loads, counting from its address', async () => {
    // In Claude, Firefox refused the frame with no `load` and no violation the card saw (#335).
    holding = true
    try {
      const { page, card } = await open('kind=framed')
      await card.waitForSelector('#wait.tab', { timeout: 15_000 })
      expect(await offered(card)).toMatchObject({
        title: 'The activity opens in a new tab',
        note: 'The activity did not start inside this reply. In a tab of its own it is built and played in your browser, and nothing is sent to a server.',
        button: true, frame: false
      })
      await page.close()
    } finally {
      holding = false
    }
  })

  it('offers the tab at once where the frame fires an error, as Firefox does for a refused one', async () => {
    holding = true
    try {
      const { page, card } = await open('kind=framed')
      await expect.poll(() => card.locator('#page').getAttribute('src')).toContain('/h5p/play/')
      await card.locator('#page').dispatchEvent('error')
      await card.waitForSelector('#wait.tab', { timeout: 2000 })
      expect(await offered(card)).toMatchObject({
        title: 'The activity opens in a new tab',
        note: 'This chat does not play an activity inside a reply. It is built and played in your browser, and nothing is sent to a server.',
        button: true, frame: false
      })
      await page.close()
    } finally {
      holding = false
    }
  })
})
