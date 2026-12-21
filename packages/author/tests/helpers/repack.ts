import { BlobWriter, TextReader, TextWriter, Uint8ArrayReader, Uint8ArrayWriter, ZipReader, ZipWriter, type FileEntry } from '@zip.js/zip.js'

/**
 * A package as another site exports it, without its libraries: its `h5p.json` as `change` leaves
 * it, its content as `rewrite` does, and its files. For a test of what reads a package made elsewhere.
 */
export async function exportedAs(bytes: Uint8Array, change: (manifest: any) => void = () => {}, rewrite?: (content: any) => void): Promise<Uint8Array> {
  const reader = new ZipReader(new Uint8ArrayReader(bytes))
  const writer = new ZipWriter(new BlobWriter())
  try {
    for (const entry of await reader.getEntries()) {
      if (entry.directory || !(entry.filename === 'h5p.json' || entry.filename.startsWith('content/'))) continue
      if (entry.filename === 'content/content.json' && rewrite) {
        const content = JSON.parse(await (entry as FileEntry).getData(new TextWriter()))
        rewrite(content)
        await writer.add(entry.filename, new TextReader(JSON.stringify(content)))
        continue
      }
      if (entry.filename !== 'h5p.json') {
        await writer.add(entry.filename, new Uint8ArrayReader(await (entry as FileEntry).getData(new Uint8ArrayWriter())))
        continue
      }
      const manifest = JSON.parse(await (entry as FileEntry).getData(new TextWriter()))
      change(manifest)
      await writer.add('h5p.json', new TextReader(JSON.stringify(manifest)))
    }
  } finally {
    await reader.close()
  }
  return new Uint8Array(await (await writer.close()).arrayBuffer())
}

/** A package of these files alone, by name: one no build here makes, as with a library of its own. */
export async function packageOf(files: Record<string, string>): Promise<Uint8Array> {
  const writer = new ZipWriter(new BlobWriter())
  for (const [name, text] of Object.entries(files)) await writer.add(name, new TextReader(text))
  return new Uint8Array(await (await writer.close()).arrayBuffer())
}

/** Every file of a package by name, as its bytes: for a test that a rewrite kept an entry as it was. */
export async function entriesOf(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const reader = new ZipReader(new Uint8ArrayReader(bytes))
  try {
    const files = new Map<string, Uint8Array>()
    for (const entry of await reader.getEntries()) if (!entry.directory) files.set(entry.filename, await (entry as FileEntry).getData(new Uint8ArrayWriter()))
    return files
  } finally {
    await reader.close()
  }
}
