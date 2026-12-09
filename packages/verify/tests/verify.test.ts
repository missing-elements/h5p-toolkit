import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { BlobReader, BlobWriter, type Entry, TextReader, Uint8ArrayReader, Uint8ArrayWriter, ZipReader, ZipWriter } from '@zip.js/zip.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { contentChanges, lateTimes, summarize, verifyPackage, videoTimes } from '../lib/verify.mjs'

/**
 * The real thing end to end: a browser, the player's Service Worker, the demo's committed
 * content. Each case launches a browser, so the package's limit is generous (vitest.config.ts).
 */

const bin = resolve(import.meta.dirname, '../bin/h5p-verify.mjs')
const content = resolve(import.meta.dirname, '../../../apps/demo/demo/content')
const quiz = join(content, 'quiz.h5p')
const video = join(content, 'video.h5p')
/** The workspace's library pack, served by the verifier itself, so the untrusted cases need no network. */
const pack = resolve(import.meta.dirname, '../../libraries/libraries.h5p')
/** The same pack split into its parts, which `libraries=pack` plays from. */
const parts = resolve(import.meta.dirname, '../../libraries/parts')
let dir: string

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'h5p-verify-'))
})
afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
})

/**
 * A package written again as `name` under `dir`, each file entry through `each`, which writes what
 * it keeps, as it is or changed; `then` adds what else the archive should carry.
 */
async function rewritten(
  from: string,
  name: string,
  each: (entry: Entry, bytes: Uint8Array, writer: ZipWriter<Blob>) => Promise<void>,
  then: (writer: ZipWriter<Blob>) => Promise<void> = async () => {}
): Promise<string> {
  const reader = new ZipReader(new BlobReader(new Blob([await readFile(from)])))
  const writer = new ZipWriter(new BlobWriter('application/zip'))
  for (const entry of await reader.getEntries()) {
    if (entry.directory) continue
    await each(entry, await entry.getData!(new Uint8ArrayWriter()), writer)
  }
  await reader.close()
  await then(writer)
  const path = join(dir, name)
  await writeFile(path, new Uint8Array(await (await writer.close()).arrayBuffer()))
  return path
}

/** The quiz written again, as `rewritten` writes a package. */
const rewrittenQuiz = (name: string, ...rest: Parameters<typeof rewritten> extends [string, string, ...infer R] ? R : never) => rewritten(quiz, name, ...rest)

/** The quiz as h5p.com would export it: `h5p.json` and `content/`, no library folders. */
const strippedQuiz = () =>
  rewrittenQuiz('stripped.h5p', async (entry, bytes, writer) => {
    if (entry.filename === 'h5p.json' || entry.filename.startsWith('content/')) await writer.add(entry.filename, new Uint8ArrayReader(bytes))
  })

/** A 40 by 30 PNG of one colour. */
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAIAAADRv8uKAAAAK0lEQVR4nO3NMQ0AAAgDsClBJxKRhQw4mvRvqudExGKxWCwWi8VisVj8N15hL2j7ilTrLgAAAABJRU5ErkJggg==', 'base64')

/**
 * A Column with no libraries of its own, which the pack's parts supply: `first` as written, then each picture by
 * the path `content.json` names and its file's bytes (`null` for no file), then a text of `html`.
 */
async function columnOfPictures(name: string, pictures: { path: string; alt: string; file: string | null; bytes?: Uint8Array }[], html: string, first: unknown[] = []): Promise<string> {
  const library = (machineName: string, minorVersion: number) => ({ machineName, majorVersion: 1, minorVersion })
  const writer = new ZipWriter(new BlobWriter('application/zip'))
  const manifest = {
    title: 'Pictures',
    language: 'en',
    mainLibrary: 'H5P.Column',
    embedTypes: ['div'],
    preloadedDependencies: [library('H5P.Column', 22), library('H5P.Image', 1), library('H5P.AdvancedText', 1), library('H5P.Components', 0), library('jQuery.ui', 10)]
  }
  await writer.add('h5p.json', new TextReader(JSON.stringify(manifest)))
  const content = pictures.map(({ path, alt }) => ({ content: { library: 'H5P.Image 1.1', params: { file: { path, mime: 'image/png', width: 40, height: 30 }, alt, contentName: 'Image' } }, useSeparator: 'auto' }))
  const text = { content: { library: 'H5P.AdvancedText 1.1', params: { text: html } }, useSeparator: 'auto' }
  await writer.add('content/content.json', new TextReader(JSON.stringify({ content: [...first, ...content, text] })))
  for (const { file, bytes = png } of pictures) if (file) await writer.add(`content/${file}`, new Uint8ArrayReader(bytes))
  const path = join(dir, name)
  await writeFile(path, new Uint8Array(await (await writer.close()).arrayBuffer()))
  return path
}

/** The quiz plus a dependency whose script throws as it loads: the content still comes up. */
const quizWithBrokenLibrary = () =>
  rewrittenQuiz(
    'broken-library.h5p',
    async (entry, bytes, writer) => {
      if (entry.filename !== 'h5p.json') return void (await writer.add(entry.filename, new Uint8ArrayReader(bytes)))
      const info = JSON.parse(new TextDecoder().decode(bytes))
      info.preloadedDependencies.push({ machineName: 'H5P.Broken', majorVersion: 1, minorVersion: 0 })
      await writer.add('h5p.json', new TextReader(JSON.stringify(info)))
    },
    async (writer) => {
  await writer.add(
    'H5P.Broken-1.0/library.json',
    new TextReader(JSON.stringify({ machineName: 'H5P.Broken', majorVersion: 1, minorVersion: 0, patchVersion: 0, runnable: 0, preloadedJs: [{ path: 'broken.js' }] }))
  )
  await writer.add('H5P.Broken-1.0/broken.js', new TextReader("throw new ReferenceError('H5PEditor is not defined')\n"))
    }
  )

/** The quiz with its `content.json` changed by `change`. */
const quizWithContent = (name: string, change: (params: Record<string, any>) => void) =>
  rewrittenQuiz(name, async (entry, bytes, writer) => {
    if (entry.filename !== 'content/content.json') return void (await writer.add(entry.filename, new Uint8ArrayReader(bytes)))
    const params = JSON.parse(new TextDecoder().decode(bytes))
    change(params)
    await writer.add('content/content.json', new TextReader(JSON.stringify(params)))
  })

/**
 * The quiz built against a Question Set newer than any pack: its own folder renamed to 1.99 and
 * named so, which played untrusted cannot come from anywhere.
 */
const quizNeedingNewerLibrary = () =>
  rewrittenQuiz('newer.h5p', async (entry, bytes, writer) => {
    const folder = /^H5P\.QuestionSet-1\.\d+\//.exec(entry.filename)
    if (entry.filename === 'h5p.json' || (folder && entry.filename.endsWith('/library.json'))) {
      const json = JSON.parse(new TextDecoder().decode(bytes))
      if (entry.filename === 'h5p.json') {
        for (const dependency of json.preloadedDependencies) if (dependency.machineName === 'H5P.QuestionSet') dependency.minorVersion = 99
      } else json.minorVersion = 99
      bytes = new TextEncoder().encode(JSON.stringify(json))
    }
    await writer.add(folder ? entry.filename.replace(folder[0], 'H5P.QuestionSet-1.99/') : entry.filename, new Uint8ArrayReader(bytes))
  })

/**
 * The quiz whose `h5p.json` names Question Set 1.99 while its folder stays at the version it was
 * built with, as an export whose manifest and folders disagree: nothing has 1.99, so its own plays.
 */
const quizNamingNewerThanItCarries = () =>
  rewrittenQuiz('names-newer.h5p', async (entry, bytes, writer) => {
    if (entry.filename === 'h5p.json') {
      const json = JSON.parse(new TextDecoder().decode(bytes))
      for (const dependency of json.preloadedDependencies) if (dependency.machineName === 'H5P.QuestionSet') dependency.minorVersion = 99
      bytes = new TextEncoder().encode(JSON.stringify(json))
    }
    await writer.add(entry.filename, new Uint8ArrayReader(bytes))
  })

/** The quiz built against an older patch of Question Set than the pack has: its own `library.json` says patch 0. */
const quizWithOlderPatch = () =>
  rewrittenQuiz('older-patch.h5p', async (entry, bytes, writer) => {
    if (/^H5P\.QuestionSet-1\.\d+\/library\.json$/.test(entry.filename)) {
      const json = JSON.parse(new TextDecoder().decode(bytes))
      json.patchVersion = 0
      bytes = new TextEncoder().encode(JSON.stringify(json))
    }
    await writer.add(entry.filename, new Uint8ArrayReader(bytes))
  })

describe('contentChanges', () => {
  it('names the markup a text lost, counting attributes only on the tags that stayed', () => {
    const changes = contentChanges(
      { text: '<p style="position:fixed;color:#fff">Hi</p><form action="x"><input name="a"><input name="b"></form>' },
      { text: '<p style="color:#fff;">Hi</p>' }
    )
    expect(changes).toEqual([{ path: 'text', change: 'markup removed: <form>, <input> ×2; style removed: position' }])
  })

  it('reads a text of tags that never close in linear time', { timeout: 1000 }, () => {
    const changes = contentChanges({ text: `<p>Hi</p>${'<a'.repeat(100_000)}` }, { text: '<p>Hi</p>' })
    expect(changes).toEqual([{ path: 'text', change: 'markup removed: <a> ×100000' }])
  })

  it('reports removed fields, shortened lists and changed values, and leaves removed empty values out', () => {
    const changes = contentChanges(
      { a: { b: 'x', empty: [], gone: 1 }, list: [1, 2, 3], n: 5, plain: 'Tom & Jerry', html: '<p>a & b</p>' },
      { a: { b: 'x' }, list: [1], n: 3, plain: 'Tom &amp; Jerry', html: '<p>a &amp; b</p>' }
    )
    expect(changes).toEqual([
      { path: 'a.gone', change: 'removed' },
      { path: 'list', change: '2 of 3 items removed' },
      { path: 'n', change: '5 became 3' },
      { path: 'plain', change: '"Tom & Jerry" became "Tom &amp; Jerry"' },
      { path: 'html', change: 'text rewritten' }
    ])
  })

  it('reports a removed or added field named as a member of every object as such', () => {
    // `in` found `constructor` on the object it was removed from, and compared the text with
    // Object itself (#58).
    expect(contentChanges({ constructor: 'x', toString: 'y' }, {})).toEqual([
      { path: 'constructor', change: 'removed' },
      { path: 'toString', change: 'removed' }
    ])
    expect(contentChanges({}, { valueOf: 1 })).toEqual([{ path: 'valueOf', change: 'added' }])
  })
})

describe('videoTimes', () => {
  it("lists each interaction's start and end, each bookmark and the video's own start, and nothing that is no time", () => {
    const params = {
      interactiveVideo: {
        assets: {
          // An end screen past the end is moved to it by the library, and is no time to hold.
          interactions: [{ duration: { from: 2, to: 900 } }, { duration: { from: 900, to: 905 } }, {}, { duration: { from: 9, to: 3 } }, { duration: { from: 950 } }],
          bookmarks: [{ time: 950 }, { time: '12' }],
          endscreens: [{ time: 990 }]
        }
      },
      override: { startVideoAt: 30 }
    }
    expect(videoTimes(params)).toEqual([
      { path: 'interactiveVideo.assets.interactions[0].duration', from: 2, to: 900 },
      { path: 'interactiveVideo.assets.interactions[1].duration', from: 900, to: 905 },
      // With no end after its start, an interaction is held by its start.
      { path: 'interactiveVideo.assets.interactions[3].duration', time: 9, says: 'starts at' },
      { path: 'interactiveVideo.assets.interactions[4].duration', time: 950, says: 'starts at' },
      { path: 'interactiveVideo.assets.bookmarks[0].time', time: 950, says: 'is' },
      { path: 'override.startVideoAt', time: 30, says: 'is' }
    ])
    expect(videoTimes({})).toEqual([])
    expect(videoTimes({ interactiveVideo: { assets: { interactions: 'none' } }, override: { startVideoAt: 0 } })).toEqual([])
  })
})

describe('lateTimes', () => {
  const times = [
    { path: 'interactions[0].duration', from: 5, to: 10 },
    { path: 'interactions[1].duration', from: 9.6, to: 14.6 },
    { path: 'interactions[2].duration', from: 900, to: 905 },
    { path: 'interactions[3].duration', time: 950, says: 'starts at' as const },
    { path: 'bookmarks[0].time', time: 10.5, says: 'is' as const }
  ]

  it("says where the library plays an interaction that ends past the video's last whole second, and a bookmark past the end (#285)", () => {
    // Measured in the browser on the demo's 10 s clip: 9.6 to 14.6 s played from 5 to 10 s.
    expect(lateTimes(times, 10, true)).toEqual([
      'video time: interactions[1].duration: runs from 9.6 to 14.6 s, and the video ends at 10 s: Interactive Video plays it from 5 to 10 s instead',
      'video time: interactions[2].duration: runs from 900 to 905 s, and the video ends at 10 s: Interactive Video plays it from 5 to 10 s instead',
      'video time: interactions[3].duration: starts at 950 s, after the video ends at 10 s',
      'video time: bookmarks[0].time: is 10.5 s, after the video ends at 10 s'
    ])
  })

  it("counts a host's length as the library does, and leaves a bookmark a second's slack", () => {
    expect(lateTimes(times, 10.7, false)).toEqual([
      'video time: interactions[1].duration: runs from 9.6 to 14.6 s, and the video ends at about 10.7 s, as its player says: Interactive Video plays it from 5 to 10 s instead',
      'video time: interactions[2].duration: runs from 900 to 905 s, and the video ends at about 10.7 s, as its player says: Interactive Video plays it from 5 to 10 s instead',
      'video time: interactions[3].duration: starts at 950 s, after the video ends at about 10.7 s, as its player says'
    ])
  })
})

describe('h5p-verify', () => {
  it('fails a package whose library throws while booting, even though the content comes up', async () => {
    const report = await verifyPackage({ trusted: true, file: await quizWithBrokenLibrary(), out: join(dir, 'broken') })

    expect(report.state).toBe('ready')
    expect(report.rendered?.elements).toBeGreaterThan(0)
    expect(report.verdict).toBe('fail')
    expect(report.reasons).toEqual(['1 uncaught error while booting: Uncaught ReferenceError: H5PEditor is not defined'])
    expect(report.screenshot).not.toBeNull()
  })

  it('passes a complete package, with its revision and a screenshot', async () => {
    const out = join(dir, 'quiz')
    const report = await verifyPackage({ trusted: true, file: quiz, out })

    expect(report.verdict).toBe('pass')
    expect(report.reasons).toEqual([])
    expect(report.state).toBe('ready')
    expect(report.readyMs).toBeGreaterThan(0)
    expect(report.revision).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(report.rendered?.elements).toBeGreaterThan(0)
    expect(report.rendered?.height).toBeGreaterThan(0)
    expect(report.errors).toEqual([])
    expect(report.csp).toEqual([])
    expect(report.failedRequests).toEqual([])
    expect(existsSync(join(out, 'report.json'))).toBe(true)
    expect(report.screenshot).toBe(join(out, 'screenshot.png'))
    expect(existsSync(report.screenshot!)).toBe(true)
    expect(summarize(report)).toMatch(/^pass {2}quiz\.h5p {2}ready in \d+\.\d\d s {2}revision sha256:/)
  })

  it('fails a package without its libraries, naming them', async () => {
    const report = await verifyPackage({ trusted: true, file: await strippedQuiz(), out: join(dir, 'stripped') })

    expect(report.verdict).toBe('fail')
    expect(report.state).toBe('error')
    expect(report.errors[0]?.code).toBe('bad-archive')
    // Any minor: the demo's quiz moves with the hub's catalogue whenever its content is rebuilt.
    expect(report.errors[0]?.missingLibraries?.folders).toContainEqual(expect.stringMatching(/^H5P\.QuestionSet-1\.\d+$/))
    expect(report.reasons[0]).toMatch(/^bad-archive: /)
    expect(report.screenshot).toBeNull()
    expect(summarize(report)).toContain('--libraries pack')
  })

  it('warns of a video that does not play, as a web page saved under its name (#218)', async () => {
    const page = await rewritten(video, 'page-video.h5p', async (entry, bytes, writer) => {
      await writer.add(entry.filename, new Uint8ArrayReader(entry.filename.endsWith('.mp4') ? new TextEncoder().encode('<!DOCTYPE html><title>File:clip.mp4</title>') : bytes))
    })
    const report = await verifyPackage({ trusted: true, file: page })
    // The rest of the content plays: a warning, as it stood unseen beside pass before.
    expect(report.verdict).toBe('pass')
    expect(report.warnings).toContainEqual(expect.stringMatching(/^video (?:does not play|not checked): videos\/[^/]+\.mp4: /))
    // The demo's own video plays, and is not named.
    const played = await verifyPackage({ trusted: true, file: video })
    expect(played.warnings.filter((warning) => warning.startsWith('video does not play'))).toEqual([])
    // A name with an escape that is not one, `%zz`, is named as written, and loses no warning.
    const odd = await rewritten(video, 'odd-video.h5p', async (entry, bytes, writer) => {
      if (entry.filename.endsWith('.mp4')) await writer.add('content/videos/odd%zz.mp4', new TextReader('<!DOCTYPE html><title>File:clip.mp4</title>'))
      else if (entry.filename === 'content/content.json') await writer.add(entry.filename, new TextReader(new TextDecoder().decode(bytes).replace(/videos\/[^"]+\.mp4/, 'videos/odd%zz.mp4')))
      else await writer.add(entry.filename, new Uint8ArrayReader(bytes))
    })
    expect((await verifyPackage({ trusted: true, file: odd })).warnings).toContainEqual(expect.stringMatching(/^video (?:does not play|not checked): videos\/odd%zz\.mp4: /))
  })

  it('warns of a picture that loaded nothing, as one given no address (#375)', async () => {
    // Two addresses alike for longer than a warning shows, in a paragraph that is not drawn.
    const long = `data:image/png;base64,${'A'.repeat(300)}`
    const pictures = [
      { path: 'images/river.png', alt: 'A river', file: 'images/river.png' },
      { path: 'images/page.png', alt: 'A page', file: 'images/page.png', bytes: new TextEncoder().encode('<!DOCTYPE html><title>File:page.png</title>') },
      { path: 'images/page.png', alt: 'The same page', file: null }
    ]
    const html = `<p><img alt="A lake"></p><p hidden><img alt="One" src="${long}B"><img alt="Another" src="${long}C"></p>`
    const report = await verifyPackage({ trusted: true, file: await columnOfPictures('pictures.h5p', pictures, html), libraries: parts })
    // The rest of the content plays, and no request failed: a warning, as for a video.
    expect(report.verdict, summarize(report)).toBe('pass')
    expect(report.failedRequests).toEqual([])
    // The picture that shows is not named, and one file shown twice is one line. A hidden one is
    // named too, and two that differ past what is shown are two lines.
    const cut = `image does not show: ${long.slice(0, 200)}…`
    expect(report.warnings.filter((warning) => warning.startsWith('image'))).toEqual(['image does not show: images/page.png (×2)', 'image does not show: it has no address ("A lake")', cut, cut])
  }, 240_000)

  it("played trusted, plays content saved with what H5P's core repairs before showing it, and says each repair (#376)", async () => {
    const pictures = [
      // As H5P's editor marks a file it has not moved into the content, and a path into another content's folder.
      { path: 'images/lake.png#tmp', alt: 'A lake', file: 'images/lake.png' },
      { path: '../content/21078/images/river.png', alt: 'A river', file: 'images/river.png' }
    ]
    // A slot left empty: as saved, Column reads its library's name and the boot stops.
    const file = await columnOfPictures('repaired.h5p', pictures, '<p>A lake and a river.</p>', [{ content: { params: {} }, useSeparator: 'auto' }])
    const report = await verifyPackage({ trusted: true, file, libraries: parts })
    expect(report.verdict, summarize(report)).toBe('pass')
    expect(report.failedRequests).toEqual([])
    expect(report.warnings).toEqual([
      'content repair: content[0].content: a slot left empty, with no library, removed',
      'content repair: content[1].content.params.file.path: "images/lake.png#tmp" became "images/lake.png"',
      'content repair: content[2].content.params.file.path: "../content/21078/images/river.png" became "images/river.png"'
    ])
    // Untrusted, the content check makes the same three, and says them as its changes.
    const untrusted = await verifyPackage({ file, libraries: parts })
    expect(untrusted.verdict, summarize(untrusted)).toBe('pass')
    expect(untrusted.contentCheck?.changes).toEqual([
      { path: 'content[0].content', change: 'removed' },
      { path: 'content[1].content.params.file.path', change: '"images/lake.png#tmp" became "images/lake.png"' },
      { path: 'content[2].content.params.file.path', change: '"../content/21078/images/river.png" became "images/river.png"' }
    ])
    expect(untrusted.warnings.filter((warning) => warning.startsWith('content repair') || warning.startsWith('image'))).toEqual([])
  }, 240_000)

  it("warns of an Interactive Video's time past the end of its video, whose length its player says (#283)", async () => {
    const late = await rewritten(video, 'late-video.h5p', async (entry, bytes, writer) => {
      if (entry.filename !== 'content/content.json') return void (await writer.add(entry.filename, new Uint8ArrayReader(bytes)))
      const params = JSON.parse(new TextDecoder().decode(bytes))
      params.interactiveVideo.assets.interactions[0].duration = { from: 900, to: 905 }
      params.interactiveVideo.assets.interactions[1].duration = { from: 8, to: 15 }
      params.interactiveVideo.assets.bookmarks = [{ time: 950, label: 'Past the end' }]
      await writer.add(entry.filename, new TextReader(JSON.stringify(params)))
    })
    const report = await verifyPackage({ trusted: true, file: late })
    expect(report.verdict).toBe('pass')
    const times = report.warnings.filter((warning) => warning.startsWith('video time: '))
    // The length was read, or the video is named as not checked, which covers its times.
    expect(report.warnings.filter((warning) => warning.startsWith('video times not checked'))).toEqual([])
    // Playwright's own Chromium plays no H.264, and reads no length.
    if (report.warnings.some((warning) => warning.startsWith('video not checked'))) expect(times).toEqual([])
    else {
      // The demo's clip is 10 s: the library plays both interactions from 5 to 10 s.
      expect(times).toEqual([
        'video time: interactiveVideo.assets.interactions[0].duration: runs from 900 to 905 s, and the video ends at 10 s: Interactive Video plays it from 5 to 10 s instead',
        'video time: interactiveVideo.assets.interactions[1].duration: runs from 8 to 15 s, and the video ends at 10 s: Interactive Video plays it from 3 to 10 s instead',
        'video time: interactiveVideo.assets.bookmarks[0].time: is 950 s, after the video ends at 10 s'
      ])
    }
    // The demo's own video holds every time within it.
    expect((await verifyPackage({ trusted: true, file: video })).warnings.filter((warning) => /^video times?[: ]/.test(warning))).toEqual([])
  })

  it('fails a file that is not an archive', async () => {
    const path = join(dir, 'not-a-zip.h5p')
    await writeFile(path, 'this is not a zip file')
    const report = await verifyPackage({ trusted: true, file: path })

    expect(report.verdict).toBe('fail')
    expect(report.errors[0]?.code).toBe('bad-archive')
  })

  it('played untrusted, reports what the content check removed and the notes it wrote, and still passes', async () => {
    const file = await quizWithContent('hostile.h5p', (params) => {
      params.questions[0].params.question = '<p>Sign in first</p><form action="https://sign-in.example/"><input type="password" name="p"></form>'
      params.progressType = 'bogus'
    })
    const report = await verifyPackage({ file, libraries: pack, out: join(dir, 'hostile') })

    expect(report.verdict).toBe('pass')
    expect(report.untrusted).toBe(true)
    expect(report.contentCheck?.notes).toContain('progressType: invalid option replaced by the first')
    expect(report.contentCheck?.changes).toEqual(
      expect.arrayContaining([
        { path: 'progressType', change: '"bogus" became "textual"' },
        { path: 'questions[0].params.question', change: 'markup removed: <form>, <input>' }
      ])
    )
    expect(report.warnings).toContain('content check: questions[0].params.question: markup removed: <form>, <input>')
  })

  it('prints a report larger than a pipe holds whole to a program that reads it through one (#117)', async () => {
    // Each field the semantics do not name is removed and reported: a report of tens of kilobytes.
    const file = await quizWithContent('many-changes.h5p', (params) => {
      for (let index = 0; index < 300; index++) params[`unknownField${index}`] = 'a value no library reads'
    })
    const out = join(dir, 'many-changes')
    const { stdout } = await promisify(execFile)(process.execPath, [bin, file, '--untrusted', '--libraries', pack, '--json', '--out', out], { maxBuffer: 1 << 26 })

    expect(Buffer.byteLength(stdout)).toBeGreaterThan(16 * 1024)
    expect(JSON.parse(stdout)).toEqual(JSON.parse(await readFile(join(out, 'report.json'), 'utf8')))
  })

  it('played untrusted, passes the quiz unchanged', async () => {
    const report = await verifyPackage({ file: quiz, libraries: pack })

    expect(report.verdict).toBe('pass')
    expect(report.untrusted).toBe(true)
    expect(report.contentCheck).toEqual({ notes: [], changes: [] })
    expect(report.warnings).toEqual([])
  })

  it('played untrusted, plays a package made for a newer minor than the pack has at the pack\'s, with a warning (#85)', async () => {
    const report = await verifyPackage({ file: await quizNeedingNewerLibrary(), libraries: pack })

    expect(report.verdict).toBe('pass')
    expect(report.downgraded).toEqual([{ library: 'H5P.QuestionSet', from: '1.99', to: expect.stringMatching(/^1\.21\.\d+$/) }])
    expect(report.warnings.some((warning) => warning.startsWith('H5P.QuestionSet played at 1.21.') && warning.includes('1.99'))).toBe(true)
    expect(summarize(report)).toContain('warning: H5P.QuestionSet played at 1.21.')
  })

  it('played trusted with no library source, warns of a library played at the older minor the package carries (#85)', async () => {
    // Nothing supplied anything, so there is no library bundle. The report took the list from it
    // once, and this passed with no warning, where before the fallback it failed naming 1.99.
    const report = await verifyPackage({ trusted: true, file: await quizNamingNewerThanItCarries() })

    expect(report.verdict).toBe('pass')
    expect(report.downgraded).toEqual([{ library: 'H5P.QuestionSet', from: '1.99', to: expect.stringMatching(/^1\.\d+\.\d+$/) }])
    expect(report.warnings.some((warning) => warning.startsWith('H5P.QuestionSet played at 1.') && warning.includes('1.99'))).toBe(true)
  })

  it('played untrusted with --no-downgrade-libraries, refuses a package that needs its own copy of a library, and says what to do', async () => {
    const report = await verifyPackage({ file: await quizNeedingNewerLibrary(), libraries: pack, downgradeLibraries: false })

    expect(report.verdict).toBe('fail')
    expect(report.errors[0]?.missingLibraries?.carried).toBe(true)
    expect(report.errors[0]?.missingLibraries?.folders).toContain('H5P.QuestionSet-1.99')
    expect(summarize(report)).toContain('played untrusted its libraries come only from')
    // Trusted, the same package plays with its own copy.
    expect((await verifyPackage({ trusted: true, file: await quizNeedingNewerLibrary() })).verdict).toBe('pass')
  }, 240_000)

  it("with a copy of the pack, plays its newer version of a library the package carries, and says so", async () => {
    const file = await quizWithOlderPatch()
    const report = await verifyPackage({ trusted: true, file, libraries: parts })
    expect(report.verdict, summarize(report)).toBe('pass')
    // The demo's quiz is older than the pack in other libraries too, by a patch or two.
    expect(report.refreshed).toContainEqual({ library: 'H5P.QuestionSet', from: '1.21.0', to: expect.stringMatching(/^1\.21\.\d+$/) })
    expect(summarize(report)).toMatch(/refreshed from the pack: H5P\.QuestionSet 1\.21\.0 → 1\.21\.\d+/)

    const asExported = await verifyPackage({ trusted: true, file, libraries: parts, refreshLibraries: false })
    expect(asExported.verdict).toBe('pass')
    expect(asExported.refreshed).toEqual([])
  }, 240_000)

  it('plays an export without its libraries from the parts of the pack it needs', async () => {
    const report = await verifyPackage({ trusted: true, file: await strippedQuiz(), libraries: parts })
    expect(report.verdict, summarize(report)).toBe('pass')
    expect(report.revision).toMatch(/^sha256:[0-9a-f]{64}; libraries sha256:[0-9a-f]{64}$/)
  }, 240_000)

  it('refuses a folder that is not a copy of the pack, before starting a browser', async () => {
    await expect(verifyPackage({ file: quiz, libraries: dir })).rejects.toThrow(/not a copy of the library pack/)
  })

  it('refuses a library bundle on disk that does not exist, before starting a browser', async () => {
    await expect(verifyPackage({ file: quiz, libraries: join(dir, 'no-such-pack.h5p') })).rejects.toThrow(/No such library bundle/)
  })

  it('refuses a file that does not exist', async () => {
    await expect(verifyPackage({ file: join(dir, 'missing.h5p') })).rejects.toThrow(/No such file/)
  })
})
