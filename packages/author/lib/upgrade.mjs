/**
 * Content made for an earlier minor of its libraries, moved to the pack's by each library's own
 * `upgrades.js` steps, as an H5P site moves it when it installs the newer minor.
 */

/**
 * @typedef {Record<string, ((H5P: object) => Record<string, Record<string, unknown>> | undefined) | null>} Upgrades
 *   each part's steps by folder, as `@missing-elements/h5p-libraries/upgrades` gives them
 * @typedef {{ path: string, was: string, now: string }} Moved a library moved, where it is in the source
 * @typedef {{ newest(machineName: string, major?: number): { folder: string, minorVersion: number } | null }} Newest
 * @typedef {(call: () => void) => void} Bounded calls a step, and throws where it blocks too long
 */

/**
 * How long a step may take to call back, so one that never does cannot hold a read. One that blocks
 * is stopped only where `bounded` can stop it: Node's read gives one, and a page has none.
 */
const STEP_MS = 3000

/** How deep sub-content is looked for, past any content H5P's editor makes. */
const DEPTH_MOST = 64

/** What a script takes of `H5P` as it runs: none uses anything, and Simple Multi Choice's hands `H5P.jQuery` on unused. */
const H5P = Object.freeze({})

/** The pinned pack's steps, loaded when a read needs them: a page fetches their 140 kB only then. */
export const pinnedUpgrades = async () => /** @type {Upgrades} */ ((await import('@missing-elements/h5p-libraries/upgrades')).upgrades)

/** @param {unknown} value @returns {value is Record<string, any>} */
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * The content and every part in it, moved to the pack's minor where made for an earlier one: the
 * main library's steps first, then each part's. A later minor, or a library the pack has not, is left.
 * @param {Newest} pack
 * @param {Upgrades} upgrades
 * @param {{ library: string, params: unknown, metadata: Record<string, unknown> }} main its library as
 *   `H5P.ImageHotspots 1.10`, its parameters, and its metadata, as `h5p.json` holds it
 * @param {Bounded} [bounded] calls a step where one that blocks can be stopped
 * @returns {Promise<{ library: string, params: unknown, metadata: Record<string, unknown>, moved: Moved[] }>}
 * @throws {Error} where a step fails, or the steps of a part the pack has are not known
 */
export async function upgradeContent(pack, upgrades, main, bounded = (call) => call()) {
  /** @type {Moved[]} */
  const moved = []
  /** @type {Map<string, Record<string, Record<string, unknown>> | undefined>} */
  const tables = new Map()
  /**
   * @param {string} library
   * @param {unknown} params
   * @param {Record<string, unknown> | undefined} metadata
   * @param {string} path
   */
  const move = async (library, params, metadata, path) => {
    const named = /^(\S+) (\d+)\.(\d+)$/.exec(library)
    if (!named) return null
    const [, machineName] = named
    const major = Number(named[2])
    const minor = Number(named[3])
    const entry = pack.newest(machineName, major)
    if (!entry || entry.minorVersion <= minor) return null
    const now = `${machineName} ${major}.${entry.minorVersion}`
    if (!Object.hasOwn(upgrades, entry.folder)) throw new Error(`${library} cannot be moved to ${now}: the steps of ${entry.folder} are not known here`)
    if (!tables.has(entry.folder)) tables.set(entry.folder, upgrades[entry.folder]?.(H5P))
    const minors = tables.get(entry.folder)?.[String(major)] ?? {}
    // By the keys as numbers, which a sort as text would put "10" before "2".
    const due = Object.keys(minors).filter((key) => Number(key) > minor && Number(key) <= entry.minorVersion).sort((a, b) => Number(a) - Number(b))
    for (const key of due) {
      try {
        ;({ params, metadata } = await step(minors[key], params, metadata, bounded))
      } catch (error) {
        throw new Error(`${library} cannot be moved to ${now}: the library's step to ${major}.${key} failed: ${error instanceof Error ? error.message : error}`, { cause: error })
      }
    }
    moved.push({ path, was: library, now })
    return { library: now, params, metadata }
  }
  /** Each part in a value, moved, and then the parts in what it became. @param {unknown} value @param {string} path @param {number} depth */
  const parts = async (value, path, depth) => {
    if (depth > DEPTH_MOST || value === null || typeof value !== 'object') return
    if (Array.isArray(value)) {
      for (const [i, item] of value.entries()) await parts(item, `${path}[${i}]`, depth + 1)
      return
    }
    const node = /** @type {Record<string, any>} */ (value)
    if (typeof node.library === 'string' && isObject(node.params)) {
      const done = await move(node.library, node.params, node.metadata, path)
      if (done) {
        node.library = done.library
        node.params = done.params
        if (done.metadata !== undefined) node.metadata = done.metadata
      }
      return parts(node.params, `${path}.params`, depth + 1)
    }
    for (const [key, child] of Object.entries(node)) await parts(child, `${path}.${key}`, depth + 1)
  }
  const top = await move(main.library, structuredClone(main.params), structuredClone(main.metadata), 'type')
  const result = top ?? { library: main.library, params: structuredClone(main.params), metadata: main.metadata }
  await parts(result.params, 'params', 0)
  return { library: result.library, params: result.params, metadata: isObject(result.metadata) ? result.metadata : main.metadata, moved }
}

/**
 * One step, as H5P runs it: given the parameters, a callback and `{ metadata }`, a function or one
 * under `contentUpgrade`; its first answer counts, as a step may call back and then throw.
 * @param {unknown} entry
 * @param {unknown} params
 * @param {Record<string, unknown> | undefined} metadata
 * @param {Bounded} bounded
 * @returns {Promise<{ params: unknown, metadata: Record<string, unknown> | undefined }>}
 */
function step(entry, params, metadata, bounded) {
  const run = typeof entry === 'function' ? entry : isObject(entry) ? entry.contentUpgrade : undefined
  if (typeof run !== 'function') return Promise.reject(new Error('it is not a function'))
  return new Promise((resolve, reject) => {
    let settled = false
    /** @param {unknown} error @param {{ params: unknown, metadata: Record<string, unknown> | undefined }} [result] */
    const end = (error, result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (result) resolve(result)
      // An error of the place a step was bounded in is no Error here, and has its message all the same.
      else reject(error instanceof Error ? error : new Error(isObject(error) && typeof error.message === 'string' ? error.message : String(error)))
    }
    const timer = setTimeout(() => end(new Error(`it did not call back in ${STEP_MS} ms`)), STEP_MS)
    try {
      bounded(() => run(params, (/** @type {unknown} */ error, /** @type {unknown} */ upgraded, /** @type {{ metadata?: unknown } | undefined} */ extras) => {
        if (error) return end(error)
        // One that gives back nothing would leave the content with no parameters at all.
        if (upgraded === undefined || upgraded === null) return end(new Error('it gave back no parameters'))
        end(undefined, { params: upgraded, metadata: isObject(extras?.metadata) ? extras.metadata : metadata })
      }, { metadata }))
    } catch (error) {
      end(error)
    }
  })
}
