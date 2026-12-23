import '@missing-elements/h5p-offline-player'
import { buildPackage, openPack, SourceError, withoutLibraries } from '@missing-elements/h5p-author/browser'
import { pack as installPack } from '@missing-elements/h5p-libraries/install'
import { pack } from '@missing-elements/h5p-libraries'
import { runtime } from '@missing-elements/h5p-runtime'
import { frameRead } from '../play/frame'
import { keptHosts } from '../play/kept'
import { bareName, baseName, beforeHosts, compactSource, fragmentFromSource, kindOf, matchFiles, namedFiles, packageName, parseSource, sized, sourceFromFragment, videoHosts, type Problem } from '../play/source'
import { formatSource, jsonProblem, place, type Target, wholeSource } from '../play/json-scan'
import { forTheChat, linksSource, typesNamed, type TypeFile } from './build-source'
import type { SourceEditor } from './editor'

// The build page: a source a chat wrote becomes a .h5p here, in the browser, and plays; nothing leaves
// it. Its rules and the reasons are in design/mcp.md, *The build page*.

type Opened = Awaited<ReturnType<typeof openPack>>

const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id)
  if (!element) throw new Error(`The page has no #${id}`)
  return element as T
}

const sourceField = $<HTMLTextAreaElement>('source')
const sourceLabel = $('source-label')
const sourceState = $('source-state')
const sourceFile = $<HTMLInputElement>('source-file')
const linkState = $('link-state')
const openSource = $<HTMLButtonElement>('open-source')
const filesStep = $('files-step')
const fileList = $<HTMLUListElement>('file-list')
const filesInput = $<HTMLInputElement>('files')
const filesNote = $('files-note')
const buildButton = $<HTMLButtonElement>('build')
const buildNumber = $('build-number')
const playNumber = $('play-number')
const status = $('status')
const problemsBox = $('problems-box')
const problemsList = $<HTMLUListElement>('problems')
const copyProblems = $<HTMLButtonElement>('copy-problems')
const copyResult = $('copy-result')
const copyTypes = $('copy-types')
const notesBox = $('notes-box')
const notesList = $<HTMLUListElement>('notes')
const playStep = $('play-step')
const download = $<HTMLAnchorElement>('download')
const downloadSource = $<HTMLAnchorElement>('download-source')
const downloadBare = $<HTMLAnchorElement>('download-bare')
const player = $('player') as HTMLElementTagNameMap['h5p-player']
// The sample that plays is a site's landing page's, which loads this script too: here it may not be.
const sample = document.getElementById('sample') as HTMLElementTagNameMap['h5p-player'] | null
const sampleFigure = document.getElementById('sample-figure')
const sampleNote = document.getElementById('sample-note')
const sampleSource = $<HTMLButtonElement>('sample-source')
const sampleSourceResult = $('sample-source-result')

// Untrusted, as every package plays, with its libraries from this page's own copy of the pack.
for (const each of [player, sample]) {
  if (!each) continue
  each.runtime = runtime
  each.pack = pack
}

/** The sample a visitor with no source is shown, and its source, beside the page. */
const SAMPLE = 'sample.h5p'
const SAMPLE_SOURCE = 'sample.json'

/** The editor the source is in, once it has loaded; until then, and where it cannot, the textarea. */
let editor: SourceEditor | null = null
/** The pack, opened at the first build and kept for the page's builds. */
let opened: Promise<Opened> | null = null
/** The files chosen so far, by name; a file chosen again under the same name replaces the first. */
const chosen = new Map<string, File>()
/** The problems last shown, for the copy button. */
let shownProblems: Problem[] = []
/** The h5p-author skill's type files beside the page, and the list of them (vite.config.ts). */
const TYPES = 'types/'
/** The type files there are, asked for once, and each one's text as it was fetched. */
let typeIndex: Promise<Set<string>> | null = null
const typeTexts = new Map<string, Promise<string>>()
/** The type files of the problems shown, once they are here, and the fetch that brings them. */
let shownTypeFiles: TypeFile[] = []
let typeFilesArriving: Promise<void> | null = null
/** Counts the lists of problems shown, so that type files fetched for an earlier one are dropped. */
let shows = 0
/** The address of the package last built, given back when the next one replaces it. */
let packageUrl: string | null = null
/** The address of its source, as the build took it, given back likewise. */
let sourceUrl: string | null = null
/** The address of that package without its libraries, given back likewise. */
let bareUrl: string | null = null
/** Counts builds, so that one overtaken by a newer one shows nothing. */
let builds = 0
/** The video hosts the person let this page ask, by name, and those it last told them of: a press on Build after that lets them. */
const hostsLet = new Set<string>()
let hostsTold = ''
/** Whether the address carries a source, which it then keeps in step with the source as it changes. */
let linked = false
/** The source the address carries, as `compactSource` has it: `''` for none, or none that can be read. */
let carried = ''
/** Counts the writes of the address, so that one overtaken by a newer change writes nothing. */
let linkWrites = 0
/** Whether the sample's player has been given the sample. */
let samplePlays = false
/** Whether the sample has been asked to measure itself again, and the wait for it to be still. */
let sampleAsked = false
let sampleStill: ReturnType<typeof setTimeout> | undefined
/** The sample's source as the page put it in the box, laid out; `null` before it has. */
let sampleText: string | null = null
/** Whether the box holds the sample's source as the page put it there, which a paste then replaces whole. */
const sampleUntouched = (): boolean => sampleText !== null && sourceField.value === sampleText

function setStatus(text: string, state: 'idle' | 'building' | 'ready' | 'error'): void {
  status.textContent = text
  status.dataset.state = state
}

/** A link whose source cannot be read, as a chat's one wrong character leaves it: said above the
 * box, where a person who opened it looks, and by `unread` on <html> for the visit. */
function linkUnread(unread: boolean): void {
  document.documentElement.classList.toggle('unread', unread)
  showLinkState(unread)
}

/** The words above the box, and with them the step's marker, which the stylesheet draws from their state. */
function showLinkState(show: boolean): void {
  linkState.hidden = !show
  if (show) linkState.dataset.state = 'error'
  else delete linkState.dataset.state
}

/** Where a problem is in the source, for the button that goes there: its place in the text, or none. */
function target({ path, at }: Problem): Target {
  return at === undefined ? { path } : { at }
}

/** Selects where a target is in the source, in the editor or, where it has not loaded, the textarea. */
function goTo(where: Target): boolean {
  if (editor) return editor.goTo(where)
  const range = place(sourceField.value, where)
  if (!range) return false
  sourceField.focus()
  sourceField.setSelectionRange(range.from, range.to)
  return true
}

/** The list's items, each problem's path a button that goes where it is in the source, where it is anywhere. */
function fillList(list: HTMLUListElement, items: Problem[], jump = false): void {
  list.replaceChildren(...items.map((problem) => {
    const item = document.createElement('li')
    const where = document.createElement('code')
    where.textContent = problem.path
    if (jump && place(sourceField.value, target(problem))) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'jump'
      button.title = 'Show where it is in the source'
      button.append(where)
      button.addEventListener('click', () => goTo(target(problem)))
      item.append(button, ` ${problem.message}`)
    } else {
      item.append(where, ` ${problem.message}`)
    }
    return item
  }))
}

/** The type files of the content types a source is written in, which the chat that wrote it
 * lacked; none where they cannot be fetched, and the problems are copied without them. */
async function typeFilesOf(source: unknown): Promise<TypeFile[]> {
  if (!source || typeof source !== 'object') return []
  const fetched = async (path: string): Promise<Response> => {
    const response = await fetch(`${TYPES}${path}`)
    if (!response.ok) throw new Error(`${path}: ${response.status}`)
    return response
  }
  try {
    typeIndex ??= fetched('index.json').then(async (response) => new Set((await response.json() as { types: string[] }).types))
    // The listed types are what a name is read against, as it is or as it is spoken of.
    const names = typesNamed(source, await typeIndex)
    return await Promise.all(names.map(async (type) => {
      let text = typeTexts.get(type)
      if (!text) typeTexts.set(type, text = fetched(`${type}.md`).then((response) => response.text()))
      return { type, text: await text }
    }))
  } catch {
    // Asked for again with the next problems.
    typeIndex = null
    typeTexts.clear()
    return []
  }
}

/** Lists the problems, and fetches the source's type files at once: a browser lets a page write to
 * the clipboard only within the press, so the copy button has to have them by then. */
function showProblems(problems: Problem[], source?: unknown): void {
  const show = ++shows
  shownProblems = problems
  shownTypeFiles = []
  fillList(problemsList, problems, true)
  editor?.mark(problems)
  problemsBox.hidden = problems.length === 0
  copyResult.textContent = ''
  copyTypes.hidden = true
  typeFilesArriving = problems.length && source !== undefined
    ? typeFilesOf(source).then((files) => {
        if (show !== shows) return
        shownTypeFiles = files
        typeFilesArriving = null
        const names = new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(files.map(({ type }) => type))
        copyTypes.textContent = `The copy also carries the skill’s notes on ${names}, with ${files.length === 1 ? 'its' : 'their'} fields and an example, so the chat does not have to guess.`
        copyTypes.hidden = files.length === 0
      })
    : null
}

function showNotes(notes: Problem[]): void {
  fillList(notesList, notes)
  notesBox.hidden = notes.length === 0
}

/** The step numbers, with the Files step shown or not. */
function number(withFiles: boolean): void {
  filesStep.hidden = !withFiles
  buildNumber.textContent = withFiles ? '3' : '2'
  playNumber.textContent = withFiles ? '4' : '3'
}

/** The source's files, each marked chosen or not; the step is shown only for a source that names some. */
function updateFiles(): string[] {
  const parsed = parseSource(sourceField.value)
  const paths = 'source' in parsed ? namedFiles(parsed.source) : []
  const { files, unused } = matchFiles(paths, [...chosen.values()])
  fileList.replaceChildren(...paths.map((path) => {
    const item = document.createElement('li')
    const name = document.createElement('code')
    name.textContent = path
    const file = files[path]
    item.dataset.chosen = String(Boolean(file))
    // A file taken under another name than the source's is named, so that it is seen which one it is.
    item.append(name, !file ? ' not chosen yet' : file.name === baseName(path) ? ` chosen, ${sized(file.size)}` : ` chosen: ${file.name}, ${sized(file.size)}`)
    return item
  }))
  // A chosen file that no path took is said, with why: picking it would otherwise seem to do nothing.
  const said = (files: File[], why: string): string => files.length ? `${new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(files.map((file) => file.name))} ${files.length === 1 ? 'is' : 'are'} not used: ${why}` : ''
  const fits = (file: File): boolean => paths.some((path) => kindOf(path) === kindOf(file.name))
  filesNote.textContent = [
    said(unused.filter(fits), 'with more than one file of that kind, each has to be called as the source calls it.'),
    said(unused.filter((file) => !fits(file)), 'the source names no file of that kind.')
  ].filter(Boolean).join(' ')
  filesNote.hidden = !unused.length
  number(paths.length > 0)
  return paths
}

/** What the build says beyond its notes: interface texts it could not translate. */
function translationNotes(language: string, translations: Awaited<ReturnType<typeof buildPackage>>['translations']): Problem[] {
  if (/^en(?:-|$)/i.test(language)) return []
  const notes: Problem[] = []
  for (const { library, translation, strings, english } of translations) {
    if (!translation) notes.push({ path: library, message: `has no translation for ${language}: its ${strings} interface texts are English.` })
    else if (english.length) notes.push({ path: library, message: `${english.length} of ${strings} interface texts are as in English, untranslated or the same word: ${english.map(({ field }) => field).join(', ')}.` })
  }
  return notes
}

/** Builds the source and plays it. `pressed`: by the person's press on Build, not by a link's visit. */
async function build(pressed = false): Promise<void> {
  const run = ++builds
  // A press takes up only what the run before it told and left on the page.
  const told = hostsTold
  hostsTold = ''
  // A build this one overtakes left the button off and will not turn it on again: a run that ends early must not leave it so.
  buildButton.disabled = false
  showProblems([])
  showNotes([])
  // No source is not a source with a problem: there is nothing for a chat to fix, so nothing to copy.
  if (!sourceField.value.trim()) {
    setStatus('There is no source to build yet: paste the one your chat wrote, or open it from a file.', 'idle')
    return
  }
  const parsed = parseSource(sourceField.value)
  if ('problem' in parsed) {
    setStatus('The source cannot be read.', 'error')
    showProblems([parsed.problem])
    return
  }
  // A build asks YouTube or Vimeo whether a video is there, and the player plays one from its host: not before
  // the person, told what the host learns, presses Build, or chose on the play page to always load that host.
  const kept = keptHosts() ?? []
  const named = videoHosts(parsed.source, frameRead)
  const keptHere = named.filter((host) => kept.includes(host))
  const hosts = named.filter((host) => !hostsLet.has(host) && !kept.includes(host))
  if (hosts.length) {
    const said = beforeHosts(hosts)
    if (!pressed || told !== said.named) {
      hostsTold = said.named
      setStatus(`${said.heading}. ${said.learns} Nothing is asked of ${hosts.length > 1 ? 'them' : 'it'} yet: press Build to go on.`, 'idle')
      return
    }
    for (const host of hosts) hostsLet.add(host)
  }
  const { files } = matchFiles(updateFiles(), [...chosen.values()])
  setStatus('Building…', 'building')
  buildButton.disabled = true
  try {
    opened ??= openPack(installPack)
    const libraries = await opened
    const result = await buildPackage(parsed.source, { libraries, files })
    if (run !== builds) return
    const title = String(result.manifest.title ?? '')
    const name = packageName(title)
    if (packageUrl) URL.revokeObjectURL(packageUrl)
    packageUrl = URL.createObjectURL(result.blob)
    download.href = packageUrl
    download.download = name
    download.textContent = `Download ${name}`
    // The source as the build took it, naming what it was built with, under the package's name:
    // the file the command line writes beside a package, and the one "Or open a file" takes.
    const sourceName = name.replace(/\.h5p$/, '.source.json')
    if (sourceUrl) URL.revokeObjectURL(sourceUrl)
    sourceUrl = URL.createObjectURL(new Blob([`${JSON.stringify(result.source, null, 2)}\n`], { type: 'application/json' }))
    downloadSource.href = sourceUrl
    downloadSource.download = sourceName
    downloadSource.textContent = `Download ${sourceName}`
    // The same package without its libraries, for a site that has them: offered where it was made.
    const bare = await withoutLibraries(result.blob).catch(() => null)
    if (run !== builds) return
    if (bareUrl) URL.revokeObjectURL(bareUrl)
    bareUrl = bare && URL.createObjectURL(bare)
    downloadBare.hidden = !bare
    if (bare && bareUrl) {
      downloadBare.href = bareUrl
      downloadBare.download = bareName(name)
      downloadBare.textContent = `Without libraries, ${sized(bare.size)}`
    }
    const keptNote = keptHere.length ? [{ path: beforeHosts(keptHere).named, message: `${keptHere.length > 1 ? 'load' : 'loads'} without asking in this browser, as you chose on the play page. “Ask me again” under an activity there changes that.` }] : []
    showNotes([...result.notes, ...translationNotes(String(result.manifest.language ?? ''), result.translations), ...keptNote])
    const media = result.media.length ? `, ${result.media.length} media file${result.media.length === 1 ? '' : 's'}` : ''
    setStatus(`Built “${title}”: ${String(result.manifest.mainLibrary)}, ${result.libraries.length} libraries${media}, ${sized(result.blob.size)}. Starting it below…`, 'building')
    playStep.hidden = false
    player.file = new File([result.blob], name, { type: 'application/zip' })
  } catch (error) {
    if (run !== builds) return
    if (error instanceof SourceError) {
      const problems = (error as SourceError & { problems: Problem[] }).problems
      setStatus(`The source has ${problems.length} problem${problems.length === 1 ? '' : 's'}; nothing was built.`, 'error')
      showProblems(problems, parsed.source)
    } else {
      setStatus(`The build failed: ${error instanceof Error ? error.message : error}`, 'error')
      // A pack that could not open is opened again at the next build.
      opened = null
    }
  } finally {
    if (run === builds) buildButton.disabled = false
  }
}

player.addEventListener('ready', () => {
  if (status.dataset.state !== 'building') return
  setStatus(status.textContent!.replace(/ Starting it below…$/, ' It plays below.'), 'ready')
})
player.addEventListener('error', (event) => {
  const { message } = (event as unknown as CustomEvent<{ message: string }>).detail
  if (player.state === 'ready') return // the content runs on; the frame logs it
  setStatus(`It was built, but does not play: ${message}`, 'error')
})

/** Says where the source stops being JSON as it is typed: state `error`, `ok` for JSON, none for
 * no text, which the step's marker is drawn from. */
function checkSource(): void {
  const text = sourceField.value
  // A source came after a link that could not be read, from a file or a paste: the ways to bring one go.
  if (!linkState.hidden && compactSource(text)) showLinkState(false)
  const problem = jsonProblem(text)
  sourceState.dataset.state = problem ? 'error' : text.trim() ? 'ok' : ''
  if (!problem) {
    sourceState.replaceChildren()
    return
  }
  const nodes: (string | HTMLElement)[] = [`Not valid JSON ${problem.message}`]
  if (problem.at !== undefined) {
    const at = problem.at
    const show = document.createElement('button')
    show.type = 'button'
    show.className = 'link-button'
    show.textContent = 'Show where'
    show.addEventListener('click', () => goTo({ at }))
    nodes.push(' ', show)
  }
  sourceState.replaceChildren(...nodes)
}

/** An address that carries a source carries this one, once it is JSON and another source, not
 * another layout: replaced in the history, not added, and not read again. */
async function followInAddress(): Promise<void> {
  if (!linked) return
  const write = ++linkWrites
  const now = compactSource(sourceField.value)
  if (now === null || now === carried) return
  const fragment = await fragmentFromSource(now)
  if (write !== linkWrites) return
  try {
    const url = new URL(location.href)
    url.hash = fragment
    history.replaceState(history.state, '', url)
    carried = now
  } catch {
    // Safari allows a hundred of these in thirty seconds: the next change to the source writes it.
  }
}

let typing: ReturnType<typeof setTimeout> | undefined
let following: ReturnType<typeof setTimeout> | undefined
/** The address follows the source once its changes pause, which spares the browser a write for each key. */
function followLater(): void {
  clearTimeout(following)
  following = setTimeout(() => void followInAddress(), 600)
}
/** The source changed, by typing or by the editor: what it says is looked at once the typing pauses. */
function sourceChanged(): void {
  clearTimeout(typing)
  typing = setTimeout(() => {
    checkSource()
    updateFiles()
  }, 300)
  followLater()
}
sourceField.addEventListener('input', sourceChanged)

/** The source replaced, as by a file or a link: laid out, in the editor if it is there, and always in the textarea. */
function setSource(text: string): void {
  const arrived = formatSource(text) ?? text
  sourceField.value = arrived
  editor?.set(arrived)
  checkSource()
  updateFiles()
  followLater()
}

// Where the editor has not loaded, a source pasted whole is laid out here, as the editor does it,
// and a paste over the sample as the page put it, or of a whole source, replaces the box's text.
sourceField.addEventListener('paste', (event) => {
  const text = event.clipboardData?.getData('text/plain')
  if (!text) return
  const replaced = sampleUntouched() || wholeSource(text)
  if (!replaced && (sourceField.selectionStart !== 0 || sourceField.selectionEnd !== sourceField.value.length)) return
  const insert = formatSource(text) ?? (replaced ? text : null)
  if (insert === null) return
  event.preventDefault()
  sourceField.value = insert
  sourceField.setSelectionRange(0, 0)
  sourceChanged()
})

sourceFile.addEventListener('change', async () => {
  const file = sourceFile.files?.[0]
  if (!file) return
  setSource(await file.text())
})
// The same file field, from the words above the box on a link that could not be read.
openSource.addEventListener('click', () => sourceFile.click())

// The label is for the textarea, which the editor hides: a click on it goes to the editor.
sourceLabel.addEventListener('click', () => editor?.focus())

filesInput.addEventListener('change', () => {
  const picked = [...(filesInput.files ?? [])]
  // The last file picked for the one path of its kind is its file, whatever each is called: those
  // picked for it before go, as a second choice replaces the first where the names are the source's.
  const paths = updateFiles()
  const named = new Set(paths.map(baseName))
  for (const file of picked) {
    const same = paths.filter((path) => kindOf(path) === kindOf(file.name))
    const only = same.length === 1 && !named.has(file.name) ? baseName(same[0]!) : null
    for (const name of [...chosen.keys()]) if (kindOf(name) === kindOf(file.name) && (!named.has(name) || name === only)) chosen.delete(name)
  }
  for (const file of picked) chosen.set(file.name, file)
  filesInput.value = ''
  updateFiles()
})

buildButton.addEventListener('click', () => void build(true))

copyProblems.addEventListener('click', async () => {
  try {
    // Only where the button is pressed before the type files are here, which takes a moment.
    while (typeFilesArriving) await typeFilesArriving
    await navigator.clipboard.writeText(forTheChat(shownProblems, shownTypeFiles))
    copyResult.textContent = 'Copied.'
  } catch {
    copyResult.textContent = 'The browser did not allow copying; select the list and copy it.'
  }
})

/** The sample plays for a visitor who came with no source; a link's visit does not fetch it. */
function playSample(play: boolean): void {
  if (!sample || !sampleFigure || play === samplePlays) return
  samplePlays = play
  clearTimeout(sampleStill)
  sampleAsked = false
  delete sampleFigure.dataset.settled
  if (play) {
    noteSample('The sample is loading…', true)
    sample.src = SAMPLE
  } else {
    sample.removeAttribute('src')
    noteSample('')
  }
}

/** The note in the sample's place, while it loads, with a turning ring, or where it cannot play. */
function noteSample(text: string, loading = false): void {
  if (!sampleNote) return
  sampleNote.textContent = text
  sampleNote.toggleAttribute('data-loading', loading)
}

/** Once the sample is still, one window `resize` makes it measure again: a branching scenario draws
 * its start screen after the player measured, and its frame stays some 45px too tall. */
function sampleMoved(): void {
  if (sampleAsked || !samplePlays || !sampleFigure) return
  clearTimeout(sampleStill)
  sampleStill = setTimeout(() => {
    sampleAsked = true
    window.dispatchEvent(new Event('resize'))
    // Its answer comes within a frame or two; with none, it had measured right.
    sampleStill = setTimeout(() => { sampleFigure.dataset.settled = '' }, 100)
    // The start screen takes some 300ms to draw in after the player's last measure: a margin on that.
  }, 600)
}
sample?.addEventListener('resize', sampleMoved)
sample?.addEventListener('ready', () => {
  noteSample('')
  sampleMoved()
})
sample?.addEventListener('error', (event) => {
  if (sample.state === 'ready') return // the content runs on; the frame logs it
  const { message } = (event as unknown as CustomEvent<{ message: string }>).detail
  noteSample(`The sample does not play here: ${message}`)
})

async function fetchSampleSource(): Promise<string> {
  const response = await fetch(SAMPLE_SOURCE)
  if (!response.ok) throw new Error(String(response.status))
  return response.text()
}

/** The sample's source in the box, as the page puts it there: a paste replaces it whole until it is changed. */
function putSample(text: string): void {
  setSource(text)
  sampleText = sourceField.value
}

/** A visitor with no source finds the sample's in the box, to build, change or paste over; never
 * over a source that came meanwhile, and where it cannot be fetched the box stays empty. */
async function prefillSample(): Promise<void> {
  try {
    const text = await fetchSampleSource()
    if (linked || sourceField.value.trim()) return
    putSample(text)
  } catch {
    // The box stays empty.
  }
}

// The sample's source again, for a visitor who changed or replaced it.
sampleSource.addEventListener('click', async () => {
  sampleSourceResult.textContent = ''
  try {
    putSample(await fetchSampleSource())
    sampleSourceResult.textContent = 'It is in the box above: change it if you like, then Build.'
  } catch {
    sampleSourceResult.textContent = 'It could not be fetched; load the page again.'
  }
})

/** A link's source is built at once, unless it names files, which only the person can choose. */
async function fromLink(): Promise<void> {
  // A link of this kind is kept in step with the source from here on, whether or not it can be read.
  linked = linksSource(location.hash)
  // Which visitor the page speaks to, as the page's first script set it before it painted.
  document.documentElement.classList.toggle('linked', linked)
  playSample(!linked)
  carried = ''
  let text: string | null
  try {
    text = await sourceFromFragment(location.hash)
  } catch (error) {
    // Why it cannot be read is for whoever looks into it; the person is told what to do.
    console.warn(error instanceof Error ? error.message : String(error))
    linkUnread(true)
    return
  }
  linkUnread(false)
  if (text === null) return
  carried = compactSource(text) ?? ''
  setSource(text)
  const paths = updateFiles()
  if (paths.length) setStatus('The source names files: choose them, then Build.', 'idle')
  else await build()
}

updateFiles()
void fromLink()
// Once, as the page opens: `fromLink` has said by now whether the address carries a source.
if (!linked) void prefillSample()
window.addEventListener('hashchange', () => void fromLink())

// The editor is loaded apart: where it cannot be, the textarea is the source, as it was.
import('./editor').then(({ mountEditor }) => {
  editor = mountEditor(sourceField, sourceChanged, sampleUntouched)
}).catch((error: unknown) => {
  console.warn('The source editor did not load; the source stays a plain text field.', error)
})
