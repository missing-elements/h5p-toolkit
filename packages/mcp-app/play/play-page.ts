import '@missing-elements/h5p-offline-player'
import { buildPackage, changedPackage, openPack, packageFiles, readPackage, readSaved, SourceError, videoHost, withoutLibraries } from '@missing-elements/h5p-author/browser'
import { pack as installPack } from '@missing-elements/h5p-libraries/install'
import { pack } from '@missing-elements/h5p-libraries'
import { earlier } from '@missing-elements/h5p-libraries/earlier'
import { runtime } from '@missing-elements/h5p-runtime'
import { MADE_BEFORE, pinned, type Packs } from './libraries'
import { MARK, applyChanges, checkChanges, findingsOf, markOf, viewOf, type Change, type Saved } from '../lib/changes.mjs'
import { frameRead } from './frame'
import { keepHosts, keptHosts } from './kept'
import { KEPT_DAYS, askCopy, canKeep, forgetKept, keepBuilt, keepPackage, keeps, keptFor, keptNamed, keptPackage, keyOf, setKeeps } from './kept-files'
import { bareName, baseName, beforeHosts, changesFromFragment, compactSource, fragmentFromSource, fragmentWithLinks, kindOf, librariesFrom, librariesFromFragment, librariesOfSource, linksFromFragment, matchFiles, matchNamed, namedFiles, packageName, parseSource, sameKind, sized, sourceFromFragment, videoHosts, type Problem } from './source'

// The play page: a link's `#source=` built and played in the browser, for a chat app's card to
// frame. Its rules and the reasons are in design/mcp.md, *The play page*.

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const main = $('main')
const status = $('status')
const label = $('label')
const note = $('note')
const progress = $('progress')
const progressBar = $('progress-bar')
const instead = $<HTMLButtonElement>('instead')
const loader = $('loader')
const filesBox = $('files-box')
const askTitle = $('ask-title')
const askText = $('ask-text')
const choose = $<HTMLButtonElement>('choose')
const filesInput = $<HTMLInputElement>('files')
const askDrop = $('ask-drop')
const askList = $('ask-list')
const askSpare = $('ask-spare')
const askSpareText = $('ask-spare-text')
const askSpareList = $('ask-spare-list')
const oneInput = $<HTMLInputElement>('one-file')
const useKept = $<HTMLButtonElement>('use-kept')
const keepFilesBox = $('keep-files-box')
const keepFiles = $<HTMLInputElement>('keep-files')
const keptFilesBox = $('kept-files')
const keptFilesText = $('kept-files-text')
const keptFilesForget = $<HTMLButtonElement>('kept-files-forget')
const errorBox = $('error')
const savedBox = $('saved')
const savedText = $('saved-text')
const savedStay = $<HTMLButtonElement>('saved-stay')
const savedPlay = $<HTMLButtonElement>('saved-play')
const elsewhereBox = $('elsewhere')
const elsewhereTitle = $('elsewhere-title')
const elsewhereText = $('elsewhere-text')
const elsewhereOpen = $<HTMLAnchorElement>('elsewhere-open')
const elsewhereNote = $('elsewhere-note')
const elsewhereAddress = $<HTMLInputElement>('elsewhere-address')
const elsewhereCopy = $<HTMLButtonElement>('elsewhere-copy')
const ownBox = $('own')
const ownText = $('own-text')
const ownOpen = $<HTMLButtonElement>('own-open')
const outsideBox = $('outside')
const outsideTitle = $('outside-title')
const outsideText = $('outside-text')
const outsideLoad = $<HTMLButtonElement>('outside-load')
const outsideAlwaysBox = $('outside-always-box')
const outsideAlways = $<HTMLInputElement>('outside-always')
const outsideAlwaysText = $('outside-always-text')
const keptBox = $('kept')
const keptText = $('kept-text')
const keptAsk = $<HTMLButtonElement>('kept-ask')
const errorTitle = $('error-title')
const errorText = $('error-text')
const fix = $<HTMLAnchorElement>('fix')
const chatAsk = $<HTMLButtonElement>('ask')
const rebuild = $<HTMLButtonElement>('rebuild')
const playerBox = $('player-box')
const title = $('title')
const meta = $('meta')
const download = $<HTMLAnchorElement>('download')
const downloadLabel = $('download-label')
const bareBox = $('bare-box')
const bareInput = $<HTMLInputElement>('bare')
const keepBox = $('keep')
const keepLabel = $('keep-label')
const keepProgress = $('keep-progress')
const keepBar = $('keep-bar')
const keepInstead = $<HTMLButtonElement>('keep-instead')
const keepAsk = $<HTMLButtonElement>('keep-ask')
const announcer = document.querySelector<HTMLElement>('[data-status="page"]')
const edit = $<HTMLAnchorElement>('edit')
const hand = $<HTMLButtonElement>('hand')
const feedback = $<HTMLAnchorElement>('feedback')
const feedbackLabel = $('feedback-label')
const rate = $('rate')
const rateSaid = $('rate-said')
const rateAnswersBox = $('rate-answers')
const rateAnswers = [...rateAnswersBox.querySelectorAll<HTMLButtonElement>('button')]
const player = $('player') as HTMLElementTagNameMap['h5p-player']
player.runtime = runtime
// Untrusted, as every package plays, with its libraries from this page's own copy of the pack, or
// from the folders earlier packs had, where the card was made with one (`packsFor`).
player.pack = pack

type State = 'building' | 'fetching' | 'asking' | 'ready' | 'error' | 'elsewhere' | 'saved' | 'own' | 'outside'
type Opened = Awaited<ReturnType<typeof openPack>>
/** Each pack, opened at the first build with it and kept for the next, which a file chosen later starts. */
const opened = new Map<Packs['install'], Promise<Opened>>()
const openedPack = (packs: Packs): Promise<Opened> => opened.get(packs.install) ?? opened.set(packs.install, openPack(packs.install)).get(packs.install)!
const CURRENT: Packs = { play: pack, install: installPack }
/** The libraries the card says it was made with: their folders, `before` for a card made before cards said, or nothing yet. */
let madeWith = librariesFromFragment(location.hash)
/** Whether this pack refused the source of a card that said nothing, so that it is built as the cards before were. */
let triedBefore = false
/** The packs the last build began with, and those pinned for the folders last asked. */
let builtWith: Packs | null = null
let lastPinned: { key: string, packs: Packs } | null = null
/** The source the link carries, once read, and the files it names. */
let source: unknown
let wanted: string[] = []
/** The files given so far, by name. */
const chosen = new Map<string, File>()
/** The names of those the person chose themselves: one from the chat does not take their place. */
const own = new Set<string>()
/** The file the person gave for a path the source names, whatever the file is called: their word, where a name does not say it. */
const placed = new Map<string, File>()
/** The files given under names the source does not use, as the question lists them: the person says which each is. */
let spares: File[] = []
/** The path a file is being chosen for, from its row of the question. */
let picking: string | null = null
/** What is said once above the question, of a choice that was not taken. */
let saidOfChoice = ''
/** What the question says of a file the chat did not bring, until the person gives one: a question asked again keeps it. */
let notFetched = ''
/** Each picture given, small, as the question shows it: read once, and let go when the activity plays. */
const shown = new Map<File, Promise<ImageBitmap | null>>()
/** The files the person gave, or let be used from this browser's copy: those are kept there, never one the chat gave. */
const ownFiles = new Set<File>()
/** The files this browser kept under a name the source uses, by path: offered, and used on the person's press. */
const offered = new Map<string, File>()
/** The paths whose file came from this browser's copy. */
const fromBrowser = new Set<string>()
/** The paths the copy was looked in for: once each. */
const looked = new Set<string>()
/** The source's key in the copy, once the source is read. */
let sourceKey: Promise<string> | null = null
/** The address of the package last built, given back when the next one replaces it. */
let packageUrl: string | null = null
/** Counts builds, so that one overtaken by a newer one shows nothing. */
let builds = 0
/** The missing names the parent was last told, so that it is told again only when they change. */
let told = ''
/** The addresses the parent gave for files it holds, by name: played from there, none of their bytes read. */
const links = new Map<string, string>()
/** The names the source gives the files the package last built plays from an address: a preview. */
let previewed: string[] = []
/** Whether the host's question was told to a screen reader, or answered, and whether it goes with the words said next. */
let questionTold = false
let sayQuestion = false
/** Words on their way to a screen reader. */
let announcing: ReturnType<typeof setTimeout> | undefined
/** Whether Download was pressed on a preview, and its package is not saved yet. */
let keeping = false
/** Whether the parent was asked for the bytes of those files, and has not brought them yet. */
let bringing = false
/** Whether the package to keep is being built: one at a time. */
let packing = false
/** Whether the package that plays has its files in it. Files that come after that change nothing. */
let whole = false
/** That package, as a file, for a parent that saves it: without its libraries where the person chose so. */
let kept: File | null = null
/** The package as built, with its libraries, and the one without them, made once of each. */
let full: File | null = null
let bared: { of: File, made: Promise<File> } | null = null
/** How many of those are being made, while Download takes no press, and the last choice done: a save with no press waits for it. */
let baring = 0
let bareDone: Promise<void> = Promise.resolve()
/** The most bytes the parent saves of a file it is handed, where it saves files itself; null where this page does. */
let hostSaves: number | null = null
/** Whether a file was handed to the parent to save, and it has not said how that went. */
let handed = false
/** The number of the last one handed, which the parent's word on it carries: word on an earlier one says nothing of this one. */
let handedId = 0
let handedTimer: ReturnType<typeof setTimeout> | undefined
/** Whether the parent opens links itself, where a press on one of this page's opens nothing. */
let hostOpens = false
/** Whether the parent asks the chat to fix what a build with the files found, on a press here. */
let hostAsks = false
/** Those problems, in the build's words, or none; and the number of the last asking, which the parent's word on it carries. */
let toFix = ''
let askedId = 0
/** The asking whose answer is awaited, or 0: a build begun since leaves an earlier one's answer unheard. */
let awaited = 0
/** The way on without the chat, said again where it took no asking. */
let saidBefore = ''
/** The address each file of the preview plays from, by its path in the source, and the sizes the parent gave, by address. */
let shownFrom: Record<string, string> = {}
const sizeAt = new Map<string, number>()
/** What the preview's package weighs without those files: its libraries and its content. */
let previewWeighs = 0
/** The same without its libraries: its manifest and its content, as the tick has Download save them. */
let previewBare = 0
/** What the link carried beside its source: addresses, and the wish to save with no press. Read once, and taken out of the address bar. */
const carried = linksFromFragment(location.hash)
if (carried.rest !== location.hash) history.replaceState(null, '', `${location.pathname}${location.search}${carried.rest}`)
let saveUnasked = carried.save
/** Whether the save now made was asked for by the link: said under the stage, where nobody pressed anything. */
let unasked = false
/** The source as a link's fragment, for a tab of this page that saves the package. */
let ownFragment = ''
/** Stops the page's own fetch of a file, where the person chooses it themselves meanwhile. */
let fetchStop: AbortController | null = null
/** Whether this is a tab of its own that a link asked to save the package: it draws no player. */
let savingOnly = carried.save && window.parent === window
/** Counts down to the tab closing itself, once the package is saved. */
let closing: ReturnType<typeof setInterval> | undefined
/** Shows the question for the person's files a moment late, where the parent may bring them first. */
let askTimer: ReturnType<typeof setTimeout> | undefined
/** The type the parent said of each file it gave an address for, by name: a store may say none. */
const typeAt = new Map<string, string>()
/** The fetches of what the parent gave addresses for, one after another, and how many are not done. */
let given: Promise<void> = Promise.resolve()
let givenLeft = 0
/** Whether the parent said meanwhile that a file has no address: said once those fetches are done. */
let failedMeanwhile = false

/** Whether the link names no activity but a package of the person's own to open (`#package`), played and handed to the chat to change. */
const opening = /^#package(?:[=&]|$)/.test(location.hash)
/** Whether Download saves the package without its libraries: the person's tick, or the word of the link that opened this tab to save. */
let bare = carried.bare && !opening
bareInput.checked = bare
/** That package, once here; its two files as the chat sees them, as text, once read; and why it could not be read. */
let packaged: File | null = null
/** Whether this browser's copy was looked in for it, and whether it came from there. */
let lookedPackage = false
let packageFromBrowser = false
/** What the player was given of it, the file as it came or the changed one: played again with its own scripts, on a press. */
let playing: File | null = null
/** Whether the files a source names may be in a package of the person's, which the card said no call carried. */
let packageMay = false
let readText = ''
let unread = ''
/** The changes h5p_edit's card put in the address (`&changes=`), checked for their form here too:
 * applied to the person's package as it came, never to one changed before. */
let changes: Change[] = []
/** Why the changes the address carried were not applied, said to the chat: they were not read, or did not apply. */
let changesLost = ''
/** The fingerprint of the text the changes were written for (`&mark=`): none apply to a file of another. */
const changesMark = opening ? new URLSearchParams(location.hash.slice(1)).get('mark') ?? '' : ''
/** The link's changes with their fingerprint, as it wrote them, for a tab of this page. None with no
 * fingerprint: a file that holds them already, as a download does, would be changed twice there. */
const changesCarried = MARK.test(changesMark) && /&changes=[^&]/.test(location.hash) ? location.hash.split('&').filter((part) => /^(changes|mark)=/.test(part)).map((part) => `&${part}`).join('') : ''
const changesRead = opening ? changesFromFragment(location.hash).then((list) => {
  const checked = list ? checkChanges(list) : null
  if (checked && !checked.problems.length) changes = checked.changes
  else if (/[#&]changes=/.test(location.hash)) changesLost = `The card could not read the changes from its address${checked ? `: ${checked.problems.slice(0, 3).map(({ path, message }) => `${path} ${message}`).join('; ')}` : ''}. It plays the file as it came.`
}) : Promise.resolve()
/** What the changes made, said to the chat by the card; the number of that saying, awaited, or 0. */
let report: Record<string, unknown> | null = null
let telling = 0
/** Why the changed file does not play, for the report: said once, by the player. */
let changedStop = ''
/** A package the page made, which Download saves: its zip, and the name it saves under. */
type Made = { blob: Blob, name: string }
/** The changed file, with the file's own libraries, and the one built again with current libraries, once built; which Download saves. */
let changedFile: Made | null = null
let rebuiltFile: Made | null = null
let keptRebuilt = false
/** Whether a chat took the package's text in its context, with no press: null until it says. */
let readTold: boolean | null = null
/** The number of the handing whose answer is awaited, or 0. */
let handing = 0
/** The most characters of a source one message to the chat carries: no chat was seen to take more (not probed). */
const HANDED_MOST = 60_000
/** The video hosts the person let this page ask by a press here, by name: none before it. */
const hostsLet = new Set<string>()
/** Whether a host may be asked now: let here, or kept as always loaded, read as the browser keeps it now. */
const isLet = (host: string): boolean => hostsLet.has(host) || (keptHosts() ?? []).includes(host)
/** The hosts of the activity now here that the browser keeps as always loaded, which "Ask me again" drops. */
let keptHere: string[] = []
/** The hosts of the activity now here, as the loader names them once they are let; what goes on at the press. */
let videoFrom = ''
let onLet: (() => void) | null = null

const framed = window.parent !== window
if (!framed) document.documentElement.dataset.standalone = ''
const toParent = (message: Record<string, unknown>): void => { if (framed) window.parent.postMessage({ source: 'h5p-play', ...message }, '*') }

/** The libraries this card is built with: those its source was last built with, else what the card said,
 * else as the cards before were where this pack refused it. */
const madeWithNow = (): string[] | 'before' | null => librariesOfSource(source) ?? madeWith ?? (triedBefore ? 'before' : null)

/** The pack to build and play with: this page's own, with each library the card was made with at its minor. */
function packsFor(): Packs {
  const said = madeWithNow()
  if (!said) return CURRENT
  const folders = said === 'before' ? MADE_BEFORE : said
  const key = folders.join(',')
  if (lastPinned?.key !== key) lastPinned = { key, packs: pinned(installPack.libraries, earlier.libraries, folders) ?? CURRENT }
  return lastPinned.packs
}

/** The page's own fragment with the libraries the card was made with, for a tab of it. */
function ownLink(): string {
  const said = madeWithNow()
  return said ? `${ownFragment}&libraries=${said === 'before' ? said : said.join(',')}` : ownFragment
}

/** The state drawn, and its words, for a screen reader and for the parent. */
function show(state: State, text: string): void {
  main.dataset.state = state
  loader.hidden = state !== 'building' && state !== 'fetching'
  filesBox.hidden = state !== 'asking'
  errorBox.hidden = state !== 'error'
  elsewhereBox.hidden = state !== 'elsewhere'
  savedBox.hidden = state !== 'saved'
  ownBox.hidden = state !== 'own'
  outsideBox.hidden = state !== 'outside'
  // The way to the build page is the problem's own button where it has one.
  edit.hidden = opening || (state === 'error' && !fix.hidden)
  if (status.textContent !== text) status.textContent = text
  status.dataset.state = state
  toParent({ type: 'status', state, text })
  tellQuestion()
}

/** The loader, with what is being done. */
function busy(text: string): void {
  label.textContent = text
  progress.hidden = true
  instead.hidden = true
  note.textContent = videoFrom ? `Its video comes from ${videoFrom}.` : 'Nothing is sent to a server.'
  show('building', text)
}

/**
 * Whether the video hosts of an activity may be asked: one that names none, or whose every host the
 * person let. Else the person is told what a host learns, and `then` goes on at their press.
 */
function hostsOk(from: unknown, then: () => void): boolean {
  const hosts = videoHosts(from, frameRead)
  const said = beforeHosts(hosts)
  if (hosts.every(isLet)) {
    videoFrom = said.named
    sayKept(hosts)
    return true
  }
  outsideTitle.textContent = said.heading
  outsideText.textContent = said.learns
  outsideLoad.disabled = false
  outsideAlwaysBox.hidden = keptHosts() === null
  outsideAlways.checked = false
  outsideAlwaysText.textContent = said.always
  onLet = () => {
    for (const host of hosts) hostsLet.add(host)
    if (outsideAlways.checked) keepHosts([...(keptHosts() ?? []), ...hosts])
    videoFrom = said.named
    sayKept(hosts)
    then()
  }
  show('outside', `${said.heading}. ${said.learns} Nothing is loaded from there before you press “Load the video”.`)
  return false
}

/** Under the bar: which of an activity's hosts the browser keeps as always loaded, with the way back. */
function sayKept(hosts: string[]): void {
  const kept = keptHosts() ?? []
  keptHere = hosts.filter((host) => kept.includes(host))
  keptBox.hidden = keptHere.length === 0
  keptText.textContent = keptHere.length ? beforeHosts(keptHere).kept : ''
  keptAsk.hidden = false
}

/** A build's fetch while a host its source names is not let: that host is not asked, and the build goes on without its word. */
const pastHosts: typeof fetch = (input, init) => {
  const host = videoHost(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, true)
  return host && !isLet(host) ? Promise.reject(new TypeError(`${host} is not asked before the person lets it`)) : fetch(input, init)
}
/** What a build of a source fetches with: its own way, but while a host the source names is not let. */
const fetchOf = (from: unknown): { fetch?: typeof fetch } => (videoHosts(from, frameRead).every(isLet) ? {} : { fetch: pastHosts })

/** A problem, in a heading and a line, with the build page to fix it in where that helps, and
 * the chat to ask where the problems are the source's and the parent passes them on. */
function fail(heading: string, text: string, fixable = false, problems = ''): void {
  errorTitle.textContent = heading
  errorText.textContent = text
  // Whatever was built does not play: files that come now are built from again.
  whole = false
  fix.hidden = !fixable
  toFix = problems
  saidBefore = 'Or open the build page to see and fix what is wrong.'
  offerChat()
  // The headings above end in no full stop, and a message from elsewhere may be empty.
  show('error', text ? `${heading}. ${text}` : `${heading}.`)
}

/** The button that asks the chat, in the error's box or under the stage: there for a source's
 * problems, where the parent asks. The build page's is the plain one beside it. */
function offerChat(): void {
  const there = hostAsks && toFix !== ''
  chatAsk.hidden = keepAsk.hidden = !there
  chatAsk.disabled = keepAsk.disabled = false
  fix.classList.toggle('button-solid', !there)
}

/** What is said of the asking, where its button is: in the error's box, or in the row under the stage. */
function ofChat(text: string): void {
  if (main.dataset.state !== 'error') {
    keepLabel.textContent = text
    return announce(text)
  }
  errorText.textContent = text
  show('error', `${errorTitle.textContent}. ${text}`)
}

/** The chat is asked to fix the problems, by the parent, which says how that went. */
function askChat(): void {
  if (!toFix || chatAsk.disabled) return
  chatAsk.disabled = keepAsk.disabled = true
  // Named for the chat, which may hold several activities.
  const { title: named } = (source ?? {}) as { title?: unknown }
  awaited = ++askedId
  toParent({ type: 'ask', id: awaited, text: toFix, title: typeof named === 'string' ? named : '' })
  ofChat('Asking the chat to fix it…')
}

/** How the asking went. Asked, the chat answers in a reply of its own, with the activity again; a
 * chat still writing its reply may take no message, so a no leaves the button for another press. */
function chatAsked(ok: boolean): void {
  awaited = 0
  chatAsk.hidden = keepAsk.hidden = ok
  chatAsk.disabled = keepAsk.disabled = false
  fix.classList.toggle('button-solid', ok)
  ofChat(ok ? 'The chat was asked to fix it. The activity comes again in its reply.' : `The chat did not take the request: try again once its reply is done. ${saidBefore}`)
}

/**
 * Why the player does not start where the page is: no secure context, a frame the chat sandboxed
 * without an origin, a browser that keeps it from starting, or, framed, a package's own scripts (`own`).
 */
type Why = 'insecure' | 'sandboxed' | 'kept' | 'own'

/** Why the player cannot start here, as the browser shows it before anything is built: no secure
 * context, no origin, or no Service Worker. `null` where it may; the player says the rest. */
function cannotStart(): Why | null {
  if (!window.isSecureContext) return 'insecure'
  if (self.origin === 'null') return 'sandboxed'
  try {
    return navigator.serviceWorker ? null : 'kept'
  } catch {
    return 'kept'
  }
}

/** Why the player cannot start here, once said, so that the way on can be written again. */
let elsewhereWhy: Why | null = null

/** The way on where the player cannot start here (#116): framed, a tab of this page's own; in a tab,
 * another browser. The address carries the files' addresses, never the wish to save. */
function elsewhere(why: Why): void {
  elsewhereWhy = why
  const given = Object.fromEntries(links)
  // `location.origin` is the page's own even in a frame with no origin (2026-11-25). A tab is sent to
  // https, where the player starts; a loopback address is secure on http already.
  const origin = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? location.origin : location.origin.replace(/^http:/, 'https:')
  const address = `${origin}${location.pathname}${Object.keys(given).length ? fragmentWithLinks(ownLink(), given, false) : ownLink()}`
  elsewhereAddress.value = address
  elsewhereOpen.href = address
  elsewhereOpen.hidden = !framed
  elsewhereCopy.textContent = 'Copy'
  if (framed) {
    elsewhereTitle.textContent = 'Open it in a new tab'
    elsewhereText.textContent = {
      insecure: 'This chat’s page is not on a secure connection, and the player starts only on one. In a tab of its own it plays, still built in your browser.',
      sandboxed: 'This chat does not let the player start inside its reply. In a tab of its own it plays, still built in your browser.',
      kept: 'Your browser does not let the player start inside this chat’s reply, as where it blocks third-party cookies. In a tab of its own it plays, still built in your browser.',
      own: !changedFile
        ? 'This file plays only with its own scripts, and none of a file’s own run inside a chat’s reply. In a tab of its own, choose the file again: the tab asks before it runs them.'
        : changesCarried
          ? 'The changed file plays only with its own scripts, and none of a file’s own run inside a chat’s reply. In a tab of its own, choose your file again: the tab makes the same changes, and asks before it runs the scripts.'
          : 'The changed file plays only with its own scripts, and none of a file’s own run inside a chat’s reply. Download it, then choose it in a tab of its own: the tab asks before it runs them.'
    }[why]
    elsewhereNote.textContent = 'If no tab opens, copy this address into your browser.'
  } else if (why === 'insecure') {
    elsewhereTitle.textContent = 'Open it on a secure connection'
    elsewhereText.textContent = 'This page is not on a secure connection, and the player starts only on one. Its https address is below.'
    elsewhereNote.textContent = 'Copy this address into your browser.'
  } else {
    elsewhereTitle.textContent = 'Open it in another browser'
    elsewhereText.textContent = 'The player needs a Service Worker, which this browser does not give, as an app’s built-in browser often does not. Chrome, Edge, Firefox and Safari give one.'
    elsewhereNote.textContent = 'Copy this address into another browser.'
  }
  playerBox.hidden = true
  show('elsewhere', `${elsewhereTitle.textContent}. ${elsewhereText.textContent}`)
}

/** The content type as its source or its h5p.json names it, less the version: `H5P.InteractiveVideo`. */
let typeNamed = ''

/** What the activity is, under the stage: its title, and its type with the package's size once built. */
function about(name: unknown, type: unknown, size?: number | string): void {
  if (typeof name === 'string' && name.trim()) title.textContent = name
  if (typeof type === 'string' && type.trim()) typeNamed = type.trim().split(/\s+/)[0]!
  // "H5P.InteractiveVideo 1.27" as "Interactive Video".
  const typed = typeof type === 'string' ? type.replace(/^H5P\./, '').replace(/\s[\d.]+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2') : ''
  const parts = [typed, size === undefined ? '' : typeof size === 'string' ? size : sized(size)].filter(Boolean)
  if (parts.length) meta.textContent = parts.join(' · ')
}

// The build page beside this one, with the same source: a host serves the two together.
edit.href = fix.href = `../build/${location.hash}`

// The host's word to its pages, the file beside them: where its feedback page is, on this site,
// and where an answer of one press goes.
const HOST = new URL('../host.json', location.href)
/** An address the host names, or null: not an empty one, which would read as the file's own, and not another
 * site's, since a card has the chat open its own site's links alone and an answer goes to no other site. */
function ofThisSite(named: unknown, base: URL | string = HOST): URL | null {
  if (typeof named !== 'string' || !named.trim() || !URL.canParse(named, base)) return null
  const address = new URL(named, base)
  return address.origin === location.origin ? address : null
}
void fetch(HOST).then((answer) => (answer.ok ? answer.json() : null)).then((host: unknown) => {
  const named = host && typeof host === 'object' ? host as { feedback?: unknown, rating?: unknown } : {}
  const page = ofThisSite(named.feedback)
  if (page) {
    feedback.href = page.href
    feedback.hidden = false
  }
  const rating = ofThisSite(named.rating)
  if (rating) askWhetherItWorked(rating)
}).catch(() => { /* no word of the host's, or none that reads: no link, no question */ })

/** What a press says beside its answer: what the page shows, and the content type where it is one of
 * the pack's, a name of H5P's own. Nothing of the activity, and no type a file's maker named. */
const shownNow = (): Record<string, string> => ({
  shown: main.dataset.state === 'error' ? 'error' : 'activity',
  ...(installPack.libraries.some(({ machineName }) => machineName === typeNamed) && { type: typeNamed })
})

/** The host's question, due and showing, told to a screen reader once: with the words on their way
 * there, or alone. The save, the host's word and an activity that starts late each may be what shows it. */
function tellQuestion(): void {
  if (questionTold || !('due' in rate.dataset) || !rate.offsetHeight) return
  questionTold = sayQuestion = true
  if (announcing === undefined) announce('')
}

/** A save is done, or left to the person: the host's question is due, as an activity is judged once
 * the person has what they came for. */
function askAfterSave(): void {
  rate.dataset.due = ''
  tellQuestion()
}

/** The host's question, answered with one press and sent from here as a form: `rating`, `from` and what
 * `shownNow` says. A 2xx is the host's word that it has it, and its `more` is where the link leads after (design/mcp.md). */
function askWhetherItWorked(rating: URL): void {
  rate.hidden = false
  rateSaid.tabIndex = -1
  tellQuestion()
  const answered = (said: string, state: 'sent' | 'unsent', byKey: boolean, more: URL | null = null): void => {
    rateAnswersBox.hidden = true
    rateSaid.textContent = said
    rate.dataset.answer = state
    questionTold = true
    // Where more can be said is linked beside the thanks: the feedback link itself, so there are never two.
    if (more) {
      feedback.href = more.href
      feedbackLabel.textContent = 'Tell us more'
      feedback.hidden = false
      rate.append(feedback)
    }
    // A press by key stood on a button that is gone: that link takes its place, or the words where there is none.
    if (byKey) (more ? feedback : rateSaid).focus()
    announce(said)
  }
  for (const button of rateAnswers) {
    button.addEventListener('click', () => {
      // Read before the buttons are turned off, which takes the focus from them.
      const byKey = document.activeElement === button && button.matches(':focus-visible')
      for (const other of rateAnswers) other.disabled = true
      // No redirect is followed: a page at its end would read as an answer taken.
      void fetch(rating, { method: 'POST', headers: { accept: 'application/json' }, body: new URLSearchParams({ rating: button.value, from: 'play', ...shownNow() }), redirect: 'error', signal: AbortSignal.timeout(30_000) })
        .then(async (answer) => {
          if (!answer.ok) throw new Error(String(answer.status))
          const more = ofThisSite(((await answer.json().catch(() => null)) as { more?: unknown } | null)?.more, rating)
          answered('Thank you.', 'sent', byKey, more)
        })
        .catch(() => answered('Your answer was not sent.', 'unsent', byKey))
    })
  }
}

// The page's height for the parent, which sizes its frame to it.
if (framed) new ResizeObserver(() => toParent({ type: 'height', height: Math.ceil(document.documentElement.getBoundingClientRect().height) })).observe(document.body)

/** A file's kind, by the ending of its name. */
const kind = kindOf
/** What a person calls a file of that kind. */
const called = (name: string): string => /^(mp4|webm|ogv|mov)$/.test(kind(name)) ? 'video' : /^(mp3|m4a|wav|ogg|oga)$/.test(kind(name)) ? 'recording' : /^(png|jpe?g|gif|bmp)$/.test(kind(name)) ? 'picture' : 'file'

/** The given files for the paths the source names: the one the person gave for a path, then the rest
 * matched by `matchFiles`; and those no path took. The source cannot change here. */
function filesFor(paths: string[]): { files: Record<string, File>, missing: string[], unused: File[] } {
  const files: Record<string, File> = {}
  for (const path of paths) if (placed.has(path)) files[path] = placed.get(path)!
  const given = new Set(placed.values())
  const rest = matchFiles(paths.filter((path) => !(path in files)), [...chosen.values()].filter((file) => !given.has(file)))
  return { files: { ...files, ...rest.files }, missing: rest.missing, unused: rest.unused }
}

/** Whether a file of that name can be played from an address: a video or a recording. */
const playable = (name: string): boolean => called(name) === 'video' || called(name) === 'recording'

/** The addresses for the paths still missing, matched as files are. A picture never plays from an
 * address, since its size is read. */
function linksFor(paths: string[]): { linked: Record<string, string>, missing: string[] } {
  const { matched } = matchNamed(paths.filter(playable), [...links])
  return { linked: matched, missing: paths.filter((path) => !(path in matched)) }
}

/** Something said to a screen reader once, beside the state's own words. */
function announce(text: string): void {
  if (!announcer) return
  announcer.textContent = ''
  clearTimeout(announcing)
  announcing = setTimeout(() => {
    announcing = undefined
    announcer.textContent = sayQuestion ? `${text} ${rateSaid.textContent}`.trim() : text
    sayQuestion = false
  }, 50)
}

/** The endings a file field takes for those paths: a `.jpeg` where a `.jpg` is named, and the other way. */
const endingsOf = (paths: string[], more: string[] = []): string => [...new Set([...paths.flatMap((path) => /^jpe?g$/.test(kind(path)) ? ['.jpg', '.jpeg'] : [`.${kind(path)}`]), ...more])].join(',')

/** Asks for the files still missing and tells the parent, once for a set of names: a parent that
 * answers each time with the same files would otherwise be asked without end. */
function ask(missing: string[]): void {
  const names = missing.map(baseName)
  const listed = new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(names)
  const one = missing.length === 1
  // Several files are listed below the words, each by its name; one is named in the words.
  const several = wanted.length > 1
  const here = wanted.length - missing.length
  const givenSome = chosen.size + placed.size > 0
  askTitle.textContent = one ? `Add your ${called(names[0]!)}` : 'Add your files'
  const or = packageMay ? `, or the .h5p file ${one ? 'it is' : 'they are'} in` : ''
  const stays = packageMay ? `Choose ${one ? 'it' : 'them'}${or}: what you choose stays in your browser.` : `${one ? 'It stays' : 'They stay'} in your browser.`
  const words = several
    ? here ? `${here} of ${wanted.length} files are here. Choose the ${one ? 'last one' : `other ${missing.length}`}${or}.` : `This activity uses ${wanted.length} files of yours. ${stays}`
    : givenSome ? `Still needed: ${listed}${or}.` : `This activity uses ${listed}. ${stays}`
  // What this browser kept under those names, from an earlier card: the person's to use, or to pass over.
  const kept = missing.filter((path) => offered.has(path))
  const keptWords = !kept.length ? '' : kept.length === missing.length
    ? ` ${one ? `${names[0]} was` : 'They were'} kept in this browser from an earlier card: use ${one ? 'it' : 'them'}, or choose ${one ? 'another' : 'others'}.`
    : ` ${kept.length} of them ${kept.length === 1 ? 'was' : 'were'} kept in this browser from an earlier card.`
  askText.textContent = notFetched || `${saidOfChoice}${words}${keptWords}`
  saidOfChoice = ''
  useKept.hidden = !kept.length
  useKept.textContent = kept.length === 1 ? 'Use the kept file' : `Use the ${kept.length} kept files`
  choose.classList.toggle('button-solid', !kept.length)
  keepFilesBox.hidden = !canKeep()
  keepFiles.checked = keeps()
  choose.textContent = one ? 'Choose the file' : 'Choose the files'
  askDrop.textContent = one ? 'or drop it here' : 'or drop them here'
  filesInput.accept = endingsOf(missing, packageMay ? ['.h5p'] : [])
  listFiles(missing)
  const missingNow = names.join('\n')
  const first = missingNow !== told
  if (first) {
    told = missingNow
    toParent({ type: 'needs-files', names })
  }
  // A parent that holds the files answers within a moment: until then the loader stays, so the
  // question does not flash up and go.
  clearTimeout(askTimer)
  askTimer = undefined
  // Before the person is asked, this browser's copy is looked in, once for a path: `play` runs again with what it had.
  const reveal = (): void => { if (!lookFor(missing)) showAsk(listed, one) }
  if (framed && first && !givenSome) {
    askTimer = setTimeout(() => {
      askTimer = undefined
      reveal()
    }, 1200)
    return
  }
  reveal()
}

/** Looks in this browser's copy for the files still missing, once for a path, and not while the chat brings one:
 * those this source was built with are used, those kept under a name it uses are offered. Whether it looks: `play` follows. */
function lookFor(missing: string[]): boolean {
  const fresh = missing.filter((path) => !looked.has(path))
  if (!fresh.length || !sourceKey || !keeps() || givenLeft) return false
  for (const path of fresh) looked.add(path)
  const build = builds
  let found = false
  const stillMissing = (): Set<string> => new Set(linksFor(filesFor(wanted).missing).missing)
  // A file the chat began to bring meanwhile goes first: the copy is looked in again once that has come, or has not.
  const chatFirst = (): boolean => {
    if (givenLeft) for (const path of fresh) looked.delete(path)
    return givenLeft > 0
  }
  void (async () => {
    const built = await keptFor(await sourceKey!, fresh)
    if (chatFirst()) return
    for (const [path, file] of Object.entries(built)) {
      if (!stillMissing().has(path)) continue
      placed.set(path, file)
      ownFiles.add(file)
      fromBrowser.add(path)
      found = true
    }
    const named = await keptNamed([...stillMissing()].filter((path) => fresh.includes(path)), baseName)
    if (chatFirst()) return
    for (const [path, file] of Object.entries(named)) {
      if (!sameKind(path, file.name) || !stillMissing().has(path)) continue
      offered.set(path, file)
      found = true
    }
  })().catch(() => { /* a copy that cannot be read is none: the person is asked */ }).then(() => {
    // A file that came meanwhile began a build of its own, without what was found here: built again with it.
    if ((build === builds || found) && !whole && !packing) void play()
  })
  return true
}

function showAsk(listed: string, one: boolean): void {
  const other = spares.length ? `${askSpareText.textContent} ` : ''
  // Files this browser kept are offered: the question's own words say so, and are what is announced.
  if (!useKept.hidden) return show('asking', askText.textContent ?? '')
  show('asking', chosen.size + placed.size
    ? `${other}Still needed: ${listed}.`
    : `This activity uses ${one ? 'a file' : 'files'} of yours: ${listed}. Choose ${one ? 'it' : 'them'} from your computer; ${one ? 'it stays' : 'they stay'} in your browser.`)
}

const SVG = 'http://www.w3.org/2000/svg'
/** How many files of other names are listed at once. */
const SPARES = 12
/** How wide a picture is read for the question's list, in pixels: four times its row's, for a dense screen. */
const THUMB = 128
/** A tick, for a file that is here and is no picture to show. */
function tick(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(SVG, 'path')
  path.setAttribute('d', 'M5 12.5 10 17.5 19 7')
  svg.append(path)
  return svg
}

/** A small picture of a file that is one, drawn from its bytes and not loaded from an address of it.
 * One the browser cannot read as a picture stays empty. */
function pictureOf(file: File): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  const read = (): Promise<ImageBitmap | null> => Promise.resolve().then(() => createImageBitmap(file, { resizeWidth: THUMB, resizeQuality: 'medium' })).catch(() => null)
  void (shown.get(file) ?? shown.set(file, read()).get(file)!).then((small) => {
    if (!small) return
    // A browser that reads it whole is not left to draw it whole.
    const scale = Math.min(1, THUMB / small.width)
    canvas.width = Math.max(1, Math.round(small.width * scale))
    canvas.height = Math.max(1, Math.round(small.height * scale))
    canvas.getContext('2d')?.drawImage(small, 0, 0, canvas.width, canvas.height)
  })
  return canvas
}

/** A row of the question: a picture of the file where it is one, the name, a second line, and what is pressed. */
function fileRow(file: File | undefined, name: string, second: string, here: boolean, control: HTMLElement | null): HTMLLIElement {
  const row = document.createElement('li')
  row.className = 'play-file'
  if (here) row.dataset.here = ''
  const thumb = document.createElement('span')
  thumb.className = 'play-file-thumb'
  if (file && called(file.name) === 'picture') thumb.append(pictureOf(file))
  else if (here) thumb.append(tick())
  const text = document.createElement('span')
  text.className = 'play-file-name'
  const first = document.createElement('span')
  first.textContent = name
  text.append(first)
  if (second) {
    const small = document.createElement('small')
    small.textContent = second
    text.append(small)
  }
  row.append(thumb, text)
  if (control) row.append(control)
  return row
}

/** The question's list where the activity uses several files: each by its name, with the file given for it and
 * a button that chooses that one alone; and the files given under other names, each with the names it may be. */
function listFiles(missing: string[]): void {
  // One file is listed too where this browser kept one for it: the person sees what they are offered.
  const several = wanted.length > 1 || missing.some((path) => offered.has(path))
  const found = filesFor(wanted)
  const { linked } = linksFor(found.missing)
  // A package the files may be in is no file of the activity's, and is read where it is given.
  const other = found.unused.filter((file) => !/\.h5p$/i.test(file.name))
  const fitting = (file: File): boolean => missing.some((path) => sameKind(path, file.name))
  // Those that may be one of the missing first, and so many at once: the rest follow as these are placed.
  spares = [...other.filter(fitting), ...other.filter((file) => !fitting(file))].slice(0, SPARES)
  askList.hidden = !several
  askSpare.hidden = !several || !spares.length
  if (!several) {
    // One file named, and files given that were not taken: said of each, since no name says why.
    const [path] = missing
    if (path === undefined || !spares.length) return
    const listed = (files: File[]): string => new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(files.map((file) => file.name))
    const fits = spares.filter((file) => sameKind(path, file.name))
    const others = spares.filter((file) => !fits.includes(file))
    const why = [
      others.length === 1 ? `${others[0]!.name} is a .${kind(others[0]!.name)} file, and this activity uses a .${kind(path)} one.` : others.length ? `${listed(others)} are not .${kind(path)} files: this activity uses a .${kind(path)} one.` : '',
      fits.length ? `${listed(fits)} are ${fits.length} .${kind(path)} files, and this activity uses one: choose that one alone.` : ''
    ].filter(Boolean).join(' ')
    if (!askText.textContent?.startsWith(why)) askText.textContent = `${why} ${askText.textContent}`
    return
  }
  askList.replaceChildren(...wanted.map((path) => {
    const kept = found.files[path] ? undefined : offered.get(path)
    const file = found.files[path] ?? kept
    const name = baseName(path)
    const here = Boolean(found.files[path]) || path in linked
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'play-rate-answer'
    button.dataset.path = path
    button.textContent = here ? 'Change' : 'Choose'
    button.setAttribute('aria-label', `${here ? 'Change' : 'Choose'} the file for ${name}`)
    const second = kept ? `kept in this browser${kept.name !== name ? `: ${kept.name}` : ''}` : fromBrowser.has(path) ? 'from this browser' : file && file.name !== name ? file.name : path in linked ? 'from the chat' : ''
    const row = fileRow(file, name, second, here, button)
    const state = document.createElement('span')
    state.className = 'visually-hidden'
    state.textContent = here ? ', here' : ', needed'
    row.querySelector('.play-file-name > span')?.append(state)
    return row
  }))
  if (!spares.length) return
  const count = other.length
  askSpareText.textContent = `${count === 1 ? 'One file you chose has' : `${count} files you chose have`} another name than the activity uses. Say which ${count === 1 ? 'it' : 'each'} is.${count > spares.length ? ` The first ${spares.length} are here, and the others follow as you place these.` : ''}`
  askSpareList.replaceChildren(...spares.map((file, index) => {
    const fits = missing.filter((path) => sameKind(path, file.name))
    if (!fits.length) return fileRow(file, file.name, `a .${kind(file.name)} file: none is needed`, true, null)
    const select = document.createElement('select')
    select.dataset.spare = String(index)
    select.setAttribute('aria-label', `Which file ${file.name} is`)
    select.append(new Option('Which is it?', ''), ...fits.map((path) => new Option(baseName(path), path)))
    return fileRow(file, file.name, sized(file.size), true, select)
  }))
}

/** What is said under the activity of this browser's copy, with the way to drop it. */
function sayKeptFiles(text: string, one = false): void {
  keptFilesText.textContent = text
  keptFilesForget.textContent = one ? 'Forget it' : 'Forget them'
  keptFilesForget.hidden = false
  keptFilesBox.hidden = false
}

/** Keeps the files the person gave for this source in this browser, where they let it, and says so:
 * a later card of this activity plays with them, and another is offered them by name. */
async function remember(files: Record<string, File>): Promise<void> {
  const mine = Object.fromEntries(Object.entries(files).filter(([, file]) => ownFiles.has(file)))
  const count = Object.keys(mine).length
  const key = await sourceKey
  if (!count || !key || !await keepBuilt(key, mine, baseName)) return
  const from = Object.keys(mine).filter((path) => fromBrowser.has(path)).length
  const what = count === 1 ? `Your ${called(Object.keys(mine)[0]!)}` : 'Your files'
  sayKeptFiles(from === count
    ? `${what} ${count === 1 ? 'comes' : 'come'} from this browser, kept here from an earlier card.`
    : `${what} ${count === 1 ? 'is' : 'are'} kept in this browser for ${KEPT_DAYS} days, so a later card need not ask.`, count === 1)
}

/** A file the person gives for one path, by its row or among those with other names: taken whatever
 * it is called, where it is of the kind the path names, since the build reads it as that. */
function place(path: string, file: File): void {
  if (whole || packing || !wanted.includes(path)) return
  notFetched = ''
  if (!sameKind(path, file.name)) {
    saidOfChoice = `${file.name} is a .${kind(file.name)} file, and ${baseName(path)} is a .${kind(path)} one: it was not taken. `
  } else {
    // The one it replaces, given by its name before, is not left as a file of another name.
    const before = filesFor(wanted).files[path]
    if (before && chosen.get(before.name) === before) chosen.delete(before.name)
    placed.set(path, file)
    own.add(file.name)
    ownFiles.add(file)
    fromBrowser.delete(path)
  }
  void play()
  // The row pressed was drawn anew: the next file to give has the focus, where one is left.
  if (main.dataset.state === 'asking') (askSpareList.querySelector<HTMLElement>('select') ?? askList.querySelector<HTMLElement>('li:not([data-here]) button'))?.focus()
}

/** A file on its way from the parent, with a bar where its size is known. The person can still
 * choose it, and a screen reader is told once, not with every number. */
function fetching(name: string, received: number, total: number, index = 1, count = 1): void {
  if (keeping) return keepCount(name, received, total, index, count)
  // Asked for, the question shown or still held back a moment: the file on its way is shown in its place.
  if (main.dataset.state !== 'asking' && main.dataset.state !== 'fetching' && askTimer === undefined) return
  clearTimeout(askTimer)
  askTimer = undefined
  // Several come one after another (h5p-toolkit#301): which one this is, and its own bytes.
  const what = count > 1 ? 'files' : wanted.length === 1 ? called(name || wanted[0]!) : 'file'
  label.textContent = `Getting your ${what}…${count > 1 ? ` ${index} of ${count},` : ''} ${sized(received)}${total > 0 ? ` of ${sized(total)}` : ''}`
  note.textContent = 'From the chat to your browser, nowhere else.'
  const done = total > 0 ? Math.min(100, Math.round(received / total * 100)) : 0
  progress.hidden = total <= 0
  progress.setAttribute('aria-label', count > 1 ? `Getting file ${index} of ${count}` : 'Getting the file')
  progress.setAttribute('aria-valuenow', String(done))
  progressBar.style.setProperty('--done', `${done}%`)
  instead.hidden = false
  if (main.dataset.state !== 'fetching') show('fetching', count > 1 ? `Getting your ${count} files from the chat.` : `Getting your ${what} from the chat.`)
}

/** Files given, by the person (`mine`) or by the parent: the activity is built once none is missing. */
function take(given: File[], mine = false): void {
  // A package among them: the one awaited, or where a source's files are, taken out of it.
  const packages = wanted.some((path) => /\.h5p$/i.test(path)) ? [] : given.filter((file) => /\.h5p$/i.test(file.name))
  if (packages.length) {
    if (opening) return void openPackage(packages[0]!, mine)
    const named = packages[0]!.name
    void filesOf(packages[0]!).then((found) => {
      if (found === undefined) return
      if (typeof found !== 'string' && found.length) return take(found, mine)
      if (!mine) return failed(typeof found === 'string' ? found : `${named} has none of them`)
      // The person's own choice: why it gave nothing is said above the question again.
      const { missing } = linksFor(filesFor(wanted).missing)
      ask(missing)
      askText.textContent = `${typeof found === 'string' ? found : `${named} has ${missing.length === 1 ? 'no such file' : 'none of them'}`}. ${askText.textContent}`
    })
    given = given.filter((file) => !packages.includes(file))
  }
  // One from the chat that comes after the person chose theirs is not built from again (#130).
  const files = mine ? given : given.filter((file) => !own.has(file.name) && !(wanted.length === 1 && own.size))
  if (!files.length || !wanted.length) return
  // A late file must not start the activity again under the person, nor replace the one the package
  // to keep is being built from.
  if (whole || packing) return
  // In a tab that only saves, a file chosen while files are fetched ends the fetch, and with it
  // the addresses: the package is built from files alone, and one still missing is asked for.
  if (savingOnly) {
    fetchStop?.abort()
    links.clear()
  }
  // Where one file is named, a second choice replaces the first.
  if (wanted.length === 1) {
    chosen.clear()
    own.clear()
    placed.clear()
    fromBrowser.clear()
  }
  if (mine) notFetched = ''
  // Where several are, one given by a path's name takes the place of what is there: the person's of any, the chat's
  // of what came from this browser's copy, which it goes before.
  for (const path of wanted) {
    const before = placed.get(path)
    if (!before || !(mine || fromBrowser.has(path)) || !files.some((file) => file.name === baseName(path))) continue
    if (chosen.get(before.name) === before) chosen.delete(before.name)
    placed.delete(path)
    fromBrowser.delete(path)
  }
  for (const file of files) {
    chosen.set(file.name, file)
    if (mine) {
      own.add(file.name)
      ownFiles.add(file)
    }
  }
  // While a preview plays, the files make the package to keep, and the player is left playing:
  // saved where Download asked for them, and only made ready for it where the parent sent them unasked.
  if (previewed.length) void keep()
  else void play()
}

/** The words for the files a preview plays from an address: "video", or "files". */
const previewedAs = (): string => previewed.length === 1 ? called(previewed[0]!) : 'files'

/** The row under the stage while a download is made ready, with the choice of the file's own where it helps. */
function preparing(text: string, choice: boolean): void {
  keepBox.hidden = false
  keepInstead.hidden = !choice
  keepAsk.hidden = true
  keepLabel.textContent = text
  keepProgress.hidden = false
  keepProgress.dataset.indeterminate = ''
  keepProgress.removeAttribute('aria-valuenow')
  download.setAttribute('aria-disabled', 'true')
  downloadLabel.textContent = 'Preparing…'
}

/** The row under the stage for a download the parent makes: what it is doing, or how it went. */
function saying(text: string, { busy = false } = {}): void {
  keepBox.hidden = false
  keepInstead.hidden = true
  keepAsk.hidden = true
  keepLabel.textContent = text
  keepProgress.hidden = !busy
  if (busy) {
    keepProgress.dataset.indeterminate = ''
    keepProgress.removeAttribute('aria-valuenow')
  }
  download[busy ? 'setAttribute' : 'removeAttribute']('aria-disabled', 'true')
  downloadLabel.textContent = busy ? 'Saving…' : 'Download .h5p'
  if (!busy) askAfterSave()
  announce(text)
}

/** What the package to keep will weigh, about, where the parent said each file's size; `null` where
 * not, or where a file is here and not at an address a tab could fetch. Without its libraries where the tick says so. */
function previewSize(): number | null {
  if (previewed.length !== wanted.length) return null
  let total = bare ? previewBare : previewWeighs
  for (const path of previewed) {
    const size = sizeAt.get(shownFrom[path] ?? '')
    if (size === undefined) return null
    total += size
  }
  return total
}

/** A link to this page, in a tab of its own, that fetches what the preview plays from its addresses and saves the package. */
const savingLink = (): string => `${location.origin}${location.pathname}${fragmentWithLinks(ownLink(), Object.fromEntries(links), true, bare)}`

/**
 * The way to the package where the parent does not save it and its frame may let this page save
 * nothing: Download is a link to it, and the browser's own menu opens a link from any frame.
 */
const BY_HAND = 'To save it, right-click Download, or press and hold it, and open the link in a new tab.'

/** The way by hand, said after something else: with no "To save it" of its own. */
const BY_HAND_TOO = 'Right-click Download, or press and hold it, and open the link in a new tab.'

/** Whether a tab would build the same package: only where the source names no file, since a tab
 * would fetch an address again for a file that may be another by now. */
const tabBuilds = (): boolean => !wanted.length

/** A package bigger than the parent saves: the browser is left to save it, and the way is said where it may not. */
function tooBig(size: number): void {
  saying(`This .h5p is ${sized(size)}, more than the chat saves with one press. ${BY_HAND}`)
}

/** The package handed to a parent that saves files, which says how it went. No word in a few
 * seconds brings the way by hand (#116), and a later yes is still said. */
function handOver(file: File): void {
  handed = true
  saying('The chat is saving the .h5p…', { busy: true })
  toParent({ type: 'save', id: ++handedId, file })
  clearTimeout(handedTimer)
  handedTimer = setTimeout(() => {
    handed = false
    saying(`Nothing saved yet? ${BY_HAND_TOO}`)
  }, 10_000)
}

/** How the parent's save of the last package handed went. A yes that comes after the wait is still said. */
function saveDone(ok: boolean): void {
  clearTimeout(handedTimer)
  handed = false
  if (!ok) return saying(`The chat did not save it. ${BY_HAND}`)
  saying('Saved. Look in your downloads.')
  handedTimer = setTimeout(() => { keepBox.hidden = true }, 8000)
}

/** Download of a preview: its files are fetched whole, shown coming while the activity plays on,
 * from a new address the parent is asked for, as the first may have run out. Files here already are built from at once. */
function fetchToKeep(): void {
  keeping = true
  if (packing) return preparing(`Building the .h5p with your ${previewedAs()} in it…`, false)
  if (bringing) return
  if (!filesFor(wanted).missing.length) return void keep()
  bringing = true
  preparing(`Getting your ${previewedAs()} from the chat for the download…`, true)
  announce(`Getting your ${previewedAs()} from the chat for the download.`)
  if (framed) toParent({ type: 'needs-bytes', names: previewed.map(baseName) })
  else void fetchFiles()
}

/** One file fetched by this page from its address, counted as it comes, ten times a second at
 * most. The browser keeps it as a Blob, which it may hold on disk. */
async function fetchedOne(name: string, address: string, signal: AbortSignal, count: (received: number, total: number) => void): Promise<File> {
  const response = await fetch(address, { signal })
  if (!response.ok || !response.body) throw new Error(`the chat answered ${response.status}`)
  const total = Number(response.headers.get('content-length')) || 0
  let received = 0
  let shown = 0
  const counted = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength
      if (performance.now() - shown > 100) { shown = performance.now(); count(received, total) }
      controller.enqueue(chunk)
    },
  }))
  return new File([await new Response(counted).blob()], name, { type: typeAt.get(name) ?? response.headers.get('content-type') ?? '' })
}

/** Files fetched by this page from their addresses, by their paths in the source, one after another. */
async function fetched(from: Record<string, string>, signal: AbortSignal, count: (name: string, received: number, total: number, index: number, of: number) => void): Promise<File[]> {
  const files: File[] = []
  const entries = Object.entries(from)
  for (const [index, [path, address]] of entries.entries()) {
    files.push(await fetchedOne(baseName(path), address, signal, (received, total) => count(baseName(path), received, total, index + 1, entries.length)))
  }
  return files
}

/**
 * Files the parent gave addresses for that play from none, as a picture, whose size is read:
 * fetched here, one after another, and built from together. One that does not come is asked for.
 */
async function fetchGiven(from: [string, string][]): Promise<void> {
  const got = await givenFiles(from).finally(() => { givenLeft-- })
  if (!got) return
  if (got.files.length) take(got.files)
  // None came and none failed: what plays from an address may be all that was waited for.
  else if (!got.missed) void play()
  if (givenLeft || (!got.missed && !failedMeanwhile)) return
  failedMeanwhile = false
  failed()
}

/** Those files, and whether one did not come; `null` where the fetch was stopped or is not needed. */
async function givenFiles(from: [string, string][]): Promise<{ files: File[], missed: boolean } | null> {
  // Built meanwhile, from files the person chose: nothing more is needed.
  if (whole || packing) return null
  const stop = fetchStop = new AbortController()
  const files: File[] = []
  let missed = false
  for (const [index, [name, address]] of from.entries()) {
    const count = (received: number, total: number): void => fetching(name, received, total, index + 1, from.length)
    const one = (): Promise<File> => fetchedOne(name, address, stop.signal, count)
    try {
      // Once more where it broke off: the address is new, so a slip of the network's is likelier.
      const file = await one().catch((error: unknown) => stop.signal.aborted ? Promise.reject(error) : one())
      count(file.size, file.size)
      files.push(file)
    } catch {
      if (stop.signal.aborted) return null
      missed = true
    }
  }
  return stop.signal.aborted ? null : { files, missed }
}

/** The files of a preview fetched by this page, where no parent holds them: from the addresses it plays from. */
async function fetchFiles(): Promise<void> {
  // Addresses given since, as for Try again, replace a fetch still on its way, which then says nothing.
  fetchStop?.abort()
  const stop = fetchStop = new AbortController()
  try {
    const files = await fetched(Object.fromEntries(previewed.map((path) => [path, shownFrom[path] ?? ''])), stop.signal, keepCount)
    if (stop.signal.aborted) return
    take(files)
  } catch (error) {
    // Stopped for a file the person chose, or for newer addresses: those are built from.
    if (stop.signal.aborted) return
    notBrought(error instanceof Error ? error.message : String(error))
  }
}

/** The files for a download did not come, to this page or to the parent that was asked for them: said under the stage, with the way on. */
function notBrought(why = ''): void {
  bringing = false
  const text = `Your ${previewedAs()} could not be fetched from the chat${why ? ` (${why})` : ''}: its address may have run out. Choose it from your computer instead.`
  keepInstead.hidden = false
  keepProgress.hidden = true
  keepLabel.textContent = text
  download.removeAttribute('aria-disabled')
  downloadLabel.textContent = 'Try again'
  announce(text)
}

/** A file the parent was asked for did not come (#106): said under the stage for a download, and
 * for a file the build waits on, the person is asked for it, with the reason. */
function failed(why = ''): void {
  if (opening) return packaged ? undefined : askPackage('Your .h5p file could not be fetched from the chat. ', true)
  if (bringing && previewed.length) return notBrought()
  // The others are on their way: the question waits for them, and is asked once.
  if (givenLeft) return void (failedMeanwhile = true)
  const waiting = main.dataset.state === 'fetching' || main.dataset.state === 'asking' || askTimer !== undefined
  if (!waiting || whole || packing) return
  const { missing } = linksFor(filesFor(wanted).missing)
  if (!missing.length) return
  const one = missing.length === 1
  notFetched = `${why ? `${why}.` : `Your ${one ? called(missing[0]!) : 'files'} could not be fetched from the chat.`} Choose ${one ? 'it' : 'them'} from your computer; ${one ? 'it stays' : 'they stay'} in your browser.`
  ask(missing)
}

/**
 * In a tab that only saves: the files fetched from the addresses the link carried, shown coming in
 * the stage, and then built from. One that cannot be fetched is asked for, as where none was given.
 */
async function fetchThenBuild(from: Record<string, string>): Promise<void> {
  const stop = fetchStop = new AbortController()
  const paths = Object.keys(from)
  const what = paths.length === 1 ? called(paths[0]!) : 'files'
  label.textContent = `Getting your ${what}…`
  note.textContent = 'From the chat to your browser, nowhere else.'
  progress.hidden = true
  instead.hidden = false
  show('fetching', `Getting your ${what} from the chat.`)
  try {
    const files = await fetched(from, stop.signal, fetching)
    if (stop.signal.aborted) return
    // The addresses are used up: a file still missing is asked for, not played from another's.
    links.clear()
    take(files)
  } catch {
    if (stop.signal.aborted) return
    links.clear()
    ask(paths)
    askText.textContent = `Your ${what} could not be fetched from the chat: its address may have run out. Choose ${paths.length === 1 ? 'it' : 'them'} from your computer; ${paths.length === 1 ? 'it stays' : 'they stay'} in your browser.`
  }
}

/** The files the source still lacks, taken out of a package by their names; why it could not be
 * read, as that it is no zip; nothing where none is needed now. */
async function filesOf(file: File): Promise<File[] | string | undefined> {
  if (whole || packing) return undefined
  try {
    const found = await packageFiles(file, filesFor(wanted).missing)
    // A file chosen meanwhile, as beside the package, is kept over the package's copy.
    const missing = new Set(filesFor(wanted).missing)
    if (!missing.size || whole || packing) return undefined
    return [...found].filter(([path]) => missing.has(path)).map(([, taken]) => taken)
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

/**
 * A package the chat holds, fetched by this page from the address the parent asked the chat for,
 * after the files before it: opened, or the source's files taken out of it. One that does not come is asked for.
 */
async function fetchPackage(address: string, name: string): Promise<void> {
  const file = await packageAt(address, /\.h5p$/i.test(name) ? name : `${name || 'activity'}.h5p`).finally(() => { givenLeft-- })
  if (file === undefined) return
  if (file && opening) return void openPackage(file)
  const found = file ? await filesOf(file) : []
  if (found === undefined) return
  const files = typeof found === 'string' ? [] : found
  if (files.length) take(files)
  if (givenLeft || (files.length && !failedMeanwhile)) return
  failedMeanwhile = false
  failed(typeof found === 'string' ? found : file ? `${file.name} has none of them` : '')
}

/** That package; `null` where it did not come, and nothing where the fetch was stopped or is not needed. */
async function packageAt(address: string, name: string): Promise<File | null | undefined> {
  if (packaged || whole || packing) return undefined
  if (!/^https?:\/\//i.test(address) || !URL.canParse(address)) return null
  const stop = fetchStop = new AbortController()
  const one = (): Promise<File> => fetchedOne(name, address, stop.signal, (received, total) => fetching(name, received, total))
  try {
    // Once more where it broke off, as a file's.
    const file = await one().catch((error: unknown) => stop.signal.aborted ? Promise.reject(error) : one())
    return stop.signal.aborted ? undefined : file
  } catch {
    return stop.signal.aborted ? undefined : null
  }
}

/** Asks for the package to open: the parent first, which answers within a moment where the chat holds it,
 * then the person. `why`: what went before, said first. `look`: whether this browser's copy is looked in before. */
function askPackage(why = '', look = !why): void {
  // Framed, the card gives the chat the file's text (`read`), up to HANDED_MOST; a tab has no card to give it to.
  const stays = framed ? `The file stays in your browser; its text, up to ${HANDED_MOST.toLocaleString('en-GB')} characters, goes to your chat, which writes the changes.` : 'It stays in your browser.'
  askTitle.textContent = 'Add your .h5p file'
  askText.textContent = `${why}Choose the H5P activity to open. ${stays}`
  choose.textContent = 'Choose the file'
  askDrop.textContent = 'or drop it here'
  askList.hidden = askSpare.hidden = useKept.hidden = true
  choose.classList.add('button-solid')
  keepFilesBox.hidden = !canKeep()
  keepFiles.checked = keeps()
  filesInput.accept = '.h5p'
  const text = `${why}Choose your .h5p file from your computer. ${stays}`
  // Before the person is asked: the file this browser kept under the fingerprint the changes name, which is the one
  // they were written for. Once, not after a file that did not open, and not while the chat brings one, which goes first.
  const reveal = (): void => {
    if (!look || lookedPackage || !MARK.test(changesMark) || !keeps() || givenLeft) return show('asking', text)
    lookedPackage = true
    void keptPackage(changesMark).then((file) => {
      if (packaged) return
      // The chat began to bring one meanwhile: the copy is looked in again if that does not come.
      if (givenLeft) lookedPackage = false
      if (!file || givenLeft) return show('asking', text)
      packageFromBrowser = true
      void openPackage(file, true)
    })
  }
  clearTimeout(askTimer)
  askTimer = undefined
  if (framed && !told) {
    told = 'package'
    toParent({ type: 'needs-package' })
    askTimer = setTimeout(() => {
      askTimer = undefined
      reveal()
    }, 1200)
    return
  }
  reveal()
}

/** A word under the stage that is no download's: of the package, and of handing it to the chat. */
function under(text: string): void {
  keepBox.hidden = false
  keepInstead.hidden = true
  keepAsk.hidden = true
  keepProgress.hidden = true
  keepLabel.textContent = text
  announce(text)
}

/**
 * The person's package, its two files read and the card's changes applied, played changed or as it is. The
 * chat is given the two files as they came, which its changes name places in.
 */
async function openPackage(file: File, mine = false): Promise<void> {
  if (packaged) return
  packaged = file
  // The chat's copy, still on its way, is not needed.
  fetchStop?.abort()
  clearTimeout(askTimer)
  askTimer = undefined
  about(file.name.replace(/\.h5p$/i, ''), undefined, file.size)
  await changesRead
  busy(changes.length ? 'Changing the activity in your browser…' : 'Starting the activity…')
  let saved: Awaited<ReturnType<typeof readSaved>> | null = null
  try {
    saved = await readSaved(file)
  } catch (error) {
    unread = error instanceof Error ? error.message : String(error)
  }
  let changed: Blob | null = null
  let applied: ReturnType<typeof applyChanges> | null = null
  // Changes written for another file's text, this one's alone: a file chosen next is compared anew.
  let otherFile = false
  // A file a hostile maker nests deeper than a stack, or zips with an entry twice, throws here: said, not hung.
  try {
    if (saved) readText = JSON.stringify(viewOf(saved))
    // The person's own file, kept in this browser by the fingerprint a later card's changes will name.
    if (saved && mine) {
      const fromHere = packageFromBrowser
      void keepPackage(markOf(readText), file).then((kept) => {
        if (kept) sayKeptFiles(fromHere ? 'Your file comes from this browser, kept here from an earlier card.' : `Your file is kept in this browser for ${KEPT_DAYS} days, so a later card need not ask.`, true)
      })
    }
    // A list sent again on a download, which already holds it, would add twice or remove the next item.
    if (saved && changes.length && MARK.test(changesMark) && markOf(readText) !== changesMark) {
      changesLost = 'The chat\'s changes were for a different file, or for an earlier copy of this one.'
      otherFile = true
    } else if (saved && changes.length) {
      applied = applyChanges(saved, changes)
      changed = await changedPackage(file, applied.saved)
    }
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error)
    if (changes.length) changesLost = `The card could not apply the changes to the file: ${why}. It plays the file as it came.`
    else unread = why
    applied = null
    changed = null
  }
  playing = changed ? new File([changed], file.name, { type: 'application/zip' }) : file
  if (changes.length && !saved) changesLost = `The card could not read the file's h5p.json and content.json, so no change was applied: ${unread}`
  const begin = (): void => {
    playerBox.hidden = false
    player.pack = pack
    // Each file begins untrusted, whatever the one before it was let: its own scripts wait for its own press.
    player.trusted = false
    player.removeAttribute('libraries')
    player.file = playing
  }
  // The content as it plays, changed or not, is looked in for a video's host: one that could not be read is not.
  const plays = applied?.saved ?? saved
  if (hostsOk(plays && { library: plays.manifest.mainLibrary, params: plays.content }, () => (busy('Starting the activity…'), begin()))) begin()
  if (saved) {
    const now = applied?.saved ?? saved
    about(now.manifest.title, now.manifest.mainLibrary, playing.size)
  }
  if (saved && applied && changed) {
    changedFile = { blob: changed, name: file.name }
    keepChanged(changedFile)
    void reportChanges(saved, applied)
  } else if (changesLost) {
    // The chat was told the card applies its changes: it hears they were not.
    report = { title: saved?.manifest.title ?? file.name, applied: 0, total: changes.length, stopped: changesLost, ...(otherFile ? { otherFile } : {}) }
    tellFindings()
  } else if (saved && readText) {
    // The chat is given the two files at once, in its context, where the chat takes that: no press.
    // One too long is not, and the chat hears that instead.
    toParent(readText.length <= HANDED_MOST
      ? { type: 'read', title: saved.manifest.title, name: file.name, text: readText }
      : { type: 'read', title: saved.manifest.title, name: file.name, length: readText.length })
  }
  offerHand()
  notPlaying()
}

/** A package the page made, which Download saves: the link is of its zip, never of the person's own file. */
function keepChanged({ blob, name }: Made): void {
  whole = true
  handed = false
  void keepWhole(new File([blob], name, { type: 'application/zip' }))
  download.hidden = false
}

/** Download's link, and the file a parent is handed: this one, under its name. */
function linkTo(file: File): void {
  kept = file
  if (packageUrl) URL.revokeObjectURL(packageUrl)
  packageUrl = URL.createObjectURL(file)
  download.href = packageUrl
  download.download = file.name
}

/** The package Download saves from now on, as built: where the tick says so, the one without its libraries takes its place. */
function keepWhole(file: File): Promise<void> {
  full = file
  linkTo(file)
  return (bareDone = bareOrWhole())
}

/** The package without its libraries, made once of each package built. */
function bareOf(file: File): Promise<File> {
  if (bared?.of !== file) bared = { of: file, made: withoutLibraries(file).then((blob) => new File([blob], bareName(file.name), { type: 'application/zip' })) }
  return bared.made
}

/**
 * What the tick says, done to the package that is here: Download saves the one without its libraries, or the
 * package as built, and its size is said. One built meanwhile is left to its own call; a preview has its link.
 */
async function bareOrWhole(): Promise<void> {
  const file = full
  // No package yet, of a preview: Download's link opens a tab that saves it, and says which.
  if (!file) return void (previewed.length && (download.href = savingLink()))
  let saved = file
  if (bare) {
    baring++
    try {
      saved = await bareOf(file)
    } catch {
      // Not made, which no package built here was seen to do: the package as built stays, and the tick says so.
      if (full === file) bareInput.checked = bare = false
    } finally {
      baring--
    }
  }
  if (full !== file || (bare ? saved === file : saved !== file) || kept === saved) return
  linkTo(saved)
  about(undefined, typeNamed, saved === file ? file.size : `${sized(saved.size)} without libraries`)
}

/**
 * What the changes made, checked against the person's file, said to the chat by the card. The person sees
 * how many did not apply, how many mistakes and how many texts may be changed only in part, not each.
 */
async function reportChanges(before: Saved & { names: string[] }, applied: ReturnType<typeof applyChanges>): Promise<void> {
  let found: Awaited<ReturnType<typeof findingsOf>> = { checked: false, problems: [], notes: [], libraries: [], links: [], versions: [] }
  try {
    found = await findingsOf(await openedPack(CURRENT), before, applied.saved, before.names)
  } catch {
    // Unchecked, and said so.
  }
  report = { title: applied.saved.manifest.title, applied: applied.applied, total: changes.length, failed: applied.failed, did: applied.did, inPart: applied.inPart, inPartMore: applied.inPartMore, ...found, ...(changedStop ? { stopped: changedStop } : {}) }
  tellFindings()
  offerHand()
}

/** The report said to the chat by the card, again where the changed file stopped after it was said. */
function tellFindings(): void {
  if (!report) return
  telling = ++askedId
  toParent({ type: 'findings', id: telling, ...report, ...asGiven() })
  // A tab has no chat to answer: the person reads there what the changes did.
  if (!framed) findingsTold(false)
}

/** The file's text as the chat was given it, with each report in its context, which the report takes the place of:
 * the next changes name places in it. Not in a message on a press, where the context still holds it. */
const asGiven = (): { text?: string } => readText && readText.length <= HANDED_MOST ? { text: readText } : {}

/** What the chat has to fix, of the report, by number: what did not apply, and what H5P would not take. */
const toMend = (): { failed: number, problems: number } => ({ failed: (report?.failed as unknown[] | undefined)?.length ?? 0, problems: (report?.problems as unknown[] | undefined)?.length ?? 0 })

/** How the card's telling went: the person sees what was done, what to look at, and whether the chat knows
 * the rest; one that took no word of the card's gets it as a message, on the person's press. */
function findingsTold(ok: boolean): void {
  telling = 0
  if (!report) return
  const { failed, problems } = toMend()
  // Not how many the list held: the chat's own count, which its next list changes ("69 of 79", then "all 69").
  const done = typeof report.stopped === 'string' && !Number(report.applied)
    ? 'No change was made.'
    : failed ? `${failed} ${failed === 1 ? 'change' : 'changes'} could not be made${framed ? ' yet' : ''}.` : Number(report.total) === 1 ? 'The change is in.' : 'All changes are in.'
  const stop = changedStop ? ` The changed activity does not play here: ${changedStop.replace(/^The changed file does not play: /, '')}` : typeof report.stopped === 'string' && report.stopped ? ` ${report.stopped}` : ''
  // A text a change for another altered in part may read right: said as that, for the chat to read each (design/mcp.md).
  const part = ((report.inPart as unknown[] | undefined)?.length ?? 0) + (Number(report.inPartMore) || 0)
  const partly = part ? ` ${part} ${part === 1 ? 'text' : 'texts'} may be only partly changed.` : ''
  // In a tab, with no chat to fix anything or to be told: what was done, and no more.
  if (!framed) return under(`${done}${stop}${partly}`)
  const libraries = (report.libraries as string[] | undefined) ?? []
  const needs = libraries.length ? ` It needs ${libraries.join(', ')}, which the file lacks: "With current libraries" makes one that holds ${libraries.length === 1 ? 'it' : 'them'}.` : ''
  const links = (report.links as string[] | undefined) ?? []
  const linked = links.length ? ` The changes add ${links.length === 1 ? 'a web address' : `${links.length} web addresses`}: ${links.slice(0, 3).join(', ')}${links.length > 3 ? '…' : ''}.` : ''
  const unchecked = report.checked === false ? ' The changed content could not be checked here.' : ''
  const mend = failed + problems + (report.stopped ? 1 : 0)
  const mistakes = problems ? ` The check found ${problems === 1 ? 'a mistake' : `${problems} mistakes`}.` : ''
  // Nothing to fix, but a note, a library or an address the chat should say: the press still tells it where no word reached it.
  const more = ['notes', 'libraries', 'links', 'versions'].some((key) => ((report![key] as unknown[] | undefined)?.length ?? 0) > 0)
  if (!mend && part) {
    under(`${done}${stop}${partly}${ok ? ` Write "Check ${part === 1 ? 'it' : 'them'}" in the chat.` : ` The chat does not know yet${hostAsks ? '' : ': tell it'}.`}${needs}${linked}${unchecked}`)
    keepAsk.hidden = ok || !hostAsks
    keepAsk.disabled = false
    return
  }
  if (!mend) {
    under(`${done}${stop}${needs}${linked}${unchecked || (typeof report.stopped === 'string' ? '' : ' The check found no new mistakes.')}`)
    keepAsk.hidden = ok || !more || !hostAsks
    keepAsk.disabled = false
    return
  }
  // Any message brings the chat its report: the words to write are given, so nobody has to think of them.
  if (ok) return under(`${done}${stop}${mistakes}${partly} Write "Fix ${mend + part === 1 ? 'it' : 'them'}" in the chat.${needs}${linked}${unchecked}`)
  under(`${done}${stop}${mistakes}${partly} The chat does not know yet${hostAsks ? '' : ': tell it'}.${needs}${linked}${unchecked}`)
  keepAsk.hidden = !hostAsks
  keepAsk.disabled = false
}

/** The report handed to the chat as a message, on the person's press, where no word of the card's reached it. */
function askFindings(): void {
  if (!report || keepAsk.disabled) return
  keepAsk.disabled = true
  awaited = ++askedId
  toParent({ type: 'findings', id: awaited, ...report, ask: true })
  keepLabel.textContent = 'Telling the chat…'
}

/**
 * The changed package built again with this page's libraries, for a site that has those: the
 * person's choice, since a site with the file's own versions only may refuse a newer one.
 */
async function rebuildChanged(): Promise<void> {
  if (!changedFile || rebuild.disabled) return
  // Built already: the press goes back and forth between the two, and neither is lost.
  if (rebuiltFile && keptRebuilt) {
    keepChanged(changedFile)
    keptRebuilt = false
    rebuild.textContent = 'With current libraries'
    return under('Download saves the changed file with its own libraries, which a site that has them takes.')
  }
  if (rebuiltFile) {
    keepChanged(rebuiltFile)
    keptRebuilt = true
    rebuild.textContent = 'With its own libraries'
    return under(`Download saves the one built with current libraries, ${sized(rebuiltFile.blob.size)}.`)
  }
  rebuild.disabled = true
  under('Building it again with current libraries…')
  try {
    const libraries = await openedPack(CURRENT)
    const own = new File([changedFile.blob], changedFile.name, { type: 'application/zip' })
    const read = await readPackage(own, { libraries })
    const result = await buildPackage(read.source, { libraries, files: await packageFiles(own, read.files), ...fetchOf(read.source) })
    rebuiltFile = { blob: result.blob, name: packageName(String(result.manifest.title ?? '')) }
    keepChanged(rebuiltFile)
    keptRebuilt = true
    rebuild.textContent = 'With its own libraries'
    // What a source does not carry, said by number: the read leaves out or reads otherwise a few fields.
    const left = read.notes.length ? ` Building it again left out or changed ${read.notes.length} thing${read.notes.length === 1 ? '' : 's'} of the file.` : ''
    under(`Built again with current libraries, ${sized(result.blob.size)}: Download saves this one. A site needs H5P core ${result.coreApi.majorVersion}.${result.coreApi.minorVersion} or newer to take it.${left}`)
  } catch (error) {
    const said = error instanceof SourceError ? error.message.split('\n').slice(0, 2).join(' ') : error instanceof Error ? error.message : String(error)
    under(`It could not be built again: ${said}`)
  } finally {
    rebuild.disabled = false
  }
}

/** What the player said of a package it did not start, with the libraries it found missing, until the read says whether it is one. */
let stopped: { code?: string, message: string, missing?: { folders: string[], carried?: boolean } } | null = null
/** What the chat hears of a changed file that plays only with its own scripts, and the person under the stage. */
const OWN_STOP = 'it plays only with its own scripts, which a chat’s card does not run. Downloaded, it opens in a tab of the play page, which asks the person before it runs them.'

/**
 * The person is asked, in a tab, whether a package's own scripts may run: which libraries it brings,
 * and what their scripts could do on this site. Nothing of them has run, and none does without the press.
 */
function askOwn(folders: string[]): void {
  const names = folders.map((folder) => folder.replace(/-(\d+\.\d+)$/, ' $1'))
  const listed = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ')
  ownText.textContent = `It needs ${listed}, which this page does not have: the file brings ${names.length === 1 ? 'its own copy' : 'its own copies'}. Those scripts would run on this site and could read or change what other activities left here in this browser. Open it only if you trust where the file came from.`
  ownOpen.disabled = false
  show('own', `This file plays only with its own scripts. ${ownText.textContent}`)
}

/** A package that does not play: why, said where another is asked for. One that reads back is a
 * package, so an archive the frame could not keep is the browser's trouble, as with one built here. */
function notPlaying(): void {
  if (!stopped || (!readText && !unread)) return
  // One that carries the libraries the pack lacks plays with its own scripts alone: the file's
  // trouble, not the browser's. In a tab the person is asked; a frame sends them to one.
  const own = stopped.missing?.carried ? stopped.missing.folders : null
  if (own && !framed) {
    stopped = null
    return askOwn(own)
  }
  // The changed file: the chat is told, and the person sees why, with no file asked for again.
  if (changedFile) {
    const why = own ? OWN_STOP : stopped.message.trim()
    changedStop = `The changed file does not play: ${why}`
    stopped = null
    if (report) {
      report.stopped = changedStop
      tellFindings()
    }
    // With its download kept: the tab makes the changes again, or is given the download.
    if (own) return elsewhere('own')
    // An end to the loading, with the changed file's download kept, and no file asked for again.
    errorTitle.textContent = 'The changed activity does not play here'
    errorText.textContent = why
    fix.hidden = true
    return show('error', `The changed activity does not play here. ${why}`)
  }
  if (own) {
    stopped = null
    return elsewhere('own')
  }
  // A library neither the file nor the pack has is the file's trouble too, said as it is.
  if (!unread && framed && !stopped.missing && (stopped.code === 'bad-archive' || stopped.code === 'quota')) return elsewhere('kept')
  const why = (unread || stopped.message).trim().replace(/\.?$/, '. ')
  packaged = null
  source = undefined
  readText = unread = ''
  // The next one's text is the chat's to take or not: what it said of this one is no answer for that.
  readTold = null
  stopped = null
  askPackage(`It does not play here: ${why}`)
}

/** The button that hands the package's source to the chat, once it plays, where the chat would not
 * take it in its context. Why the chat cannot change one is said in its place, once. */
function offerHand(): void {
  if (!opening || !packaged || main.dataset.state !== 'ready' || (!readText && !unread)) return
  // A changed one: the chat has its changes, and the file they apply to; once the package plays, the
  // way to a build of current libraries, and what the card's telling said.
  if (changedFile || changesLost) {
    hand.hidden = true
    rebuild.hidden = !changedFile || !report
    return
  }
  if (!hostAsks) return
  const long = readText.length > HANDED_MOST
  // A press puts the whole text in the chat as one message, shown as the person's: no button where the
  // chat took it in its context, or has yet to say, for a tap not meant (one on a phone sent it, 2026-12-15).
  hand.hidden = !readText || long || readTold !== false
  if (readText && !long) {
    if (readTold && keepBox.hidden) under('The chat has this activity\'s text: tell it what to change.')
    return
  }
  if (!keepBox.hidden) return
  under(long
    ? `The chat cannot change this activity here: its source is ${readText.length.toLocaleString('en-GB')} characters, and one message to the chat carries ${HANDED_MOST.toLocaleString('en-GB')}.`
    : `The chat cannot change this activity: ${unread}`)
}

/** The package's source handed to the chat, by the parent, which says how that went. */
function handSource(): void {
  if (!readText || !packaged || hand.disabled) return
  hand.disabled = true
  handing = ++askedId
  toParent({ type: 'hand', id: handing, title: title.textContent ?? '', name: packaged.name, text: readText })
  under('Handing the activity to the chat…')
}

/** How the handing went. A chat still writing its reply may take no message, so a no leaves the
 * button; a yes takes it away, since the chat has the source and a second press would send it again. */
function sourceHanded(ok: boolean): void {
  handing = 0
  hand.disabled = false
  hand.hidden = ok
  under(ok ? 'The chat has the activity. Tell it what to change: the changed one comes in its reply.' : 'The chat did not take it: try again once its reply is done.')
}

/** How the asking with the report went: the chat answers with the activity again. */
function findingsAsked(ok: boolean): void {
  awaited = 0
  keepAsk.hidden = ok
  keepAsk.disabled = false
  keepLabel.textContent = ok ? 'The chat was told. The changed activity comes again in its reply.' : 'The chat did not take it: try again once its reply is done.'
}

/** The package saved in a tab that only saves, and the tab closed later, counting only while seen and
 * focused: a question of the browser's own may be over it, or the tab behind another. */
function savedHere(file: File): void {
  saveUnasked = false
  download.click()
  const named = `${file.name}, ${sized(file.size)},`
  let left = 5
  const said = (): void => { savedText.textContent = `${named} is in your downloads. This tab closes in ${left} s.` }
  savedStay.hidden = false
  savedPlay.hidden = true
  said()
  show('saved', `Your .h5p is saved: ${named} is in your downloads. This tab closes itself in a few seconds.`)
  clearInterval(closing)
  closing = setInterval(() => {
    if (document.hidden || !document.hasFocus()) return
    if (--left > 0) return said()
    // A tab the browser lets no page close stays, and says what it would have.
    stay()
    window.close()
  }, 1000)
}

/** The tab kept open: the way on where the browser saved nothing, and the activity to play. */
function stay(): void {
  clearInterval(closing)
  savedText.textContent = `${kept?.name ?? 'The .h5p'}, ${sized(kept?.size ?? 0)}, is in your downloads. If nothing was saved, press Download.`
  savedStay.hidden = true
  savedPlay.hidden = false
}

/** How much of a file for the download has come. */
function keepCount(name: string, received: number, total: number, index = 1, count = 1): void {
  if (!bringing) return
  const what = count > 1 ? 'files' : previewed.length === 1 ? called(name || previewed[0]!) : 'file'
  keepLabel.textContent = `Getting your ${what} for the download…${count > 1 ? ` ${index} of ${count},` : ''} ${sized(received)}${total > 0 ? ` of ${sized(total)}` : ''}`
  keepProgress.setAttribute('aria-label', count > 1 ? `Getting file ${index} of ${count} for the download` : 'Getting the file for the download')
  if (total > 0) {
    const done = Math.min(100, Math.round(received / total * 100))
    delete keepProgress.dataset.indeterminate
    keepProgress.setAttribute('aria-valuenow', String(done))
    keepBar.style.setProperty('--done', `${done}%`)
  }
}

/** The package to keep, built with its files while the player plays on. Saved only where Download
 * asked: files sent unasked make Download a link to it. */
async function keep(): Promise<void> {
  if (packing) return
  const { files, missing } = filesFor(wanted)
  if (missing.length) {
    if (keeping) keepLabel.textContent = `Still needed for the download: ${new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(missing.map(baseName))}.`
    return
  }
  packing = true
  bringing = false
  // What an earlier build found is not this one's to ask of, nor is the answer to an asking about it.
  toFix = ''
  awaited = 0
  fetchStop?.abort()
  if (keeping) preparing(`Building the .h5p with your ${previewedAs()} in it…`, false)
  try {
    const result = await buildPackage(source, { libraries: await openedPack(builtWith ?? packsFor()), files, ...fetchOf(source) })
    const file = new File([result.blob], packageName(String(result.manifest.title ?? '')), { type: 'application/zip' })
    // Download may have been pressed while this was built.
    const asked = keeping
    previewed = []
    keeping = false
    whole = true
    void remember(files)
    about(result.manifest.title, result.builtWith, result.blob.size)
    toParent({ type: 'built', file, title: result.manifest.title, size: sized(result.blob.size) })
    // Without its libraries where the tick says so, made before anything is saved.
    await keepWhole(file)
    const saved = kept ?? file
    keepBox.hidden = true
    download.removeAttribute('aria-disabled')
    downloadLabel.textContent = 'Download .h5p'
    if (!asked) return
    // The download the person asked for: made by a parent that saves files, where it takes this one, or by this page.
    if (hostSaves !== null && saved.size <= hostSaves) return handOver(saved)
    download.click()
    // A save the link asked for, with no press: said where it shows, with the way on where the browser saved nothing.
    if (unasked) saying(`Your .h5p is saved to your downloads, ${sized(saved.size)}. You can close this tab. If nothing was saved, press Download.`)
    else announce(`The .h5p is ready, ${sized(saved.size)}: downloading.`)
  } catch (error) {
    // Unasked, nothing is said: the preview plays on, and Download builds from the same files.
    if (!keeping) return
    const text = `The .h5p could not be built: ${error instanceof Error ? error.message : String(error)}`
    keepInstead.hidden = false
    keepProgress.hidden = true
    keepLabel.textContent = text
    // Problems of the source's, which only this build, with the files, could find: the chat's to fix.
    toFix = error instanceof SourceError ? error.message : ''
    saidBefore = text
    offerChat()
    download.removeAttribute('aria-disabled')
    downloadLabel.textContent = 'Try again'
    announce(text)
  } finally {
    packing = false
  }
}

/** Builds and plays the activity. `refused`: what this pack said of a source built again as cards before
 * were, said in its place where that is refused too, since the chat writes for the fields as they are. */
async function play(refused?: SourceError): Promise<void> {
  const build = ++builds
  clearTimeout(askTimer)
  askTimer = undefined
  toFix = ''
  awaited = 0
  const found = filesFor(wanted)
  const { linked, missing } = linksFor(found.missing)
  if (missing.length) return ask(missing)
  // The build asks a video's host whether the video is there: not before the person's press. A tab
  // that only saves plays nothing, and builds without the host's word.
  if (!savingOnly && !hostsOk(source, () => void play(refused))) return
  busy('Building the activity in your browser…')
  const packs = builtWith = packsFor()
  try {
    const result = await buildPackage(source, { libraries: await openedPack(packs), files: found.files, linked, ...fetchOf(source) })
    if (build !== builds) return
    // A preview is weighed without its libraries too, for what Download saves with the tick: a
    // moment, before it plays. With them where that fails, so a tab is opened sooner, never later.
    const light = result.linked.length ? await withoutLibraries(result.blob).then((made) => made.size, () => result.blob.size) : 0
    if (build !== builds) return
    const file = new File([result.blob], packageName(String(result.manifest.title ?? '')), { type: 'application/zip' })
    previewed = result.linked
    shownFrom = linked
    previewWeighs = result.blob.size
    previewBare = light
    download.hidden = false
    bareBox.hidden = false
    if (previewed.length) {
      // A preview's addresses expire, so Download fetches the bytes first. Its link opens a tab that
      // saves the package; a press here is taken below.
      if (packageUrl) URL.revokeObjectURL(packageUrl)
      packageUrl = null
      full = null
      download.href = savingLink()
      download.removeAttribute('download')
      about(result.manifest.title, result.builtWith, `${previewedAs() === 'files' ? 'its files play' : `its ${previewedAs()} plays`} from the chat`)
      // The files the person gave are kept as after a whole build: those that play from the chat are not theirs.
      void remember(found.files)
    } else {
      whole = true
      void remember(found.files)
      // A file still on its way for it is not needed.
      fetchStop?.abort()
      about(result.manifest.title, result.builtWith, result.blob.size)
      toParent({ type: 'built', file, title: result.manifest.title, size: sized(result.blob.size) })
      // Without its libraries where the tick or the link says so: the player does not wait for that, a tab that only saves does.
      const made = keepWhole(file)
      if (savingOnly) await made
      if (build !== builds) return
    }
    // A tab that only saves has what it came for: no player is drawn.
    if (savingOnly && whole) return savedHere(kept ?? file)
    // A tab that was to save, and plays a preview instead: the player asks the host, so the person is asked.
    if (!hostsOk(source, () => void play(refused))) return
    busy('Starting the activity…')
    playerBox.hidden = false
    player.pack = packs.play
    player.file = file
  } catch (error) {
    if (build !== builds) return
    if (error instanceof SourceError) {
      // A card that said nothing of its libraries may be one made before cards said: built as those were, once.
      if (!madeWithNow()) {
        triedBefore = true
        if (packsFor() !== packs) return play(error)
      }
      const said = refused ?? error
      const count = (said as SourceError & { problems: Problem[] }).problems.length
      const them = count === 1 ? 'it' : 'them'
      return fail(`The activity has ${count} problem${count === 1 ? '' : 's'}`, hostAsks ? `Ask the chat to fix ${them}, or open the build page to see ${them}.` : `Open it in the build page to see and fix ${them}.`, true, said.message)
    }
    // A pack that could not open is opened again at the next build.
    opened.delete(packs.install)
    fail('It could not be built', error instanceof Error ? error.message : String(error))
  }
}

async function start(): Promise<void> {
  if (opening) {
    // A package to open: none is in the link, so the way on elsewhere is the same page, to choose it
    // in, with the chat's changes where they name their file.
    ownFragment = `#package${changesCarried}`
    title.textContent = 'Your H5P activity'
    const why = cannotStart()
    if (why) return elsewhere(why)
    busy('Opening your activity…')
    return askPackage()
  }
  let text: string | null
  try {
    text = await sourceFromFragment(location.hash)
  } catch {
    return fail('The link is damaged', 'Its activity cannot be read. Ask the chat for it again.')
  }
  if (text === null) return fail('The link carries no activity', 'This page plays the one an AI chat put in its link.')
  const parsed = parseSource(text)
  if ('problem' in parsed) return fail('The activity cannot be read', 'Open it in the build page to see why.', true)
  source = parsed.source
  // The same activity is the same key, however its link wrote it: its files are found again by it.
  sourceKey = keyOf(JSON.stringify(source)).catch(() => '')
  ownFragment = await fragmentFromSource(compactSource(text) ?? '')
  // The addresses the link carried, kept before the files are known to be wanted: the build below is the one that uses them.
  takeLinks(carried.links, {})
  wanted = namedFiles(source)
  const written = source as { title?: unknown, type?: unknown }
  about(written.title, written.type)
  // Where the player cannot start here, nothing is built for it: the way on at once. Not in a tab
  // that only saves, which builds and downloads the package with no player.
  const why = savingOnly ? null : cannotStart()
  if (why) return elsewhere(why)
  // A tab that only saves fetches what the link gave addresses for first, and builds once.
  const { linked } = savingOnly ? linksFor(wanted) : { linked: {} }
  if (Object.keys(linked).length) return fetchThenBuild(linked)
  await play()
}

player.addEventListener('ready', () => {
  show('ready', `“${title.textContent}” is ready.`)
  // The question's pictures are not shown again as they were: a later question draws its own.
  for (const small of shown.values()) void small.then((picture) => picture?.close())
  shown.clear()
  offerHand()
  // The save a link asked for: made once, as Download would, with no press.
  if (!saveUnasked) return
  saveUnasked = false
  unasked = true
  if (previewed.length) fetchToKeep()
  else void bareDone.then(() => download.click())
})
player.addEventListener('error', (event) => {
  if (player.state === 'ready') return
  const { code, message, missingLibraries } = (event as unknown as CustomEvent<{ code?: string, message: string, missingLibraries?: { folders: string[], carried?: boolean } }>).detail
  // Not the activity's: a worker that could not register is the browser's, and so, framed, is an
  // archive it could not read or store, which plays in a tab (WebKit, 2026-11-25).
  if (code === 'no-worker') return elsewhere('kept')
  if (opening) {
    stopped = { code, message, missing: missingLibraries }
    return notPlaying()
  }
  if (framed && (code === 'bad-archive' || code === 'quota')) return elsewhere('kept')
  fail('It was built, but does not play', message, true)
})

// The address of the way on, copied, or left selected for the person's own keys where no clipboard is let.
elsewhereAddress.addEventListener('focus', () => elsewhereAddress.select())
elsewhereCopy.addEventListener('click', async () => {
  let copied = false
  try {
    await navigator.clipboard.writeText(elsewhereAddress.value)
    copied = true
  } catch {
    elsewhereAddress.select()
    try { copied = document.execCommand('copy') } catch { /* selected, at least */ }
  }
  if (copied) elsewhereCopy.textContent = 'Copied'
})
savedStay.addEventListener('click', stay)
// The person's press, in a tab alone: the package plays again with its own scripts, and the pack's
// libraries for what it lacks.
ownOpen.addEventListener('click', () => {
  if (framed || !playing || main.dataset.state !== 'own') return
  ownOpen.disabled = true
  busy('Starting the activity…')
  playerBox.hidden = false
  player.setAttribute('libraries', 'pack')
  player.trusted = true
  player.file = playing
})
// The package that was saved, played in the tab that was kept open.
savedPlay.addEventListener('click', () => {
  const file = full ?? kept
  if (!file) return
  savingOnly = false
  const begin = (): void => {
    busy('Starting the activity…')
    playerBox.hidden = false
    player.pack = (builtWith ?? packsFor()).play
    player.file = file
  }
  // It was built without its video host's word: the player asks the host, so the person is asked first.
  if (hostsOk(source, begin)) begin()
})
// The person's press: the hosts they were told of may be asked, and what waited for it goes on.
// The video that plays now plays on: the choice is dropped for the next card and the next visit.
keptAsk.addEventListener('click', () => {
  if (!keepHosts((keptHosts() ?? []).filter((host) => !keptHere.includes(host)))) return
  const { asks } = beforeHosts(keptHere)
  keptText.textContent = asks
  keptAsk.hidden = true
  announce(asks)
})

outsideLoad.addEventListener('click', () => {
  const go = onLet
  if (main.dataset.state !== 'outside' || !go) return
  onLet = null
  outsideLoad.disabled = true
  go()
})
// The file field is hidden, and the buttons open it.
choose.addEventListener('click', () => filesInput.click())
instead.addEventListener('click', () => filesInput.click())
keepInstead.addEventListener('click', () => filesInput.click())
chatAsk.addEventListener('click', askChat)
hand.addEventListener('click', handSource)
keepAsk.addEventListener('click', () => report ? askFindings() : askChat())
rebuild.addEventListener('click', () => void rebuildChanged())
// The person's tick: Download saves the activity without its libraries, or with them again. A save
// of the other one, still on its way, is no word on this one.
bareInput.addEventListener('change', () => {
  bare = bareInput.checked
  handed = false
  const chosen = bare
  bareDone = bareOrWhole().then(() => {
    if (bare !== chosen) return
    const size = kept && full && (kept === full) !== bare ? `, ${sized(kept.size)}` : ''
    announce(`Download saves the activity ${bare ? 'without' : 'with'} its libraries${size}.`)
  })
})
// Download: of a preview, fetches the files first; of a package, a link, or the package handed to
// a parent that saves files, where it is within what that parent saves.
download.addEventListener('click', (event) => {
  // The one without its libraries is being made, a moment: the press is not taken for the other.
  if (baring) return event.preventDefault()
  if (previewed.length) {
    event.preventDefault()
    // Heavier than the parent saves: the parent opens a tab of this page at once, which saves it, and
    // only where every file is at an address, which is all a tab can reach.
    const size = hostSaves !== null && hostOpens && !keeping ? previewSize() : null
    if (size !== null && size > hostSaves!) {
      toParent({ type: 'open', href: savingLink() })
      return saying(`This .h5p is about ${sized(size)}, more than the chat saves. A new tab gets your ${previewedAs()} and saves it there.`)
    }
    return fetchToKeep()
  }
  if (!kept) return
  if (hostSaves === null) {
    // A tab of the page's own: the browser saves what its link names.
    if (!framed) return askAfterSave()
    // Framed, with no parent that saves: the frame may drop the download with nothing said (#114).
    // A tab the parent opens builds the package again and saves it, where a tab builds the same one.
    if (hostOpens && tabBuilds() && !opening) {
      event.preventDefault()
      toParent({ type: 'open', href: savingLink() })
      return saying(`A new tab builds your .h5p and saves it. No tab? ${BY_HAND_TOO}`)
    }
    // Else the browser is left to try, and the way that works in any frame is said.
    return saying(`Nothing saved? ${BY_HAND_TOO}`)
  }
  if (kept.size > hostSaves) return tooBig(kept.size)
  event.preventDefault()
  if (!handed) handOver(kept)
})
// A link of this page, under a parent that opens links itself: the parent is handed its address.
// A press with a key held, or the browser's own menu, is left to the browser.
document.addEventListener('click', (event) => {
  if (!hostOpens || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[target="_blank"]') : null
  if (!link?.href) return
  event.preventDefault()
  toParent({ type: 'open', href: link.href })
})
filesInput.addEventListener('change', () => {
  const files = [...(filesInput.files ?? [])]
  filesInput.value = ''
  take(files, true)
})
// A row's button: the file field for that one file, of the kind its name says.
askList.addEventListener('click', (event) => {
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-path]') : null
  if (!button?.dataset.path) return
  picking = button.dataset.path
  oneInput.accept = endingsOf([picking])
  oneInput.click()
})
oneInput.addEventListener('change', () => {
  const [file] = oneInput.files ?? []
  oneInput.value = ''
  const path = picking
  picking = null
  if (file && path !== null) place(path, file)
})
// The files this browser kept under the names the activity uses: used on the person's press, those the copy still
// has, since another card may have dropped it after they were offered here.
useKept.addEventListener('click', () => {
  if (whole || packing) return
  const paths = linksFor(filesFor(wanted).missing).missing.filter((path) => offered.has(path))
  useKept.disabled = true
  void keptNamed(paths, baseName).then((still) => {
    useKept.disabled = false
    // A file or an address given while the copy was read goes first, and has begun a build of its own.
    const missing = new Set(linksFor(filesFor(wanted).missing).missing)
    const left = paths.filter((path) => missing.has(path))
    if (whole || packing || !left.length) return
    for (const path of left) {
      const file = offered.get(path)
      const now = still[path]
      if (!file || !now || now.size !== file.size || now.lastModified !== file.lastModified) {
        offered.delete(path)
        continue
      }
      placed.set(path, now)
      ownFiles.add(now)
      fromBrowser.add(path)
    }
    notFetched = ''
    void play()
    if (main.dataset.state === 'asking') choose.focus()
  })
})
// A browser that has a Cache and gives this page none keeps nothing: the tick would promise what it does not do.
void askCopy().then((given) => { if (!given) keepFilesBox.hidden = true })
/** Drops the copy, and what it gave the question: none of it is offered, or said to be from here. Whether it is done. */
async function dropCopy(): Promise<boolean> {
  if (!await forgetKept()) return false
  const said = offered.size + fromBrowser.size > 0
  const asking = main.dataset.state === 'asking' && !opening && !whole && !packing
  // An activity already built keeps the file it was built with; a question still shown asks for it again.
  if (asking) for (const path of fromBrowser) placed.delete(path)
  offered.clear()
  fromBrowser.clear()
  if (said && asking) ask(linksFor(filesFor(wanted).missing).missing)
  return true
}
// The person's tick: off, nothing is kept or looked for, and what was kept goes, since no card would then offer to forget it.
keepFiles.addEventListener('change', () => {
  setKeeps(keepFiles.checked)
  if (keepFiles.checked) return announce(`A copy is kept in this browser for ${KEPT_DAYS} days.`)
  void dropCopy().then((done) => { if (done && !keepFiles.checked) announce('No copy is kept in this browser.') })
})
keptFilesForget.addEventListener('click', () => {
  keptFilesForget.disabled = true
  // What came from the copy is not kept again by a build after this.
  const from = [...fromBrowser].map((path) => placed.get(path))
  void dropCopy().then((done) => {
    keptFilesForget.disabled = false
    if (!done) return
    for (const file of from) if (file) ownFiles.delete(file)
    keptFilesForget.hidden = true
    keptFilesText.textContent = 'Forgotten: this browser keeps none of your files now. A later card asks for them.'
    announce(keptFilesText.textContent)
    // Its button is gone: the words take the focus, so a key press is not lost.
    keptFilesBox.tabIndex = -1
    keptFilesBox.focus()
  })
})
// A file given under another name, and the name the person says it has in the activity.
askSpareList.addEventListener('change', (event) => {
  const select = event.target instanceof HTMLSelectElement ? event.target : null
  const file = select ? spares[Number(select.dataset.spare)] : undefined
  if (select?.value && file) place(select.value, file)
})
// A file dropped on the stage while it is asked for, as one chosen.
const asked = (): boolean => main.dataset.state === 'asking' || main.dataset.state === 'fetching'
main.addEventListener('dragover', (event) => {
  if (!asked() || !event.dataTransfer?.types.includes('Files')) return
  event.preventDefault()
  main.dataset.drop = ''
})
main.addEventListener('dragleave', (event) => { if (!main.contains(event.relatedTarget as Node | null)) delete main.dataset.drop })
main.addEventListener('drop', (event) => {
  delete main.dataset.drop
  if (!asked() || !event.dataTransfer?.files.length) return
  event.preventDefault()
  take([...event.dataTransfer.files], true)
})

/** What a message gives by name, where it gives it. */
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {}

/** A count of bytes as a message gives it: a number that is one, and not below nothing. */
const amount = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null

/** Addresses the parent gives for its files: kept where http(s) and a video or a recording, and built
 * with where a file is missing. While a preview plays, a new address is no new activity. */
function takeLinks(given: Record<string, unknown>, sizes: Record<string, unknown>): void {
  let added = false
  for (const [name, address] of Object.entries(given)) {
    if (typeof address !== 'string' || !/^https?:\/\//i.test(address) || !URL.canParse(address) || !playable(name)) continue
    // What the file there weighs, where the parent knows: a tab is opened for one it could not save.
    const size = amount(sizes[name])
    if (size !== null) sizeAt.set(address, size)
    // The same address again, as with its size once that is known, is nothing new to build with.
    if (links.get(baseName(name)) === address) continue
    links.set(baseName(name), address)
    added = true
  }
  // While files the parent gave addresses for are fetched, the build waits for them.
  if (added && !previewed.length && !givenLeft && filesFor(wanted).missing.length) void play()
}

/** What the file at an address weighs, from the answer's head, the request dropped before its body:
 * Download then opens a tab at once for a package the parent could not save. */
async function weigh(address: string): Promise<void> {
  const dropped = new AbortController()
  try {
    const response = await fetch(address, { signal: dropped.signal })
    const total = Number(response.headers.get('content-length')) || 0
    dropped.abort()
    if (total) sizeAt.set(address, total)
  } catch { /* not known: Download fetches and finds out */ }
}

/**
 * The addresses the parent gives for the person's files, asked of the chat. This page fetches from
 * them, never the parent: a card's policy then names no store, which a chat may move.
 */
function fromParent(addresses: Record<string, unknown>, sizes: Record<string, unknown>, types: Record<string, unknown>): void {
  const valid = Object.entries(addresses).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && /^https?:\/\//i.test(entry[1]) && URL.canParse(entry[1]))
  for (const [name] of valid) if (typeof types[name] === 'string') typeAt.set(baseName(name), types[name])
  const plays = valid.filter(([name]) => playable(name))
  // Download asked for the bytes of what plays from an address: fetched from the new one. An earlier
  // card's report of sizes is no new address: that card brings the bytes, as its files.
  if (bringing && previewed.length) {
    const report = Object.keys(sizes).length > 0
    for (const [name, address] of plays) {
      const size = amount(sizes[name]) ?? sizeAt.get(links.get(baseName(name)) ?? '')
      if (size !== undefined) sizeAt.set(address, size)
      if (!report) links.set(baseName(name), address)
    }
    if (report) return
    shownFrom = { ...shownFrom, ...linksFor(previewed).linked }
    return void fetchFiles()
  }
  // A picture never plays from an address: one still missing is fetched whole, after those before it.
  const missing = new Set(filesFor(wanted).missing.map(baseName))
  const toFetch = valid.filter(([name]) => !playable(name) && missing.has(baseName(name))).map(([name, address]): [string, string] => [baseName(name), address])
  if (toFetch.length) {
    givenLeft++
    // What one fetch throws does not stop the next.
    given = given.then(() => fetchGiven(toFetch)).catch(() => {})
  }
  takeLinks(Object.fromEntries(plays), sizes)
  for (const [, address] of plays) if (!sizeAt.has(address)) void weigh(address)
}

// From the frame's parent: that it holds no file, the theme, what the chat saves and opens, and how a
// save went. An earlier card, which a chat's old reply keeps, sends the files or their addresses.
window.addEventListener('message', (event) => {
  if (!framed || event.source !== window.parent) return
  const message = event.data as { source?: unknown, type?: unknown, files?: unknown, links?: unknown, link?: unknown, sizes?: unknown, types?: unknown, name?: unknown, received?: unknown, total?: unknown, index?: unknown, count?: unknown, theme?: unknown, max?: unknown, id?: unknown, ok?: unknown, libraries?: unknown } | null
  if (message?.source !== 'h5p-play-host') return
  if (message.type === 'files' && Array.isArray(message.files)) take(message.files.filter((file): file is File => file instanceof File))
  else if (message.type === 'links' && message.links && typeof message.links === 'object') fromParent(message.links as Record<string, unknown>, record(message.sizes), record(message.types))
  else if (message.type === 'package' && typeof message.link === 'string') packageFromParent(message.link, typeof message.name === 'string' ? baseName(message.name) : '')
  else if (message.type === 'no-package' && opening && !packaged) askPackage()
  else if (message.type === 'no-package' && !opening && !packageMay) {
    // An edit whose call carried no package: the person may choose the .h5p the files are in.
    packageMay = true
    if (main.dataset.state === 'asking' || askTimer !== undefined) ask(linksFor(filesFor(wanted).missing).missing)
  }
  // A card that holds no file of the person's says so at once: the question does not wait for one.
  else if (message.type === 'no-files' && !opening && askTimer !== undefined) ask(linksFor(filesFor(wanted).missing).missing)
  else if (message.type === 'failed') failed()
  else if (message.type === 'saves') hostSaves = amount(message.max) ?? Infinity
  else if (message.type === 'opens') hostOpens = true
  else if (message.type === 'asks') {
    hostAsks = true
    if (toFix) offerChat()
    offerHand()
  } else if (message.type === 'handed' && handing && message.id === handing && typeof message.ok === 'boolean') sourceHanded(message.ok)
  else if (message.type === 'asked' && awaited && message.id === awaited && typeof message.ok === 'boolean') {
    if (report) findingsAsked(message.ok)
    else chatAsked(message.ok)
  }
  else if (message.type === 'told' && telling && message.id === telling && typeof message.ok === 'boolean') findingsTold(message.ok)
  else if (message.type === 'read-told' && typeof message.ok === 'boolean' && readTold === null) {
    readTold = message.ok
    offerHand()
  }
  else if (message.type === 'saved' && handedId && message.id === handedId && typeof message.ok === 'boolean' && (handed || message.ok)) saveDone(message.ok)
  else if (message.type === 'progress' && amount(message.received) !== null) fetching(typeof message.name === 'string' ? message.name : '', amount(message.received)!, amount(message.total) ?? 0, amount(message.index) || 1, amount(message.count) || 1)
  else if (message.type === 'theme' && (message.theme === 'light' || message.theme === 'dark')) document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')!.content = message.theme
  else if (message.type === 'libraries') madeWithFromParent(librariesFrom(message.libraries))
})

/** A package the parent gives an address for: fetched after the files before it, which share the one fetch that can be stopped. */
function packageFromParent(address: string, name: string): void {
  givenLeft++
  given = given.then(() => fetchPackage(address, name)).catch(() => {})
}

/** What the card says it was made with, which comes with the chat's result, after the source: a build
 * begun with other libraries begins again, but not one waiting on files, nor a download. */
function madeWithFromParent(said: string[] | 'before' | null): void {
  if (!said) return
  madeWith = said
  // Shown before any build, the address of a tab is written again to carry them.
  if (main.dataset.state === 'elsewhere' && elsewhereWhy) return elsewhere(elsewhereWhy)
  if (!builtWith || packsFor() === builtWith || packing || savingOnly) return
  const state = main.dataset.state
  if (state === 'building' || state === 'ready' || state === 'error') void play()
}

void start()
window.addEventListener('hashchange', () => location.reload())
