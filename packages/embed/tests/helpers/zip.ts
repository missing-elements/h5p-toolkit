import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { BlobReader, BlobWriter, TextWriter, Uint8ArrayReader, Uint8ArrayWriter, ZipReader, ZipWriter } from '@zip.js/zip.js'

/** The demo's quiz, which carries its libraries; and its export without them, with formulas in it. */
export const quiz = resolve(import.meta.dirname, '../../../../apps/demo/demo/content/quiz.h5p')
export const formulas = resolve(import.meta.dirname, '../../../../apps/demo/demo/content/formulas.h5p')

/** A zip's entries, by name, with a way to read each as text or bytes. */
export async function entriesOf(path: string) {
  const reader = new ZipReader(new BlobReader(new Blob([await readFile(path)])))
  const entries = await reader.getEntries()
  const entry = (name: string) => {
    const found = entries.find((candidate) => candidate.filename === name)
    if (!found || found.directory) throw new Error(`${name} is not in ${path}`)
    return found
  }
  const text = async (name: string) => entry(name).getData!(new TextWriter())
  const bytes = async (name: string) => entry(name).getData!(new Uint8ArrayWriter())
  return { names: entries.filter((candidate) => !candidate.directory).map((candidate) => candidate.filename), entry, text, bytes, close: () => reader.close() }
}

/** The quiz, changed: its `h5p.json` edited, the entries `drop` names left out, and `added` put in. */
export async function changedQuiz(
  path: string,
  edit: (manifest: Record<string, any>) => void,
  drop: (name: string) => boolean = () => false,
  added: Record<string, string> = {}
) {
  const reader = new ZipReader(new BlobReader(new Blob([await readFile(quiz)])))
  const writer = new ZipWriter(new BlobWriter('application/zip'))
  for (const entry of await reader.getEntries()) {
    if (entry.directory || drop(entry.filename)) continue
    let bytes = await entry.getData!(new Uint8ArrayWriter())
    if (entry.filename === 'h5p.json') {
      const manifest = JSON.parse(new TextDecoder().decode(bytes))
      edit(manifest)
      bytes = new TextEncoder().encode(JSON.stringify(manifest))
    }
    await writer.add(entry.filename, new Uint8ArrayReader(bytes))
  }
  for (const [name, text] of Object.entries(added)) await writer.add(name, new Uint8ArrayReader(new TextEncoder().encode(text)))
  await reader.close()
  await writeFile(path, new Uint8Array(await (await writer.close()).arrayBuffer()))
}

/**
 * The quiz with a library of its own that the pack has at no version: untrusted it cannot play,
 * as no older one stands in, so only its own code plays it.
 */
export async function customQuiz(path: string) {
  const library = { title: 'Nowhere', machineName: 'H5P.Nowhere', majorVersion: 1, minorVersion: 0, patchVersion: 0, runnable: 0 }
  await changedQuiz(
    path,
    (manifest) => manifest.preloadedDependencies.push({ machineName: 'H5P.Nowhere', majorVersion: 1, minorVersion: 0 }),
    () => false,
    { 'H5P.Nowhere-1.0/library.json': JSON.stringify(library) }
  )
}

/**
 * The quiz made against a Question Set newer than the pack's: played untrusted, its own copy is
 * withheld, so it plays at the pack's older one, or with `downgrade-libraries=off` on its own code.
 */
export async function ownCodeQuiz(path: string) {
  const reader = new ZipReader(new BlobReader(new Blob([await readFile(quiz)])))
  const writer = new ZipWriter(new BlobWriter('application/zip'))
  for (const entry of await reader.getEntries()) {
    if (entry.directory) continue
    const name = entry.filename.replace(/^H5P\.QuestionSet-1\.21\//, 'H5P.QuestionSet-1.99/')
    let bytes = await entry.getData!(new Uint8ArrayWriter())
    if (name === 'h5p.json' || name === 'H5P.QuestionSet-1.99/library.json') {
      const json = JSON.parse(new TextDecoder().decode(bytes))
      if (name === 'h5p.json') {
        for (const dependency of json.preloadedDependencies) if (dependency.machineName === 'H5P.QuestionSet') dependency.minorVersion = '99'
      } else json.minorVersion = 99
      bytes = new TextEncoder().encode(JSON.stringify(json))
    }
    await writer.add(name, new Uint8ArrayReader(bytes))
  }
  await reader.close()
  await writeFile(path, new Uint8Array(await (await writer.close()).arrayBuffer()))
}
