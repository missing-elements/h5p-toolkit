import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The copy of a person's files in their browser (#454), with no browser: a Cache and a storage that
 * hold what they are given, and can be made slow or full.
 */

const CACHE = 'h5p-play-kept-files-v1'
const DAY = 86_400_000

class Held {
  entries = new Map<string, Response>()
  /** Runs before each write, with its address: waits, or throws as a browser with no room does. */
  before: (address: string) => Promise<void> | void = () => {}
  /** Runs before each read, with its address. */
  reading: (address: string) => Promise<unknown> | void = () => {}
  async match(request: string | { url: string }): Promise<Response | undefined> {
    const address = typeof request === 'string' ? request : request.url
    const found = this.entries.get(address)?.clone()
    await this.reading(address)
    return found
  }

  async put(address: string, response: Response): Promise<void> {
    await this.before(address)
    this.entries.set(address, response)
  }

  async delete(address: string | { url: string }): Promise<boolean> {
    return this.entries.delete(typeof address === 'string' ? address : address.url)
  }

  async keys(): Promise<{ url: string }[]> {
    return [...this.entries.keys()].map((url) => ({ url }))
  }

  kinds(): string[] {
    return [...this.entries.keys()].map((address) => /\/kept\/([a-z]+)\//.exec(address)![1]!).sort()
  }
}

let held: Held
let stored: Map<string, string>
/** What the storage does on a write: nothing, or throws as one that is full or shut does. */
let onStore: () => void
/** What the page's module gives. It is read by an address this check does not follow: its types are a browser's. */
interface Kept {
  keeps: () => boolean
  setKeeps: (on: boolean) => void
  keepBuilt: (key: string, files: Record<string, File>, nameOf: (path: string) => string) => Promise<boolean>
  keptFor: (key: string, paths: string[]) => Promise<Record<string, File>>
  keptNamed: (paths: string[], nameOf: (path: string) => string) => Promise<Record<string, File>>
  keepPackage: (mark: string, file: File) => Promise<boolean>
  keptPackage: (mark: string) => Promise<File | null>
  forgetKept: () => Promise<boolean>
  askCopy: () => Promise<boolean>
  canKeep: () => boolean
}
const MODULE = '../play/kept-files'
let kept: Kept

const file = (name: string, bytes: string, lastModified = 1): File => new File([bytes], name, { type: 'image/png', lastModified })
const named = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

beforeEach(async () => {
  held = new Held()
  stored = new Map()
  onStore = () => {}
  vi.stubGlobal('location', { href: 'https://play.test/h5p/play/' })
  vi.stubGlobal('localStorage', {
    get length() { return stored.size },
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { onStore(); stored.set(key, value) },
    removeItem: (key: string) => { onStore(); stored.delete(key) }
  })
  // A copy that is dropped is another from then on: a hand on the old one writes where nothing reads.
  vi.stubGlobal('caches', { open: async (name: string) => { expect(name).toBe(CACHE); return held }, has: async () => false, delete: async () => { held = new Held(); return true } })
  vi.resetModules()
  kept = await import(/* @vite-ignore */ MODULE) as Kept
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the copy of a person\'s files in their browser', () => {
  it('gives a source the files it was built with, and another the file last kept under a name', async () => {
    const photo = file('holiday.png', 'a picture')
    expect(await kept.keepBuilt('one', { 'images/photo.png': photo }, named)).toBe(true)
    expect(held.kinds()).toEqual(['built', 'file', 'name', 'used'])
    const again = (await kept.keptFor('one', ['images/photo.png']))['images/photo.png']!
    expect([again.name, again.type, again.lastModified, await again.text()]).toEqual(['holiday.png', 'image/png', 1, 'a picture'])
    expect(await kept.keptFor('another', ['images/photo.png'])).toEqual({})
    expect(await (await kept.keptNamed(['other/photo.png'], named))['other/photo.png']!.text()).toBe('a picture')
    // Used again, as it came from here: its bytes are not written a second time.
    const writes: string[] = []
    held.before = (address) => void writes.push(address)
    expect(await kept.keepBuilt('one', { 'images/photo.png': again }, named)).toBe(true)
    expect(writes.some((address) => address.includes('/kept/file/'))).toBe(false)
  })

  it('tells two files of one name, size and date apart by their bytes', async () => {
    expect(await kept.keepBuilt('one', { 'photo.png': file('photo.png', 'first!') }, named)).toBe(true)
    expect(await kept.keepBuilt('two', { 'photo.png': file('photo.png', 'second') }, named)).toBe(true)
    expect(await (await kept.keptFor('one', ['photo.png']))['photo.png']!.text()).toBe('first!')
    expect(await (await kept.keptFor('two', ['photo.png']))['photo.png']!.text()).toBe('second')
    expect(held.kinds().filter((kind) => kind === 'file')).toHaveLength(2)
  })

  it('gives no file a card last used more than 30 days ago, and drops it when a card next looks', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    expect(await kept.keepBuilt('one', { 'photo.png': file('photo.png', 'a picture') }, named)).toBe(true)
    expect(await kept.keepPackage('0a1b2c3d', file('rivers.h5p', 'a package'))).toBe(true)
    vi.setSystemTime(Date.now() + 30 * DAY)
    expect(Object.keys(await kept.keptFor('one', ['photo.png']))).toEqual(['photo.png'])
    vi.setSystemTime(Date.now() + 1 * DAY)
    expect(await kept.keptFor('one', ['photo.png'])).toEqual({})
    expect(held.kinds()).toEqual([])
    expect(await kept.keptNamed(['photo.png'], named)).toEqual({})
    expect(await kept.keptPackage('0a1b2c3d')).toBeNull()
  })

  it('keeps nothing once the person unticks, though a keep was under way, and takes back what that wrote', async () => {
    held.before = async (address) => {
      // Unticked in another card while the first file's bytes are written.
      if (address.includes('/kept/file/')) stored.set('h5p-play-keep-files', 'no')
    }
    expect(await kept.keepBuilt('one', { 'fox.png': file('fox.png', 'a fox'), 'owl.png': file('owl.png', 'an owl') }, named)).toBe(false)
    expect(held.kinds()).toEqual([])
    expect(kept.keeps()).toBe(false)
  })

  it('holds the person\'s tick for the page where the browser cannot remember it', async () => {
    expect(kept.keeps()).toBe(true)
    onStore = () => { throw new Error('full') }
    kept.setKeeps(false)
    expect(stored.size).toBe(0)
    expect(kept.keeps()).toBe(false)
    expect(await kept.keepPackage('0a1b2c3d', file('rivers.h5p', 'a package'))).toBe(false)
    kept.setKeeps(true)
    expect(kept.keeps()).toBe(true)
    // Remembered again, the browser's word is the one read: another card's untick holds here too.
    onStore = () => {}
    kept.setKeeps(true)
    stored.set('h5p-play-keep-files', 'no')
    expect(kept.keeps()).toBe(false)
  })

  it('says nothing is kept where the copy was dropped while a keep was under way, in this card or another', async () => {
    let drop: () => Promise<unknown> = () => kept.forgetKept()
    let dropped = false
    held.before = async (address) => {
      if (!address.includes('/kept/file/') || dropped) return
      dropped = true
      await drop()
    }
    expect(await kept.keepPackage('0a1b2c3d', file('rivers.h5p', 'a package'))).toBe(false)
    expect(held.kinds()).toEqual([])
    // Another card's press drops the copy, and this page hears nothing of it.
    dropped = false
    drop = () => (globalThis as unknown as { caches: { delete: (name: string) => Promise<boolean> } }).caches.delete(CACHE)
    held.before = async (address) => {
      if (!address.includes('/kept/file/') || dropped) return
      dropped = true
      await drop()
    }
    expect(await kept.keepPackage('0a1b2c3d', file('rivers.h5p', 'a package'))).toBe(false)
    expect(held.kinds()).toEqual([])
  })

  it('takes back what a keep wrote where the browser had no room for the rest, and leaves what was kept before', async () => {
    expect(await kept.keepBuilt('one', { 'fox.png': file('fox.png', 'a fox') }, named)).toBe(true)
    const before = held.kinds()
    let files = 0
    held.before = (address) => {
      if (address.includes('/kept/file/') && ++files === 2) throw new DOMException('no room', 'QuotaExceededError')
    }
    expect(await kept.keepBuilt('two', { 'owl.png': file('owl.png', 'an owl'), 'hare.png': file('hare.png', 'a hare') }, named)).toBe(false)
    expect(held.kinds()).toEqual(before)
    expect(Object.keys(await kept.keptFor('one', ['fox.png']))).toEqual(['fox.png'])
    expect(await kept.keptFor('two', ['owl.png', 'hare.png'])).toEqual({})
  })

  it('leaves each name and source with the file it had, where a keep that replaces them does not go through', async () => {
    expect(await kept.keepBuilt('one', { 'photo.png': file('photo.png', 'the first') }, named)).toBe(true)
    // The new file and its name are written, and the browser refuses the source's word.
    held.before = (address) => { if (address.includes('/kept/built/')) throw new DOMException('no room', 'QuotaExceededError') }
    expect(await kept.keepBuilt('one', { 'photo.png': file('photo.png', 'the second') }, named)).toBe(false)
    expect(await (await kept.keptFor('one', ['photo.png']))['photo.png']!.text()).toBe('the first')
    expect(await (await kept.keptNamed(['photo.png'], named))['photo.png']!.text()).toBe('the first')
    expect(held.kinds()).toEqual(['built', 'file', 'name', 'used'])
    // Unticked half way: no more is kept, and what was kept before stays until it is forgotten.
    held.before = (address) => { if (address.includes('/kept/built/')) stored.set('h5p-play-keep-files', 'no') }
    expect(await kept.keepBuilt('one', { 'photo.png': file('photo.png', 'the third') }, named)).toBe(false)
    held.before = () => {}
    stored.clear()
    expect(await (await kept.keptFor('one', ['photo.png']))['photo.png']!.text()).toBe('the first')
    expect(await (await kept.keptNamed(['photo.png'], named))['photo.png']!.text()).toBe('the first')
  })

  it('leaves the word another keep wrote meanwhile, and brings back nothing that was forgotten', async () => {
    const other = { address: '', text: '' }
    expect(await kept.keepBuilt('one', { 'photo.png': file('photo.png', 'the first') }, named)).toBe(true)
    // Another card gives the name a file of its own before this keep fails.
    held.before = (address) => {
      if (!address.includes('/kept/built/')) return
      other.address = [...held.entries.keys()].find((each) => each.includes('/kept/name/'))!
      other.text = 'the other card\'s'
      held.entries.set(other.address, new Response(other.text, { headers: { 'x-kept': String(Date.now()) } }))
      throw new DOMException('no room', 'QuotaExceededError')
    }
    expect(await kept.keepBuilt('one', { 'photo.png': file('photo.png', 'the second') }, named)).toBe(false)
    expect(await held.entries.get(other.address)!.clone().text()).toBe(other.text)
    // Forgotten while a keep replaces what was here: the old word does not come back with it.
    held.before = () => {}
    expect(await kept.keepBuilt('one', { 'photo.png': file('photo.png', 'the first') }, named)).toBe(true)
    held.before = async (address) => { if (address.includes('/kept/built/')) await kept.forgetKept() }
    expect(await kept.keepBuilt('one', { 'photo.png': file('photo.png', 'the second') }, named)).toBe(false)
    expect(held.kinds()).toEqual([])
  })

  it('runs one keep at a time, so that one taken back leaves a file another card keeps', async () => {
    // The browser's locks, as the cards that share the copy have them: one runs, the next waits for it.
    let last: Promise<unknown> = Promise.resolve()
    vi.stubGlobal('navigator', { locks: { request: (name: string, run: () => Promise<unknown>) => { expect(name).toBe(CACHE); return last = last.then(run) } } })
    const photo = () => file('photo.png', 'a picture')
    // The first writes the bytes and fails at its source's word, while the second keeps the same file.
    held.before = async (address) => {
      await new Promise((done) => setTimeout(done, 5))
      if (address.endsWith('/kept/built/one')) throw new DOMException('no room', 'QuotaExceededError')
    }
    expect(await Promise.all([kept.keepBuilt('one', { 'photo.png': photo() }, named), kept.keepBuilt('two', { 'photo.png': photo() }, named)])).toEqual([false, true])
    expect(await (await kept.keptFor('two', ['photo.png']))['photo.png']!.text()).toBe('a picture')
  })

  it('takes back a keep of which one file is gone when it is done', async () => {
    held.before = (address) => {
      // The browser drops the first file's bytes while the source's word is written.
      if (address.includes('/kept/built/')) held.entries.delete([...held.entries.keys()].find((each) => each.includes('/kept/file/'))!)
    }
    expect(await kept.keepBuilt('one', { 'fox.png': file('fox.png', 'a fox'), 'owl.png': file('owl.png', 'an owl') }, named)).toBe(false)
    expect(held.kinds()).toEqual([])
  })

  it('gives no file to a look begun before the person forgot them, or unticked', async () => {
    expect(await kept.keepBuilt('one', { 'photo.png': file('photo.png', 'a picture') }, named)).toBe(true)
    expect(await kept.keepPackage('0a1b2c3d', file('rivers.h5p', 'a package'))).toBe(true)
    // Each look has the file in hand when the person acts: it is not given all the same.
    const meanwhile = (act: () => unknown) => { held.reading = async (address) => { if (address.includes('/kept/used/')) await act() } }
    meanwhile(() => stored.set('h5p-play-keep-files', 'no'))
    expect(await kept.keptFor('one', ['photo.png'])).toEqual({})
    stored.clear()
    const before = held
    for (const looked of [() => kept.keptFor('one', ['photo.png']), () => kept.keptNamed(['photo.png'], named), () => kept.keptPackage('0a1b2c3d')]) {
      held = before
      held.reading = () => {}
      expect(Object.keys(await looked() ?? {}).length || await looked()).toBeTruthy()
      meanwhile(() => kept.forgetKept())
      expect(await looked() ?? {}).toEqual({})
    }
  })

  it('offers no tick where the browser has a Cache and gives the page none of it', async () => {
    expect(await kept.askCopy()).toBe(true)
    expect(kept.canKeep()).toBe(true)
    expect(held.kinds()).toEqual([])
    vi.stubGlobal('caches', { has: async () => { throw new DOMException('denied', 'SecurityError') } })
    expect(await kept.askCopy()).toBe(false)
    expect(kept.canKeep()).toBe(false)
    expect(kept.keeps()).toBe(false)
  })

  it('writes nothing of files that weigh more than is kept in all', async () => {
    const heavy = Object.defineProperty(file('film.mp4', 'a film'), 'size', { value: 300_000_000 })
    const other = Object.defineProperty(file('talk.mp4', 'a talk'), 'size', { value: 200_000_001 })
    const writes: string[] = []
    held.before = (address) => void writes.push(address)
    expect(await kept.keepBuilt('one', { 'film.mp4': heavy, 'talk.mp4': other }, named)).toBe(false)
    expect(writes).toEqual([])
  })

  it('drops the files used longest ago where more than 500 MB is kept', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const weighing = (name: string, size: number): File => Object.defineProperty(file(name, name), 'size', { value: size })
    // What is weighed is what was written of each: the size its entry says.
    expect(await kept.keepBuilt('one', { 'first.mp4': weighing('first.mp4', 300_000_000) }, named)).toBe(true)
    vi.setSystemTime(Date.now() + DAY)
    expect(await kept.keepBuilt('two', { 'second.mp4': weighing('second.mp4', 300_000_000) }, named)).toBe(true)
    expect(await kept.keptFor('one', ['first.mp4'])).toEqual({})
    expect(Object.keys(await kept.keptFor('two', ['second.mp4']))).toEqual(['second.mp4'])
  })
})
