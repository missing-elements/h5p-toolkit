import { execFile } from 'node:child_process'
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { PARSED_MAX_SIZE } from '@missing-elements/h5p-offline-player/plan'
import { BlobReader, BlobWriter, TextReader, TextWriter, Uint8ArrayReader, Uint8ArrayWriter, ZipReader, ZipWriter, type FileEntry } from '@zip.js/zip.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildPackage, coreApiLine, openPack, readPackage } from '../lib/author.mjs'
import { packageFiles, readPackage as readInPage } from '../lib/browser.mjs'
import { mp4, png } from './helpers/media'

// The skill's type files, whose examples a read is held to (#236).
const types = resolve(import.meta.dirname, '../../../skills/h5p-author/references/types')
const bin = resolve(import.meta.dirname, '../bin/h5p-author.mjs')
const exec = promisify(execFile)
const META = { title: 'Example', language: 'en', license: 'CC BY', authors: [{ name: 'Ann Author', role: 'Author' }] }
const files = (await readdir(types)).filter((name) => name.endsWith('.md')).sort()
let dir: string
let count = 0

beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'h5p-author-read-')) })
afterAll(async () => { await rm(dir, { recursive: true, force: true }) })

/** A new folder of the test's own. */
async function folder() {
  const path = join(dir, String(++count))
  await mkdir(path)
  return path
}

/** The source a type file gives as its example, the metadata every source carries added. */
async function exampleOf(file: string) {
  const block = /## Example\s+```json\n([\s\S]*?)\n```/.exec(await readFile(join(types, file), 'utf8'))
  if (!block) throw new Error(`${file} has no example`)
  return { ...META, ...JSON.parse(block[1]) }
}

/** Every file a source names, by its `path`. */
function paths(value: unknown, found: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((item) => paths(item, found))
  else if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>
    if (typeof object.path === 'string') found.push(object.path)
    Object.values(object).forEach((item) => paths(item, found))
  }
  return found
}

/** A second of silence as MPEG-1 Layer III, 128 kbit/s at 44.1 kHz. */
function mp3() {
  const frame = Buffer.alloc(417)
  frame.set([0xff, 0xfb, 0x90, 0x64])
  return Buffer.concat(Array.from({ length: 38 }, () => frame))
}

/** A file for each name an example gives, by its type. */
function sample(name: string) {
  const extension = name.split('.').pop()
  if (extension === 'png') return png(480, 270)
  if (extension === 'mp4') return mp4(true, { seconds: 60, tracks: [['vide', 'avc1'], ['soun', 'mp4a']] })
  if (extension === 'mp3') return mp3()
  if (extension === 'vtt') return Buffer.from('WEBVTT\n\n00:00.000 --> 00:02.000\nA river.\n')
  throw new Error(`No sample for ${name}`)
}

/** Content but for each part's id, which a build gives anew. */
function withoutIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutIds)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'subContentId').map(([key, each]) => [key, withoutIds(each)]))
  return value
}

/** Each part's id, by its path. */
function partIds(value: unknown, path = 'params', found: Record<string, unknown> = {}): Record<string, unknown> {
  if (Array.isArray(value)) value.forEach((each, i) => partIds(each, `${path}[${i}]`, found))
  else if (value && typeof value === 'object') {
    for (const [key, each] of Object.entries(value)) {
      if (key === 'subContentId') found[path] = each
      else partIds(each, `${path}.${key}`, found)
    }
  }
  return found
}

/** A package's `h5p.json` and content, as a build wrote them. */
async function opened(path: string) {
  const reader = new ZipReader(new BlobReader(new Blob([await readFile(path)])))
  try {
    const entries = new Map((await reader.getEntries()).map((entry) => [entry.filename, entry as FileEntry]))
    const json = async (name: string) => JSON.parse(await entries.get(name)!.getData(new TextWriter()))
    return { manifest: await json('h5p.json'), content: await json('content/content.json') }
  } finally {
    await reader.close()
  }
}

/** The bytes of a package's entry. */
async function entryOf(path: string, name: string) {
  const reader = new ZipReader(new BlobReader(new Blob([await readFile(path)])))
  try {
    const entry = (await reader.getEntries()).find((each) => each.filename === name) as FileEntry | undefined
    return entry && await entry.getData(new Uint8ArrayWriter())
  } finally {
    await reader.close()
  }
}

/**
 * A package as another tool exports it: its `h5p.json`, its content and its media, and no library,
 * as h5p.com exports one without them.
 */
async function exported(path: string, manifest: unknown, content: unknown, media: Record<string, Uint8Array> = {}) {
  const writer = new ZipWriter(new BlobWriter())
  await writer.add('h5p.json', new TextReader(JSON.stringify(manifest)))
  await writer.add('content/content.json', new TextReader(JSON.stringify(content)))
  for (const [name, bytes] of Object.entries(media)) await writer.add(`content/${name}`, new Uint8ArrayReader(bytes))
  await writeFile(path, new Uint8Array(await (await writer.close()).arrayBuffer()))
}

const exists = (path: string) => lstat(path).then(() => true, () => false)

describe.concurrent('every type file', () => {
  it.each(files)('%s: its example, built, read and built again, is the same content, its parts\' ids too (#378)', async (file) => {
    const source = await exampleOf(file)
    const at = await folder()
    for (const path of paths(source.params)) if (!/^https?:/.test(path)) await writeFile(join(at, path), sample(path))
    const first = await buildPackage(source, join(at, 'example.h5p'), { base: at })
    const read = await readPackage(join(at, 'example.h5p'), join(at, 'read'))
    expect(read.notes).toEqual([])
    expect(read.output).toBe(join(at, 'read', 'example.source.json'))
    expect(JSON.parse(await readFile(read.output, 'utf8'))).toEqual(read.source)
    const { type, title, language, license, authors } = read.source
    expect({ type, title, language, license, authors }).toEqual({ type: first.manifest.mainLibrary, ...META })
    // Each file as the package holds it, at the path the source names it by.
    for (const path of read.files) expect(new Uint8Array(await readFile(join(at, 'read', path))), path).toEqual(await entryOf(join(at, 'example.h5p'), `content/${path}`))
    const again = await buildPackage(read.source, undefined, { base: join(at, 'read'), check: true })
    expect(withoutIds(again.content)).toEqual(withoutIds(first.content))
    // Interactive Video's summary task as the editor starts it is left out of a source, and holds no question.
    const kept = (content: unknown) => Object.fromEntries(Object.entries(partIds(content)).filter(([path]) => !path.endsWith('.summary.task')))
    expect(kept(again.content)).toEqual(kept(first.content))
  })
})

describe('a package read back', () => {
  /**
   * A Question Set as an editor or another tool exports it, without libraries: no author, its own metadata language, comments
   * and a change log, a part with its own licence and authors, an unknown field, an empty tip and copyright, an untitled part.
   */
  async function elsewhere(at: string) {
    const built = join(at, 'built.h5p')
    await writeFile(join(at, 'river.png'), png(320, 180))
    await buildPackage({
      ...META,
      type: 'H5P.QuestionSet',
      params: {
        questions: [
          { library: 'H5P.MultiChoice', params: { question: 'Which river is the longest in Europe?', media: { type: { library: 'H5P.Image', params: { file: { path: 'river.png' }, alt: 'A river' } } }, answers: [{ text: 'Volga', correct: true }, { text: 'Danube' }] } },
          { library: 'H5P.TrueFalse', params: { question: 'The Rhine flows into the North Sea.' } }
        ]
      }
    }, built, { base: at })
    const { manifest, content } = await opened(built)
    const { authors, ...rest } = manifest
    const saved = { ...rest, language: 'und', defaultLanguage: 'en', authorComments: 'Check the dates with Ann.', changes: [{ date: '01-11-26 10:00:00', author: 'Ann', log: 'First draft' }] }
    const [choice, statement] = content.questions
    choice.metadata = { ...choice.metadata, license: 'CC BY-SA', licenseVersion: '4.0', authors: [{ name: 'Bo Brown', role: 'Author' }], title: 'Untitled Multiple Choice' }
    choice.params.oldField = true
    choice.params.answers[1].tipsAndFeedback = { ...choice.params.answers[1].tipsAndFeedback, tip: '' }
    choice.params.media.type.params.file.copyright = { license: 'U', author: '', title: '', year: '', source: '', version: '' }
    delete statement.metadata.title
    const image = choice.params.media.type.params.file.path
    const bytes = new Uint8Array(png(320, 180))
    const output = join(at, 'elsewhere.h5p')
    await exported(output, saved, content, { [image]: bytes })
    return { output, image }
  }

  it('keeps a Drag and Drop\'s task and zones as the editor saved them over a picture of another shape (#297)', async () => {
    const at = await folder()
    await writeFile(join(at, 'house.png'), png(800, 600))
    const built = join(at, 'built.h5p')
    await buildPackage({
      ...META,
      type: 'H5P.DragQuestion',
      params: {
        question: {
          settings: { background: { path: 'house.png' } },
          task: {
            elements: [{ type: { library: 'H5P.AdvancedText', params: { text: '<p>Roof</p>' } }, dropZones: ['0'] }],
            dropZones: [{ label: 'Roof', correctElements: ['0'], x: 30, y: 20, width: 10, height: 4 }]
          }
        }
      }
    }, built, { base: at })
    // As the editor saves it: the task left at 620 by 310 over a 4:3 picture, the zone opaque.
    const { manifest, content } = await opened(built)
    content.question.settings.size = { width: 620, height: 310 }
    content.question.task.dropZones[0].backgroundOpacity = 100
    const output = join(at, 'editor.h5p')
    await exported(output, manifest, content, { [content.question.settings.background.path]: new Uint8Array(png(800, 600)) })
    const read = await readPackage(output, join(at, 'read'))
    expect(read.notes).toEqual([])
    const again = await buildPackage(read.source, undefined, { base: join(at, 'read'), check: true })
    type Box = { x: number, y: number, width: number, height: number, backgroundOpacity?: number }
    const { question } = again.content as { question: { settings: { size: unknown }, task: { elements: Box[], dropZones: Box[] } } }
    expect(question.settings.size).toEqual({ width: 620, height: 310 })
    expect(question.task.dropZones[0].backgroundOpacity).toBe(100)
    // Every box where and as large as the editor saved it.
    const geometry = ({ x, y, width, height }: Box) => ({ x, y, width, height })
    expect(question.task.dropZones.map(geometry)).toEqual(content.question.task.dropZones.map(geometry))
    expect(question.task.elements.map(geometry)).toEqual(content.question.task.elements.map(geometry))
    expect(again.notes.map(({ path }) => path)).toContain('params.question.settings.size')
  })

  describe('an Interactive Video\'s submit screen', () => {
    const question = { duration: { from: 1, to: 3 }, action: { library: 'H5P.TrueFalse', params: { question: 'Rivers flow uphill.', correct: 'false' } } }
    const text = { duration: { from: 1, to: 3 }, action: { library: 'H5P.Text', params: { text: 'Look' } } }
    /** A package built from a 30 s video holding `interactions`, its screens then stored as `screens` says. */
    async function stored(interactions: unknown[], screens?: (built: any[]) => unknown, language = 'en') {
      const at = await folder()
      await writeFile(join(at, 'river.mp4'), mp4(true, { seconds: 30, tracks: [['vide', 'avc1'], ['soun', 'mp4a']] }))
      const built = join(at, 'built.h5p')
      await buildPackage({ ...META, language, type: 'H5P.InteractiveVideo', params: { interactiveVideo: { video: { files: [{ path: 'river.mp4' }] }, assets: { interactions } } } }, built, { base: at })
      if (!screens) return { at, output: built }
      const { manifest, content } = await opened(built)
      content.interactiveVideo.assets.endscreens = screens(content.interactiveVideo.assets.endscreens)
      const output = join(at, 'changed.h5p')
      const path = content.interactiveVideo.video.files[0].path
      await exported(output, manifest, content, { [path]: new Uint8Array(await readFile(join(at, 'river.mp4'))) })
      return { at, output }
    }
    const roundTrip = async ({ at, output }: { at: string, output: string }) => {
      const read = await readPackage(output, join(at, 'read'))
      const again = await buildPackage(read.source, undefined, { base: join(at, 'read'), check: true })
      return { notes: read.notes, written: (read.source.params as any).interactiveVideo.assets.endscreens, rebuilt: (again.content as any).interactiveVideo.assets.endscreens }
    }

    it('leaves the build\'s own out, so a build puts it at the end of whatever video the source names', async () => {
      expect(await roundTrip(await stored([question]))).toEqual({ notes: [], written: undefined, rebuilt: [{ time: 86400, label: 'Submit screen' }] })
      expect(await roundTrip(await stored([question], undefined, 'de'))).toEqual({ notes: [], written: undefined, rebuilt: [{ time: 86400, label: 'Einsendebildschirm' }] })
      // Past the end under a word of its own, it is the package's.
      const named = await roundTrip(await stored([question], () => [{ time: 86400, label: 'Done' }]))
      expect(named).toEqual({ notes: [], written: [{ time: 86400, label: 'Done' }], rebuilt: [{ time: 86400, label: 'Done' }] })
    })

    it('writes one a build would not make as the package has it', async () => {
      const mid = await roundTrip(await stored([question], () => [{ time: 12, label: '0:12 Submit screen' }]))
      expect(mid).toEqual({ notes: [], written: [{ time: 12, label: '0:12 Submit screen' }], rebuilt: [{ time: 12, label: '0:12 Submit screen' }] })
      // As H5P's editor saves one at the end of a 30 s video.
      const end = await roundTrip(await stored([question], () => [{ time: 30, label: '0:30 Submit screen' }]))
      expect(end).toEqual({ notes: [], written: [{ time: 30, label: '0:30 Submit screen' }], rebuilt: [{ time: 30, label: '0:30 Submit screen' }] })
      const two = await roundTrip(await stored([question], () => [{ time: 12, label: '0:12 Submit screen' }, { time: 30, label: '0:30 Submit screen' }]))
      expect(two.written).toEqual([{ time: 12, label: '0:12 Submit screen' }, { time: 30, label: '0:30 Submit screen' }])
      expect(two.rebuilt).toEqual(two.written)
    })

    it('keeps none as none, and says the video then sends no score where it has a question', async () => {
      // As earlier builds wrote it, and as the editor saves it once an author removes its screen.
      const none = await roundTrip(await stored([question], () => []))
      expect(none.written).toEqual([])
      expect(none.rebuilt).toEqual([])
      expect(none.notes).toEqual([{ path: 'params.interactiveVideo.assets.endscreens', message: expect.stringContaining('the video sends no score') }])
      // With nothing scored there is no screen to miss.
      expect(await roundTrip(await stored([text], () => []))).toEqual({ notes: [], written: [], rebuilt: [] })
    })
  })

  it('from another tool: its own fields and what a build fills in left out, and what a source cannot hold said', async () => {
    const at = await folder()
    const { output, image } = await elsewhere(at)
    const read = await readPackage(output, join(at, 'read'))
    expect(read.source).toMatchObject({ type: 'H5P.QuestionSet', title: 'Example', language: 'en', license: 'CC BY', authors: [{ name: 'Unknown', role: 'Author' }] })
    expect(withoutIds(read.source.params)).toEqual({
      questions: [
        {
          library: 'H5P.MultiChoice',
          params: { question: 'Which river is the longest in Europe?', media: { type: { library: 'H5P.Image', params: { file: { path: image }, alt: 'A river' } } }, answers: [{ text: 'Volga', correct: true }, { text: 'Danube' }] },
          metadata: { title: 'Untitled Multiple Choice' }
        },
        { library: 'H5P.TrueFalse', params: { question: 'The Rhine flows into the North Sea.' } }
      ]
    })
    expect(read.notes.map(({ path }) => path)).toEqual(['language', 'params.questions[0].params.oldField', 'authors', 'params.questions[0].metadata'])
    // The author's comments and the change log are the source's now (#302).
    expect(read.source).toMatchObject({ authorComments: 'Check the dates with Ann.', changes: [{ date: '01-11-26 10:00:00', author: 'Ann', log: 'First draft' }] })
    expect(read.notes.find(({ path }) => path === 'authors')?.message).toBe('are not in h5p.json: written as "Unknown", since a source names one')
    expect(read.notes.find(({ path }) => path === 'params.questions[0].metadata')?.message).toMatch(/licence, authors or more of their own.*a build gives a part the licence "U"/)
    expect(read.files).toEqual([image])
    expect(await exists(join(at, 'read', image))).toBe(true)
    const again = await buildPackage(read.source, undefined, { base: join(at, 'read'), check: true })
    expect(again.notes).toEqual([])
  })

  it('moves content made for an earlier minor to the pack\'s, its parts too, by the libraries\' own steps, and says so', async () => {
    const at = await folder()
    const { output, image } = await elsewhere(at)
    const now = await readPackage(output, join(at, 'now'))
    const { manifest, content } = await opened(output)
    const main = manifest.preloadedDependencies.find((each: { machineName: string }) => each.machineName === 'H5P.QuestionSet')
    const [major, minor] = [Number(main.majorVersion), Number(main.minorVersion)]
    main.minorVersion = String(minor - 1)
    const part = content.questions[0]
    const [name, version] = part.library.split(' ')
    const [partMajor, partMinor] = version.split('.').map(Number)
    part.library = `${name} ${partMajor}.${partMinor - 1}`
    const older = join(at, 'older.h5p')
    await exported(older, manifest, content, { [image]: (await entryOf(output, `content/${image}`))! })
    const read = await readPackage(older, join(at, 'read'))
    expect(read.source).toEqual(now.source)
    // The first says the core a build of the source asks of a site: the package's own may be older.
    const need = coreApiLine((await buildPackage(read.source, undefined, { base: join(at, 'read'), check: true })).coreApi).slice('Needs '.length, -1)
    expect(need).toMatch(/^H5P core 1\.\d+ or newer on a site it is uploaded to.*\. An older site refuses it$/)
    expect(read.notes).toEqual([
      { path: 'type', message: `is built with the pack's versions of its libraries, newer than the package's: the site the package came from may not take that build, which needs ${need}` },
      { path: 'type', message: `was made for H5P.QuestionSet ${major}.${minor - 1}: moved to ${major}.${minor}, the pack's, by the library's own upgrade, as an H5P site moves it` },
      { path: 'params.questions[0]', message: `was made for ${name} ${partMajor}.${partMinor - 1}: moved to ${partMajor}.${partMinor}, the pack's, by the library's own upgrade, as an H5P site moves it` },
      ...now.notes
    ])
    const pack = await openPack()
    try {
      expect(await readInPage(new File([await readFile(older)], 'older.h5p'), { libraries: pack })).toEqual({ source: read.source, files: read.files, notes: read.notes })
    } finally {
      await pack.close()
    }
    // None moves content back from a later minor.
    main.minorVersion = String(minor + 1)
    const later = join(at, 'later.h5p')
    await exported(later, manifest, content)
    await expect(readPackage(later, join(at, 'later'))).rejects.toThrow(`H5P.QuestionSet ${major}.${minor + 1}, where the pack has ${major}.${minor}. A read moves content made for an earlier minor to the pack's`)
    expect(await exists(join(at, 'later'))).toBe(false)
  })

  it('runs what a step changes: Image Hotspots 1.10\'s colour is 1.11\'s globalColor (#392)', async () => {
    const source = await exampleOf('H5P.ImageHotspots.md')
    const at = await folder()
    for (const path of paths(source.params)) await writeFile(join(at, path), sample(path))
    await buildPackage({ ...source, params: { ...source.params, globalColor: '#123456' } }, join(at, 'hotspots.h5p'), { base: at })
    const { manifest, content } = await opened(join(at, 'hotspots.h5p'))
    manifest.preloadedDependencies.find((each: { machineName: string }) => each.machineName === 'H5P.ImageHotspots').minorVersion = 10
    const { globalColor, ...rest } = content
    expect(globalColor).toBe('#123456')
    const media = Object.fromEntries(await Promise.all(paths(content).map(async (path) => [path, (await entryOf(join(at, 'hotspots.h5p'), `content/${path}`))!])))
    await exported(join(at, 'older.h5p'), manifest, { ...rest, color: '#123456' }, media)
    const read = await readPackage(join(at, 'older.h5p'), join(at, 'read'))
    expect(read.source.params?.globalColor).toBe('#123456')
    expect(read.source.params).not.toHaveProperty('color')
    // What a build of the source asks of a site, and the move.
    expect(read.notes.map(({ path }) => path)).toEqual(['type', 'type'])
  })

  it('stops a step that a package\'s content makes loop for good, and refuses the package', async () => {
    const at = await folder()
    // Memory Game's step to 1.1 loops to `cards.length`: an object with a length stands in for the array.
    const manifest = { title: 'Pairs', language: 'en', mainLibrary: 'H5P.MemoryGame', embedTypes: ['iframe'], license: 'U', preloadedDependencies: [{ machineName: 'H5P.MemoryGame', majorVersion: 1, minorVersion: 0 }] }
    await exported(join(at, 'endless.h5p'), manifest, { cards: { length: 1e12 } })
    await expect(readPackage(join(at, 'endless.h5p'), join(at, 'read'))).rejects.toThrow(/^H5P\.MemoryGame 1\.0 cannot be moved to H5P\.MemoryGame 1\.\d+: the library's step to 1\.1 failed: Script execution timed out after 1000ms$/)
    expect(await exists(join(at, 'read'))).toBe(false)
  })

  it('in a page: the source, files and notes Node\'s read gives, with the files taken out by their names', async () => {
    const at = await folder()
    const { output, image } = await elsewhere(at)
    const read = await readPackage(output, join(at, 'read'))
    const file = new File([await readFile(output)], 'elsewhere.h5p')
    const pack = await openPack()
    try {
      const inPage = await readInPage(file, { libraries: pack })
      expect(inPage).toEqual({ source: read.source, files: read.files, notes: read.notes })
      expect(inPage.files).toEqual([image])
      // Its media, as a build of the source is given them; one the package lacks is left out.
      const taken = await packageFiles(file, [...inPage.files, 'images/none.png'])
      expect([...taken.keys()]).toEqual([image])
      expect(taken.get(image)!.name).toBe(image.slice(image.lastIndexOf('/') + 1))
      expect(new Uint8Array(await taken.get(image)!.arrayBuffer())).toEqual(await entryOf(output, `content/${image}`))
      // A refusal names the file, as Node's names its path.
      await expect(readInPage(new File(['no zip'], 'notes.h5p'), { libraries: pack })).rejects.toThrow('notes.h5p is not a zip, as a .h5p is')
      await expect(readInPage(new Blob(['no zip']), { libraries: pack })).rejects.toThrow('The package is not a zip, as a .h5p is')
    } finally {
      await pack.close()
    }
  })

  it('never writes over a file, and writes nothing where a name is taken', async () => {
    const at = await folder()
    const { output, image } = await elsewhere(at)
    await mkdir(join(at, 'read'))
    await writeFile(join(at, 'read', 'elsewhere.source.json'), 'mine')
    await expect(readPackage(output, join(at, 'read'))).rejects.toThrow(/exists, and a read never writes over a file/)
    expect(await readFile(join(at, 'read', 'elsewhere.source.json'), 'utf8')).toBe('mine')
    expect(await exists(join(at, 'read', image))).toBe(false)
  })

  it('writes only inside its folder, and only where it may', async () => {
    const at = await folder()
    const { output, image } = await elsewhere(at)
    const { manifest, content } = await opened(output)
    content.questions[0].params.media.type.params.file.path = '../../outside.png'
    const hostile = join(at, 'hostile.h5p')
    await exported(hostile, manifest, content)
    const read = await readPackage(hostile, join(at, 'read'))
    expect(read.notes).toContainEqual({ path: 'params', message: 'names the file "../../outside.png", which is no path a read writes a file at: left out of the source' })
    // Nor does the source name it, for a build to read it from there.
    expect(paths(read.source.params)).toEqual([])
    expect(paths(JSON.parse(await readFile(read.output, 'utf8')).params)).toEqual([])
    expect(read.files).toEqual([])
    expect(await exists(join(at, 'outside.png'))).toBe(false)
    // A link in the folder that the package's names lead through stops the read before anything is made.
    const outside = await folder()
    const [first] = image.split('/')
    expect(image).toContain('/')
    await mkdir(join(at, 'linked'))
    await symlink(outside, join(at, 'linked', first), 'junction')
    await expect(readPackage(output, join(at, 'linked'))).rejects.toThrow(/leads out of .+ through a link on its way: a read writes only in its folder/)
    expect(await readdir(outside)).toEqual([])
    expect(await readdir(join(at, 'linked'))).toEqual([first])
    // An archive whose entry leads out of its folders is not read at all.
    const leading = join(at, 'leading.h5p')
    await exported(leading, manifest, content, { '../../outside.png': new Uint8Array(png(8, 8)) })
    await expect(readPackage(leading, join(at, 'read-1'))).rejects.toThrow('has an entry named "content/../../outside.png", which leads out of its folders: an archive like that is not read')
    expect(await exists(join(at, 'outside.png'))).toBe(false)
    const elsewhereFolder = await folder()
    await expect(readPackage(output, join(at, 'read-2'), { within: [elsewhereFolder] })).rejects.toThrow(/is outside the folders this read may use/)
    await expect(readPackage(output, join(elsewhereFolder, '..', 'read-3'), { within: [at] })).rejects.toThrow(/is outside the folders this read may write in/)
  })

  it('makes the three repairs H5P\'s core makes of content as saved, and says each (#377)', async () => {
    const at = await folder()
    const { output, image } = await elsewhere(at)
    const plain = await readPackage(output, join(at, 'plain'))
    const { manifest, content } = await opened(output)
    const [choice] = content.questions
    const tmp = { manifest, content: structuredClone(content) }
    tmp.content.questions[0].params.media.type.params.file.path = `${image}#tmp`
    tmp.content.questions.splice(1, 0, { params: {} })
    choice.params.media = { type: { params: {}, subContentId: 'none' } }
    const bytes = new Uint8Array(png(320, 180))
    const variants = [
      { name: 'tmp', content: tmp.content, notes: [
        { path: 'params.questions[1]', message: 'is a slot left empty, with no library: left out, as H5P\'s core leaves it out each time it shows the content' },
        { path: 'params.questions[0].params.media.type.params.file.path', message: `${JSON.stringify(`${image}#tmp`)} is read as ${JSON.stringify(image)}, as H5P's core cuts it each time it shows the content` }
      ] },
      { name: 'empty', content, notes: [{ path: 'params.questions[0].params.media.type', message: 'is a slot left empty, with no library: left out, as H5P\'s core leaves it out each time it shows the content' }] }
    ]
    for (const { name, content: saved, notes } of variants) {
      await exported(join(at, `${name}.h5p`), manifest, saved, { [image]: bytes })
      const read = await readPackage(join(at, `${name}.h5p`), join(at, name))
      for (const each of notes) expect(read.notes, name).toContainEqual(each)
      expect(read.notes.slice(notes.length), name).toEqual(plain.notes)
      const again = await buildPackage(read.source, undefined, { base: join(at, name), check: true })
      expect(again.notes, name).toEqual([])
      if (name === 'tmp') expect(read.source.params).toEqual(plain.source.params)
      else {
        expect(read.source.params).toHaveProperty('questions.0.params.question')
        expect(read.source.params).not.toHaveProperty('questions.0.params.media')
      }
    }
    // A path into another content's folder is cut to its own, and the file is the package's.
    const { content: climbing } = await opened(output)
    climbing.questions[0].params.media.type.params.file.path = `../content/21078/${image}`
    await exported(join(at, 'climbing.h5p'), manifest, climbing, { [image]: bytes })
    const read = await readPackage(join(at, 'climbing.h5p'), join(at, 'climbing'))
    expect(read.notes[0]).toEqual({ path: 'params.questions[0].params.media.type.params.file.path', message: `${JSON.stringify(`../content/21078/${image}`)} is read as ${JSON.stringify(image)}, as H5P's core cuts it each time it shows the content` })
    expect(read.notes.slice(1)).toEqual(plain.notes)
    expect(read.files).toEqual([image])
    expect(read.source.params).toEqual(plain.source.params)
    // Where the package lacks the file, the source still names the cut path, for a build to ask for.
    await exported(join(at, 'lacking.h5p'), manifest, climbing)
    const lacking = await readPackage(join(at, 'lacking.h5p'), join(at, 'lacking'))
    expect(lacking.notes).toContainEqual({ path: 'params', message: `names the file ${image}, which is not in the package: a build of this source asks for it` })
    expect(lacking.files).toEqual([])
    expect(lacking.source.params).toEqual(plain.source.params)
  })

  it('leaves out an interface text saved in English where the content is in another language (#380)', async () => {
    const at = await folder()
    const params = { questions: [{ library: 'H5P.TrueFalse', params: { question: 'La Seine traverse Paris.' } }, { library: 'H5P.TrueFalse', params: { question: 'Le Rhône se jette dans la Manche.', correct: 'false' } }] }
    const english = await buildPackage({ ...META, type: 'H5P.QuestionSet', params }, join(at, 'english.h5p'))
    const { manifest, content } = await opened(join(at, 'english.h5p'))
    // A text the author changed stays, though English.
    content.questions[0].params.l10n.trueText = 'Yes'
    await exported(join(at, 'french.h5p'), { ...manifest, language: 'fr', defaultLanguage: 'fr' }, content)
    const read = await readPackage(join(at, 'french.h5p'), join(at, 'read'))
    expect(read.source.language).toBe('fr')
    expect(withoutIds(read.source.params)).toEqual({ questions: [{ ...params.questions[0], params: { ...params.questions[0].params, l10n: { trueText: 'Yes' } } }, params.questions[1]] })
    expect(read.notes).toHaveLength(1)
    expect(read.notes[0].path).toBe('params')
    expect(read.notes[0].message).toMatch(/^holds \d+ interface texts as the libraries give them in English, where the content is in fr: left out, so a build writes the fr translation in place of the English$/)
    const french = await buildPackage(read.source, undefined, { check: true })
    expect(french.notes).toEqual([])
    const trueText = (built: unknown) => (built as { questions: { params: { l10n: { trueText: string } } }[] }).questions[1].params.l10n.trueText
    expect(trueText(french.content)).not.toBe(trueText(english.content))
  })

  it('parses no JSON file over the player\'s limit, which it refuses unread (#382)', async () => {
    const at = await folder()
    const oversized = ' '.repeat(PARSED_MAX_SIZE) + '{}'
    const zipOf = async (entries: Record<string, string>, level?: number) => {
      const writer = new ZipWriter(new BlobWriter(), { level })
      for (const [name, text] of Object.entries(entries)) await writer.add(name, new TextReader(text))
      return new Uint8Array(await (await writer.close()).arrayBuffer())
    }
    const refused = `is ${PARSED_MAX_SIZE + 2} bytes, and a read parses a JSON file of at most ${PARSED_MAX_SIZE}`
    // One that declares more: deflated, it is a few kB of the archive.
    const declared = join(at, 'declared.h5p')
    await writeFile(declared, await zipOf({ 'h5p.json': oversized, 'content/content.json': '{}' }))
    expect((await lstat(declared)).size).toBeLessThan(PARSED_MAX_SIZE / 100)
    await expect(readPackage(declared, join(at, 'read'))).rejects.toThrow(`h5p.json in ${declared} ${refused}`)
    // One that carries more than it declares: stored, and said to be two bytes.
    const bytes = await zipOf({ 'h5p.json': '{}', 'content/content.json': oversized }, 0)
    const view = new DataView(bytes.buffer)
    const name = new TextEncoder().encode('content/content.json')
    // Its record in the central directory, the name's last place in the archive.
    let central = bytes.length - name.length
    while (!name.every((byte, j) => bytes[central + j] === byte)) central -= 1
    central -= 46
    expect(view.getUint32(central, true)).toBe(0x02014b50)
    view.setUint32(central + 24, 2, true)
    const carried = join(at, 'carried.h5p')
    await writeFile(carried, bytes)
    await expect(readPackage(carried, join(at, 'read'))).rejects.toThrow(`content/content.json in ${carried} ${refused}`)
    expect(await exists(join(at, 'read'))).toBe(false)
  })

  it('takes away what it made where a write fails, and keeps what was there', async () => {
    const at = await folder()
    const { output, image } = await elsewhere(at)
    // The picture's compressed bytes made to start a block of a type deflate has none of.
    const bytes = new Uint8Array(await readFile(output))
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const name = new TextEncoder().encode(`content/${image}`)
    const start = bytes.findIndex((_, i) => name.every((byte, j) => bytes[i + j] === byte))
    const header = start - 30
    expect(view.getUint32(header, true)).toBe(0x04034b50)
    expect(view.getUint16(header + 8, true)).toBe(8)
    bytes[start + view.getUint16(header + 26, true) + view.getUint16(header + 28, true)] = 0xff
    const broken = join(at, 'broken.h5p')
    await writeFile(broken, bytes)
    // Found broken as it is written, once the folders for it are made.
    await expect(readPackage(broken, join(at, 'read', 'deeper'))).rejects.toThrow('Invalid compressed data')
    expect(await exists(join(at, 'read'))).toBe(false)
    // A folder that was there stays, as does what is in it.
    await mkdir(join(at, 'mine'))
    await writeFile(join(at, 'mine', 'notes.txt'), 'mine')
    await expect(readPackage(broken, join(at, 'mine'))).rejects.toThrow('Invalid compressed data')
    expect(await readdir(join(at, 'mine'))).toEqual(['notes.txt'])
  })

  it('says what of its metadata a source has no form of, and leaves it out', async () => {
    const at = await folder()
    const { output, image } = await elsewhere(at)
    const { manifest, content } = await opened(output)
    Object.assign(manifest, { license: 'GNU GPL', licenseVersion: 'v3', yearFrom: 'last year', authors: [{ name: 'Ann Author', role: 'Writer' }, { role: 'Editor' }, 'Bo Brown'] })
    content.questions[1].metadata = { ...content.questions[1].metadata, authors: 'Cy' }
    content.questions[0].params.media.type.params.file.copyright = { title: 'River', license: 'CC0 1.0', version: '1.0', source: 'Wikipedia' }
    const odd = join(at, 'odd.h5p')
    await exported(odd, manifest, content, { [image]: new Uint8Array(png(320, 180)) })
    const read = await readPackage(odd, join(at, 'read'))
    expect(read.source).toMatchObject({ license: 'GNU GPL', authors: [{ name: 'Ann Author', role: 'Author' }] })
    expect(read.source).not.toHaveProperty('licenseVersion')
    expect(read.source).not.toHaveProperty('yearFrom')
    const copyright = 'params.questions[0].params.media.type.params.file.copyright'
    expect(read.notes).toEqual(expect.arrayContaining([
      { path: 'licenseVersion', message: '"v3" is no version a source takes, which writes one for a CC BY licence only, as 4.0, 3.0, 2.5, 2.0, 1.0: left out' },
      { path: 'authors[0].role', message: '"Writer" is no role H5P names: written as "Author"' },
      { path: 'authors[1]', message: 'is no author with a name: left out' },
      { path: 'authors[2]', message: 'is no author with a name: left out' },
      { path: 'yearFrom', message: '"last year" is no year: left out' },
      { path: `${copyright}.license`, message: '"CC0 1.0" is no licence H5P lists for a file: left out, with any version, so a build gives the file "U"' },
      { path: `${copyright}.source`, message: '"Wikipedia" is no web address: left out' }
    ]))
    // A part's authors that are no list are its own too.
    expect(read.notes.find(({ path }) => path === 'params.questions[0].metadata')?.message).toContain('params.questions[1].metadata')
    expect(read.notes.filter(({ message }) => message.includes('reads back otherwise'))).toEqual([])
    const params = read.source.params as { questions: { params: { media: { type: { params: { file: unknown } } } } }[] }
    expect(params.questions[0].params.media.type.params.file).toEqual({ path: image, copyright: { title: 'River' } })
    const again = await buildPackage(read.source, undefined, { base: join(at, 'read'), check: true })
    expect(again.notes).toEqual([])
    // Authors as a list with no one in it, which H5P never exports, are said as they are.
    const empty = join(at, 'empty.h5p')
    await exported(empty, { ...manifest, authors: [] }, content, { [image]: new Uint8Array(png(320, 180)) })
    expect((await readPackage(empty, join(at, 'read-empty'))).notes).toContainEqual({ path: 'authors', message: 'are an empty list: written as "Unknown", since a source names one' })
  })

  it('is a command: h5p-author read writes the source and its media, and says how to build it again', async () => {
    const at = await folder()
    const { image } = await elsewhere(at)
    // As the command sees its folder, a temporary folder's link followed.
    const real = await realpath(at)
    const { stdout, stderr } = await exec(process.execPath, [bin, 'read', 'elsewhere.h5p', 'read'], { cwd: at })
    expect(stdout).toContain(`Read ${join(real, 'elsewhere.h5p')}: H5P.QuestionSet. Wrote its source to ${join(real, 'read', 'elsewhere.source.json')}, and 1 media file beside it.`)
    expect(stdout).toContain(`h5p-author build ${join('read', 'elsewhere.source.json')} <output.h5p>`)
    expect(stderr).not.toContain('authorComments')
    expect(await exists(join(at, 'read', image))).toBe(true)
  })
})

describe('a picture\'s copyright, kept in its part as the editor keeps it (#302)', () => {
  it('reads it as the file\'s copyright, which a build puts back in the part', async () => {
    const at = await folder()
    await writeFile(join(at, 'river.png'), png(64, 48))
    const built = join(at, 'built.h5p')
    await buildPackage({ ...META, type: 'H5P.Column', params: { content: [{ content: { library: 'H5P.Image', params: { file: { path: 'river.png' }, alt: 'A river' } } }] } }, built, { base: at })
    const { manifest, content } = await opened(built)
    // As the editor saves it: the licence in the part's metadata, the file's own left "U".
    const part = content.content[0].content
    part.metadata = { ...part.metadata, license: 'CC BY-SA', licenseVersion: '4.0', authors: [{ name: 'Jane Photographer', role: 'Author' }] }
    part.params.file.copyright = { license: 'U' }
    const output = join(at, 'editor.h5p')
    await exported(output, manifest, content, { [part.params.file.path]: new Uint8Array(png(64, 48)) })
    const read = await readPackage(output, join(at, 'read'))
    const file = (read.source.params as any).content[0].content.params.file
    expect(file.copyright).toEqual({ license: 'CC BY-SA', version: '4.0', author: 'Jane Photographer' })
    expect(read.notes.filter(({ path, message }) => path.includes('metadata') || /reads back otherwise/.test(message))).toEqual([])
  })
})

describe('the licence\'s extra terms, the change log and the author\'s comments (#302)', () => {
  it('are written to h5p.json and read back, as H5P\'s upload takes them', async () => {
    const at = await folder()
    const built = join(at, 'built.h5p')
    const extra = { licenseExtras: 'Credit the Danube Museum.', changes: [{ date: '28-11-26 14:05:00', author: 'Ann Author', log: 'First draft' }], authorComments: 'Check the dates with Bo.' }
    await buildPackage({ ...META, ...extra, type: 'H5P.TrueFalse', params: { question: '<p>The Danube is in Europe.</p>', correct: 'true' } }, built)
    const { manifest } = await opened(built)
    expect(manifest).toMatchObject(extra)
    const read = await readPackage(built, join(at, 'read'))
    expect(read.source).toMatchObject(extra)
    expect(read.notes.filter(({ path }) => path in extra)).toEqual([])
    // A date not in H5P's form is refused, as H5P's upload refuses it.
    const error = await buildPackage({ ...META, changes: [{ date: '2026-11-28', author: 'Ann', log: 'x' }], type: 'H5P.TrueFalse', params: { question: '<p>Q</p>', correct: 'true' } }, join(at, 'bad.h5p')).catch((caught: unknown) => caught)
    expect(String((error as Error).message)).toContain('changes[0].date: expected the date and time as H5P writes it')
  })
})
