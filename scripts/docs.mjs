#!/usr/bin/env node
// Holds the docs to what a script can read from the code, and exits with 1 on a miss: design/build.md.
// Usage: node scripts/docs.mjs [--changed [commit] | --all [doc...]]   (those two list what a reader goes through)
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const REPO = 'missing-elements/h5p-toolkit'
// The repository's name until it was renamed. The npm package keeps the word, after an `@`.
const OLD_REPO = new RegExp(`(?<!@)${['missing-elements', 'h5p-offline-player'].join('/')}`)
// Others' code, what a build or the pack writes, and a record of the past: not held to the code.
const SKIPPED = /(^|\/)(node_modules|dist|dist-demo|vendor|public|cmi5-catapult|parts|staged)\/|(^|\/)(pnpm-lock\.yaml|CHANGELOG\.md|CODE_OF_CONDUCT\.md)$/
const TEXT = /\.(md|json|ya?ml|html|ts|mts|mjs|cjs|js|css|txt|svg|webmanifest)$/
// The docs written for people integrating the packages: each names its sources in docs.json.
const GUIDE = /^(README|ACCESSIBILITY|SECURITY|CONTRIBUTING)\.md$|^docs\/|^packages\/[^/]+\/(README|NOTICE)\.md$|^skills\//
const MAP = 'scripts/docs.json'
const LISTS = ['README.md', 'SECURITY.md', '.github/ISSUE_TEMPLATE/bug_report.yml', '.github/ISSUE_TEMPLATE/feature_request.yml']
// pnpm's own commands, which need no script. `test` and `start` run a script, so they are not here.
const BUILTIN = new Set('add approve-builds audit config create dedupe deploy dlx env exec fetch import init install i link list ls outdated pack patch prune publish rebuild remove rm root setup store unlink update up why'.split(' '))
// Every command takes these two, and a README need not say so.
const EVERYWHERE = new Set(['--help', '--version'])
const WORDS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ')

/** @param {string[]} args */
const git = (...args) => execFileSync('git', ['-C', root, '-c', 'core.quotepath=off', ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean)
/** @param {string} file */
const read = (file) => readFileSync(join(root, file), 'utf8')
/** @param {string} file */
const json = (file) => JSON.parse(read(file))

// Untracked files count too, so a doc can link to a file the same change adds.
const all = git('ls-files', '--cached', '--others', '--exclude-standard').filter((file) => existsSync(join(root, file)))
const files = all.filter((file) => !SKIPPED.test(file))
const docs = files.filter((file) => file.endsWith('.md'))
const exists = new Set(all)
const folders = new Set(all.flatMap((file) => file.split('/').slice(0, -1).map((_, at, parts) => parts.slice(0, at + 1).join('/'))).concat(''))

/** @type {string[]} */
const misses = []
/** @param {string} file @param {number} at @param {string} message */
const miss = (file, at, message) => misses.push(`${file}${at ? `:${at}` : ''}: ${message}`)

/**
 * A doc's lines, each with whether it is in a fenced block, where a link or a heading is an example.
 * @param {string} text
 */
function lines(text) {
  let fence = ''
  return text.split('\n').map((line, index) => {
    const mark = /^\s*(```|~~~)/.exec(line)?.[1] ?? ''
    const code = fence !== '' || mark !== ''
    if (mark && !fence) fence = mark
    else if (mark && mark === fence) fence = ''
    return { line, at: index + 1, code }
  })
}

/**
 * A path of `docs.json` as a test of a file: `*` stands for one name, and a path ending in `/` for
 * all below it.
 * @param {string} path
 */
function within(path) {
  const pattern = new RegExp(`^${path.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}${path.endsWith('/') ? '' : '$'}`)
  return (/** @type {string} */ file) => pattern.test(file)
}

const packages = files.filter((file) => /^packages\/[^/]+\/package\.json$/.test(file)).map((file) => ({ folder: file.split('/')[1], ...json(file) }))
const apps = files.filter((file) => /^apps\/[^/]+\/package\.json$/.test(file)).map((file) => ({ folder: file.split('/')[1], ...json(file) }))
/** @type {Map<string, Record<string, string>>} */
const scripts = new Map([['', json('package.json').scripts], ...[...packages, ...apps].map((each) => /** @type {[string, Record<string, string>]} */ ([each.name, each.scripts ?? {}]))])
/** @type {Record<string, string[]>} */
// The map moved is a message, not a stack trace, as for every file the checks read by name.
const sources = existsSync(join(root, MAP)) ? json(MAP) : refuse(`${MAP} is gone, and this script reads it: bring the script up to date.`)

// ---- Links: every link into this repository reaches a file, and its fragment a heading there.

const OWN = new RegExp(`^https://(?:github\\.com/${REPO}(?:/(?:blob|tree|raw)/main(?:/([^#?]*))?)?|raw\\.githubusercontent\\.com/${REPO}/(?:refs/heads/)?main/([^#?]*))(?:\\?[^#]*)?(?:#(.*))?$`)

/**
 * Where a link leads in this repository, or `null` for one that leaves it.
 * @param {string} from @param {string} link
 */
function pointsAt(from, link) {
  const own = OWN.exec(link)
  if (own) return { path: (own[1] ?? own[2] ?? '').replace(/\/$/, ''), fragment: own[3] ?? '' }
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(link)) return null
  const [path, fragment = ''] = link.split('#')
  // GitHub reads a path that starts with `/` from the repository's root.
  const to = path === '' ? from : posix.normalize(posix.join(path.startsWith('/') ? '' : posix.dirname(from), decodeURIComponent(path.split('?')[0]))).replace(/^\/|\/$/g, '')
  return { path: to === '.' ? '' : to, fragment }
}

/** @type {Map<string, Set<string>>} */
const headings = new Map()
/**
 * The fragments a doc answers to: its headings as GitHub names them, and any id it sets.
 * @param {string} doc
 */
function anchors(doc) {
  let found = headings.get(doc)
  if (found) return found
  found = new Set()
  /** @type {Map<string, number>} */
  const seen = new Map()
  for (const { line, code } of lines(read(doc))) {
    for (const [, id] of line.matchAll(/\b(?:id|name)="([^"]+)"/g)) found.add(id.toLowerCase())
    const heading = code ? null : /^ {0,3}#{1,6}\s+(.+?)\s*#*$/.exec(line)
    if (!heading) continue
    const slug = heading[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-')
    const count = seen.get(slug) ?? 0
    seen.set(slug, count + 1)
    found.add(count ? `${slug}-${count}` : slug)
  }
  headings.set(doc, found)
  return found
}

function checkLinks() {
  for (const doc of docs) {
    for (const { line, at, code } of lines(read(doc))) {
      if (code) continue
      // A link written as code is an example of one.
      for (const found of line.replace(/`[^`]*`/g, '``').matchAll(/\]\(\s*<?([^)\s>]+)>?[^)]*\)|\b(?:src|href)="([^"]+)"|^\s*\[[^\]]+\]:\s*(\S+)/g)) {
        const link = found[1] ?? found[2] ?? found[3]
        const to = pointsAt(doc, link)
        if (!to) continue
        const folder = folders.has(to.path)
        if (!folder && !exists.has(to.path)) {
          miss(doc, at, `links to ${link}, and there is no ${to.path}`)
          continue
        }
        const readme = posix.join(to.path, 'README.md')
        const target = !folder ? to.path : exists.has(readme) ? readme : ''
        // GitHub gives a folder's page the fragment `readme`, whatever the README's headings.
        if (!to.fragment || !target.endsWith('.md') || (folder && to.fragment === 'readme')) continue
        let heading = to.fragment
        try {
          heading = decodeURIComponent(to.fragment)
        } catch {
          // A fragment such as `#%` that no decoding reads: no heading has it, so it is a miss below.
        }
        if (!anchors(target).has(heading.toLowerCase())) miss(doc, at, `links to ${link}, and ${target} has no heading for #${to.fragment}`)
      }
    }
  }
}

// ---- Names: the repository's old name is gone, and every package is in every list of them.

function checkNames() {
  for (const file of files) {
    if (!TEXT.test(file)) continue
    read(file).split('\n').forEach((line, index) => {
      if (OLD_REPO.test(line)) miss(file, index + 1, `names the repository as it was: it is ${REPO}`)
    })
  }
  // The extension is listed by its marketplace name, which its package's `displayName` begins with.
  const label = (/** @type {{ name: string, displayName?: string }} */ each) => each.displayName?.replace(/ by .*$/, '') ?? each.name.replace(/^@[^/]+\//, '')
  for (const list of LISTS) {
    const text = read(list)
    for (const each of packages) {
      if (!new RegExp(`(?<![\\w-])${label(each)}(?![\\w-])`).test(text)) miss(list, 0, `does not list ${label(each)}, which is packages/${each.folder}`)
    }
  }
  const agents = read('AGENTS.md')
  for (const each of [...packages.map((one) => `packages/${one.folder}/`), ...apps.map((one) => `apps/${one.folder}/`)]) {
    if (!agents.includes(each)) miss('AGENTS.md', 0, `does not say what ${each} is`)
  }
  for (const doc of docs) {
    for (const { line, at } of lines(read(doc))) {
      const counted = /\b(\w+) packages and (\w+) apps\b/.exec(line)
      if (!counted || !WORDS.includes(counted[1]) || !WORDS.includes(counted[2])) continue
      if (counted[1] !== WORDS[packages.length] || counted[2] !== WORDS[apps.length]) miss(doc, at, `counts ${counted[1]} packages and ${counted[2]} apps: there are ${packages.length} and ${apps.length}`)
    }
  }
}

// ---- Commands: every `pnpm` script, `npx` package and skill a doc names is there to run.

/** The name of the package a folder holds, `''` for the root, else the folder as written. */
function packageIn(/** @type {string} */ folder) {
  const path = posix.normalize(folder).replace(/\/$/, '')
  if (path === '.') return ''
  const kind = path.split('/')[0]
  return (kind === 'packages' ? packages : kind === 'apps' ? apps : []).find((each) => path === `${kind}/${each.folder}`)?.name ?? folder
}

/**
 * The script a `pnpm` command line runs, and in which package: past its own options.
 * @param {string[]} words
 */
function scriptOf(words) {
  let from = ''
  let every = false
  for (let at = 0; at < words.length; at++) {
    const [word, joined] = /^(--filter|--dir)=(.*)$/.exec(words[at])?.slice(1) ?? [words[at]]
    if (word === '--filter' || word === '-F') from = joined ?? words[++at] ?? ''
    else if (word === '-C' || word === '--dir') from = packageIn(joined ?? words[++at] ?? '')
    else if (word === '-r' || word === '--recursive') every = true
    else if (!word.startsWith('-')) return { from, every, name: word === 'run' ? (words[at + 1] ?? '') : word }
  }
  return null
}

function checkCommands() {
  const commands = new Set(packages.filter((each) => each.bin).map((each) => each.name))
  for (const doc of docs) {
    // A package's own doc runs that package's scripts too, and design/ speaks of any package's.
    const [kind, folder] = doc.split('/')
    const own = (kind === 'packages' ? packages : kind === 'apps' ? apps : []).find((each) => each.folder === folder)?.scripts ?? {}
    for (const { line, at, code } of lines(read(doc))) {
      // In a block, the line up to its comment; in prose, only what is written as code.
      const written = code ? [line.replace(/\s#.*$/, '')] : [...line.matchAll(/`([^`]+)`/g)].map((span) => span[1])
      for (const text of written) {
        for (const [, rest] of text.matchAll(/(?:^|&&|;|\|\||\$\()\s*(?:\$\s+)?(?:[A-Z][A-Z0-9_]*=\S*\s+)*pnpm\s+([^&;|]*)/g)) {
          const run = scriptOf(rest.trim().split(/\s+/))
          if (!run || !/^[a-z][\w:-]*$/.test(run.name) || BUILTIN.has(run.name)) continue
          // A filter that selects by path or by change names no one package to look in.
          if (run.from && !scripts.has(run.from)) {
            if (/^[@\w/-]+$/.test(run.from)) miss(doc, at, `runs a script of ${run.from}, and no package has that name`)
            continue
          }
          const anywhere = run.every || (!run.from && doc.startsWith('design/'))
          const known = anywhere ? [...scripts.values()].some((each) => run.name in each) : run.name in (scripts.get(run.from) ?? {}) || (!run.from && run.name in own)
          if (!known) miss(doc, at, `runs \`pnpm ${run.name}\`, which is no script of ${anywhere ? 'any package' : run.from || 'the root package.json'}`)
        }
      }
      for (const [, name] of line.matchAll(/(@missing-elements\/h5p-[a-z0-9][a-z0-9-]*)/g)) {
        if (!scripts.has(name)) miss(doc, at, `names ${name}, and no package has that name`)
      }
      for (const [, name] of line.matchAll(/\bnpx\s+(?:-\S+\s+)*(@missing-elements\/h5p-[a-z0-9][a-z0-9-]*)/g)) {
        if (scripts.has(name) && !commands.has(name)) miss(doc, at, `runs ${name} with npx, which has no command`)
      }
      if (!line.includes(REPO)) continue
      for (const [, name] of line.matchAll(/--skill[ =]([a-z0-9][a-z0-9-]*)/g)) {
        if (!exists.has(`skills/${name}/SKILL.md`)) miss(doc, at, `installs the skill ${name}, and skills/ has none by that name`)
      }
    }
  }
}

// ---- Options: a command's README and its usage text name the same options.

/** @param {string} text */
const flags = (text) => new Set([...text.matchAll(/(?<![\w-])--[a-z][a-z0-9-]*/g)].map((found) => found[0]))

function checkOptions() {
  for (const each of packages) {
    for (const bin of Object.values(typeof each.bin === 'string' ? { [each.name]: each.bin } : (each.bin ?? {}))) {
      const file = posix.join('packages', each.folder, bin)
      const readme = `packages/${each.folder}/README.md`
      // The usage text is read, not printed: a command may need a build before it runs.
      const usage = [...read(file).matchAll(/`(?:[^`\\]|\\.)*`/gs)].map((found) => found[0]).filter((text) => text.includes('Usage:')).join('\n')
      if (!usage) miss(file, 0, `has no usage text ${MAP.replace('.json', '.mjs')} can read: bring the script up to date`)
      const taken = flags(usage)
      const said = flags(read(readme))
      for (const flag of taken) {
        if (!EVERYWHERE.has(flag) && !said.has(flag)) miss(readme, 0, `says nothing of ${flag}, which ${file} takes`)
      }
      for (const { line, at } of lines(read(readme))) {
        // A table row's first cell is the option it describes, a short form before it or not.
        const cell = /^\|\s*(`-[^|]*)\|/.exec(line)?.[1] ?? ''
        for (const flag of usage ? flags(cell) : []) {
          if (!taken.has(flag)) miss(readme, at, `lists ${flag}, which ${file} does not take`)
        }
      }
    }
  }
}

// ---- Numbers and names the code states: sizes of the pack, and what the element answers to.

function checkFacts() {
  /** @type {{ size: number, installOnly?: boolean }[]} */
  const parts = json('packages/libraries/parts/index.json').libraries
  const megabytes = (/** @type {number} */ bytes) => `${(bytes / 1e6).toFixed(1)} MB`
  const sum = (/** @type {{ size: number }[]} */ list) => list.reduce((total, part) => total + part.size, 0)
  const facts = [
    { says: megabytes(sum(parts.filter((part) => !part.installOnly))), what: 'the size of the pack a player reads', where: ['docs/libraries.md', 'packages/embed/bin/h5p-embed.mjs'] },
    { says: megabytes(sum(parts.filter((part) => part.installOnly))), what: 'the size of the libraries only an H5P site installs', where: ['docs/libraries.md'] },
    { says: megabytes(statSync(join(root, 'packages/libraries/libraries.h5p')).size), what: 'the size of libraries.h5p', where: ['docs/libraries.md'] }
  ]
  for (const { says, what, where } of facts) {
    for (const file of where) {
      // Whole: 1.2 MB is not said by a line that says 11.2 MB.
      if (!new RegExp(`(?<![\\d.])${says.replace('.', '\\.')}`).test(read(file))) miss(file, 0, `does not say ${says}, ${what}`)
    }
  }

  // A doc or a page that pins a package of ours names the version its package.json has: the bump
  // changes both in one commit.
  const versions = new Map(packages.map((each) => [each.name, each.version]))
  for (const file of files) {
    if (!TEXT.test(file)) continue
    read(file).split('\n').forEach((line, index) => {
      for (const [, name, pinned] of line.matchAll(/(@missing-elements\/h5p-[a-z0-9-]+)@(\d+\.\d+\.\d+)(?![\w.-])/g)) {
        const version = versions.get(name)
        if (version && pinned !== version) miss(file, index + 1, `pins ${name} at ${pinned}, and its package.json has ${version}`)
      }
    })
  }

  const element = 'packages/player/src/h5p-offline-player.ts'
  const protocol = 'packages/player/src/shared/protocol.ts'
  /** The names in a union of strings; a union that has moved is a miss, not a pass. */
  const union = (/** @type {string} */ file, /** @type {RegExp} */ pattern, /** @type {string} */ what) => {
    const found = pattern.exec(read(file))
    if (!found) miss(file, 0, `has no ${what} ${MAP.replace('.json', '.mjs')} can read: bring the script up to date`)
    return [...(found?.[1] ?? '').matchAll(/'([^']+)'/g)].map((name) => [what, name[1]])
  }
  const named = [
    ...[...read(element).matchAll(/(?:get|has)Attribute\('([a-z-]+)'\)/g)].map((found) => ['attribute', found[1]]),
    ...union(element, /export type PlayerState =([^\n]+)/, 'state'),
    ...union(element, /\bphase: ('[^\n]+)/, 'progress phase'),
    ...union(protocol, /export type ErrorCode =((?:\s*\|\s*'[^']+')+)/, 'error code')
  ]
  const api = read('docs/api.md')
  for (const [what, name] of named) {
    if (!api.includes(`\`${name}\``)) miss('docs/api.md', 0, `says nothing of the ${what} \`${name}\`, which the element has`)
  }
}

// ---- The map: every guide names the code it describes, and every path in the map is there.

function checkMap() {
  for (const [doc, from] of Object.entries(sources)) {
    if (!docs.some(within(doc))) miss(MAP, 0, `names ${doc}, and there is no such doc`)
    for (const path of from) {
      if (!all.some(within(path))) miss(MAP, 0, `gives ${doc} the source ${path}, and there is none`)
    }
  }
  const mapped = Object.keys(sources).map(within)
  for (const doc of docs) {
    if (GUIDE.test(doc) && !mapped.some((test) => test(doc))) miss(doc, 0, `has no sources in ${MAP}: name the code it describes`)
  }
}

/**
 * Each source changed since `since`, the work not yet committed included, with the command that
 * shows its change and the docs that describe it: what a reader goes through.
 * @param {string} since
 */
function changedSources(since) {
  const added = new Set(git('ls-files', '--others', '--exclude-standard'))
  // A test says what the code should do, and the code what it does: only the code calls for a read.
  const changed = [...new Set([...git('diff', '--name-only', since), ...added])].filter((file) => !/\.test\.|(^|\/)tests?\//.test(file))
  return changed
    .map((file) => ({
      file,
      shown: added.has(file) ? 'new file: read it whole' : `git diff ${since} -- ${file}`,
      read: docs.filter((doc) => doc !== file && Object.entries(sources).some(([key, from]) => within(key)(doc) && from.some((path) => within(path)(file))))
    }))
    .filter((each) => each.read.length > 0)
}

/** @param {string} message */
function refuse(message) {
  console.error(message)
  process.exit(2)
}

const [flag, ...named] = process.argv.slice(2)
if (flag === '--changed') {
  /** @type {string[]} */
  let since = []
  // No origin/main, as in a checkout of one commit: HEAD in its place would leave the commits out unseen.
  try {
    since = git('merge-base', named[0] ?? 'origin/main', 'HEAD')
  } catch {
    since = refuse(named[0] ? `No commit is named ${named[0]}.` : 'No origin/main here: name the commit the change starts from, or HEAD for the work not yet committed.')
  }
  const from = since[0].slice(0, 12)
  const reading = changedSources(from)
  for (const { file, shown, read } of reading) console.log(`${file}\n  its change: ${shown}\n${read.map((doc) => `  - ${doc}`).join('\n')}`)
  if (!reading.length) console.log(`No doc's sources changed since ${from}.`)
} else if (flag === '--all') {
  // A doc named is its own entry, or every entry below a folder named.
  const names = (/** @type {string} */ name) => (/** @type {[string, string[]]} */ [doc]) => doc.startsWith(name) || within(doc)(name)
  const unknown = named.filter((name) => !Object.entries(sources).some(names(name)))
  if (unknown.length) refuse(`${MAP} has no doc named ${unknown.join(' or ')}.`)
  const listed = Object.entries(sources).filter((entry) => !named.length || named.some((name) => names(name)(entry)))
  for (const [doc, from] of listed) console.log(`${doc}: ${from.join(', ')}`)
} else if (flag) {
  refuse(`Usage: node scripts/docs.mjs [--changed [commit] | --all [doc...]]`)
} else {
  for (const check of [checkLinks, checkNames, checkCommands, checkOptions, checkFacts, checkMap]) {
    // A file a check reads by name has moved: a miss that names it, not a stack trace.
    try {
      check()
    } catch (error) {
      const gone = /** @type {NodeJS.ErrnoException} */ (error)
      if (gone.code !== 'ENOENT' || !gone.path) throw error
      miss(posix.relative(root, gone.path), 0, `is gone, and ${MAP.replace('.json', '.mjs')} reads it: bring the script up to date`)
    }
  }
  for (const line of misses) console.log(line)
  if (misses.length) {
    console.error(`${misses.length} ${misses.length === 1 ? 'place' : 'places'} where a doc and the code disagree. The code settles it: change the doc.`)
    process.exit(1)
  }
}
