import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * Whether npm serves the versions a package is about to be published against (#253). npm processes
 * a new version first (up to 14 minutes in 1.7.0), so a 404 waits `H5P_PUBLISH_WAIT` minutes.
 */

/** How often a check asks again while it waits. */
const POLL = 30_000

/**
 * How long one request may take, its body included: fetch has none beyond undici's five minutes for
 * the headers, and one request to npm hung that long.
 */
const REQUEST = 30_000

/** @typedef {{ ok: boolean, status: number, json(): Promise<any>, text?(): Promise<string>, body?: { cancel(): Promise<void> } | null }} Answer what a request gives */
/** @typedef {{ ok: boolean, status: number | string, json(): Promise<any> }} Served a response, its body read: parsed, or the text where `text` was asked */

/**
 * When the checks that begin now stop waiting. A script takes it once for all its checks, so it
 * waits `H5P_PUBLISH_WAIT` minutes at most however many versions it asks for.
 * @param {number} [minutes] by default `H5P_PUBLISH_WAIT`, else 0
 */
export const waitUntil = (minutes = Number(process.env.H5P_PUBLISH_WAIT) || 0) => Date.now() + minutes * 60_000

/**
 * The response for `url`, its JSON body read, once it is not a 404, a server error or a request
 * that failed, timed out or could not be read, or the last one when the wait runs out.
 * @param {string} url
 * @param {string} label what is waited for, as the messages name it
 * @param {{ until?: number, minutes?: number, poll?: number, timeout?: number, text?: boolean, fetch?: (url: string, init: { signal: AbortSignal }) => Promise<Answer> }} [options]
 *   `until`, when the wait runs out, by default `waitUntil(minutes)`; `timeout`, a request's, 30 s by default; `text`, the body as text
 * @returns {Promise<Served>}
 */
export async function served(url, label, options = {}) {
  const poll = options.poll ?? POLL
  const get = options.fetch ?? fetch
  const started = Date.now()
  const deadline = options.until ?? waitUntil(options.minutes)
  for (let attempt = 0; ; attempt++) {
    const response = await get(url, { signal: AbortSignal.timeout(options.timeout ?? REQUEST) }).then((answer) => read(answer, options.text)).catch(failed)
    const retry = !response.ok && (typeof response.status !== 'number' || response.status === 404 || response.status >= 500)
    if (!retry || Date.now() + poll > deadline) return response
    if (attempt % 10 === 0) {
      const waited = Math.round((Date.now() - started) / 60_000)
      const left = Math.ceil((deadline - Date.now()) / 60_000)
      console.log(`[published] ${label}: ${response.status}${waited ? ` after ${waited} min` : ''}; waiting up to ${left} min more for it to be served`)
    }
    await new Promise((done) => setTimeout(done, poll))
  }
}

/**
 * A success with its body read as JSON, or as text, so a bad or stalled body is a failed request,
 * asked again; any other answer's body is let go, so its connection does not keep the process up.
 * @param {Answer} response
 * @param {boolean} [text]
 * @returns {Promise<Served>}
 */
async function read(response, text = false) {
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    return { ok: false, status: response.status, json: async () => undefined }
  }
  const data = text ? await response.text?.() : await response.json()
  return { ok: true, status: response.status, json: async () => data }
}

/**
 * A request that failed, timed out or could not be read, as a response whose status says why.
 * @param {any} error
 * @returns {Served}
 */
const failed = (error) => ({
  ok: false,
  status: String(error?.cause?.code ?? (error?.name === 'TimeoutError' ? 'no answer in time' : error?.message) ?? error),
  json: async () => undefined
})

/** @param {string} what @param {number | string} status */
const unchecked = (what, status) =>
  `[published] ${what} could not be checked (${status}), which says nothing about whether it is there: run the publish again.`

/**
 * Stops a check whose request failed with anything but a 404, the one answer that says a version
 * is not served: for any other it says it could not tell, rather than publishing what may be there.
 * @param {Served} response
 * @param {string} what what was asked for, as the message names it
 */
export function stopUnlessAnswered(response, what) {
  if (response.ok || response.status === 404) return
  console.error(unchecked(what, response.status))
  process.exit(1)
}

/**
 * The `workspace:` dependencies of the package in `folder`, not its `devDependencies` (nobody
 * installing it gets those), each at the workspace's version, and whether npm serves it. One wait.
 * @param {string} folder a package's folder, beside the others under packages/
 * @param {Parameters<typeof served>[2]} [options]
 * @returns {Promise<{ name: string, version: string, status: number | string, ok: boolean }[]>}
 */
export async function dependenciesServed(folder, options = {}) {
  const manifest = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'))
  const named = Object.entries({ ...manifest.peerDependencies, ...manifest.optionalDependencies, ...manifest.dependencies })
    .filter(([, range]) => String(range).startsWith('workspace:'))
    .map(([name]) => name)
  if (!named.length) return []
  /** @type {Map<string, string>} */
  const versions = new Map()
  const packages = resolve(folder, '..')
  for (const entry of await readdir(packages, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const other = await readFile(join(packages, entry.name, 'package.json'), 'utf8').then(JSON.parse, () => null)
    if (other?.name) versions.set(other.name, other.version)
  }
  const until = options.until ?? waitUntil(options.minutes)
  const results = []
  for (const name of named) {
    const version = versions.get(name)
    if (!version) throw new Error(`${name} is named by workspace: in ${join(folder, 'package.json')}, but no package beside it has that name`)
    const response = await served(`https://registry.npmjs.org/${name.replaceAll('/', '%2f')}/${version}`, `${name}@${version}`, { ...options, until })
    results.push({ name, version, status: response.status, ok: response.ok })
  }
  return results
}

/**
 * The names the modules in `folder`'s `lib` import from `specifier` by `import { … } from` lines,
 * sorted: what a version published against must export, or the package fails as it loads (#382).
 * @param {string} folder
 * @param {string} specifier
 * @returns {Promise<string[]>}
 */
export async function importedNames(folder, specifier) {
  const quoted = specifier.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  const line = new RegExp(String.raw`\bimport\s*\{([^}]*)\}\s*from\s*['"]${quoted}['"]`, 'g')
  /** @type {Set<string>} */
  const names = new Set()
  for (const file of await readdir(join(folder, 'lib'), { recursive: true })) {
    if (!/\.m?js$/.test(file)) continue
    for (const [, list] of (await readFile(join(folder, 'lib', file), 'utf8')).matchAll(line)) {
      for (const part of list.split(',')) {
        const name = part.trim().split(/\s+as\s+/)[0]
        if (name) names.add(name)
      }
    }
  }
  return [...names].sort()
}

/**
 * The names an esbuild ESM bundle exports, from the `export { … }` it ends with; `null` where it ends
 * with none, since only such a bundle is read so.
 * @param {string} text
 * @returns {string[] | null}
 */
export function bundleExports(text) {
  const block = /\bexport\s*\{([^}]*)\};?\s*$/.exec(text)
  return block ? block[1].split(',').map((part) => part.trim().split(/\s+as\s+/).pop() ?? '').filter(Boolean) : null
}

/**
 * The names `folder`'s modules import from `name`'s `subpath` that `name@version` does not export,
 * read off the bundle jsDelivr serves for it: npm's metadata says only that the subpath is there (#382).
 * @param {string} folder the package about to be published
 * @param {{ name: string, version: string, subpath: string, exports: any }} published `exports`, the version's, from npm
 * @param {Parameters<typeof served>[2]} [options]
 * @returns {Promise<{ response: Served, lacking: string[] }>}
 */
export async function exportsLacking(folder, { name, version, subpath, exports }, options = {}) {
  const target = exports?.[subpath]
  const file = String(typeof target === 'string' ? target : target?.default).replace(/^\.\//, '')
  const response = await served(`https://cdn.jsdelivr.net/npm/${name}@${version}/${file}`, `${name}@${version}/${file} on jsDelivr`, { ...options, text: true })
  if (!response.ok) return { response, lacking: [] }
  const exported = new Set(bundleExports(await response.json()) ?? [])
  return { response, lacking: (await importedNames(folder, `${name}/${subpath.slice(2)}`)).filter((each) => !exported.has(each)) }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const folder = process.cwd()
  const { name: dependent } = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'))
  const results = await dependenciesServed(folder)
  for (const { name, version, status, ok } of results) {
    if (ok) console.log(`[published] ${name}@${version} is on npm`)
    else if (status === 404) console.error(`[published] ${name}@${version} is not on npm (404). Publish it first: ${dependent} depends on it, at that version.`)
    else console.error(unchecked(`${name}@${version} on npm`, status))
  }
  if (results.some((result) => !result.ok)) process.exit(1)
}
