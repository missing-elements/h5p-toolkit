/**
 * Refuses to publish while what the package pins is not on npm, else it fails to install or load: the pack, the player's
 * `./plan` with each name imported from it (#108, #382), the normalizer's `./crc32`; `./mp4` is a floor (#218).
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { exportsLacking, served, stopUnlessAnswered, waitUntil } from '../../../scripts/published.mjs'

const packages = resolve(import.meta.dirname, '..', '..')
/** @param {string} directory */
const versionOf = async (directory) => JSON.parse(await readFile(resolve(packages, directory, 'package.json'), 'utf8')).version

// One wait for all four, in CI, where each was published moments before in the same run (#253).
const until = waitUntil()

const version = await versionOf('libraries')
const response = await served(`https://registry.npmjs.org/@missing-elements%2fh5p-libraries/${version}`, `@missing-elements/h5p-libraries@${version}`, { until })
stopUnlessAnswered(response, `@missing-elements/h5p-libraries@${version} on npm`)
if (!response.ok) {
  console.error(`[library-pack] @missing-elements/h5p-libraries@${version} is not on npm (${response.status}). Publish it from packages/libraries first: the author package pins it.`)
  process.exit(1)
}
if (!(await response.json()).exports?.['./upgrades']) {
  console.error(`[library-pack] @missing-elements/h5p-libraries@${version} on npm does not export ./upgrades, which a read imports: bump the pack's version, publish it, and publish the author package against that.`)
  process.exit(1)
}
const index = await served(`https://cdn.jsdelivr.net/npm/@missing-elements/h5p-libraries@${version}/parts/index.json`, `h5p-libraries@${version}/parts/index.json on jsDelivr`, { until })
stopUnlessAnswered(index, `h5p-libraries@${version}/parts/index.json on jsDelivr`)
const local = await readFile(resolve(packages, 'libraries', 'parts', 'index.json'), 'utf8')
const same = index.ok && JSON.stringify((await index.json()).libraries) === JSON.stringify(JSON.parse(local).libraries)
if (!same) {
  console.error(
    `[library-pack] @missing-elements/h5p-libraries@${version} on jsDelivr ${index.ok ? 'has another parts/index.json than' : 'has no parts/index.json, unlike'} this checkout: ` +
      'publish the pack from this checkout, under a new version.'
  )
  process.exit(1)
}
console.log(`[library-pack] @missing-elements/h5p-libraries@${version} is published, with this checkout's index`)

const player = await versionOf('player')
const published = await served(`https://registry.npmjs.org/@missing-elements%2fh5p-offline-player/${player}`, `@missing-elements/h5p-offline-player@${player}`, { until })
stopUnlessAnswered(published, `@missing-elements/h5p-offline-player@${player} on npm`)
if (!published.ok) {
  console.error(`[player] @missing-elements/h5p-offline-player@${player} is not on npm (${published.status}). Publish it from packages/player first: the author package pins it, for its ./plan.`)
  process.exit(1)
}
const { exports } = await published.json()
if (!exports?.['./plan']) {
  console.error(`[player] @missing-elements/h5p-offline-player@${player} on npm does not export ./plan, which the build imports: bump the player's version, publish it, and publish the author package against that.`)
  process.exit(1)
}
const plan = await exportsLacking(resolve(packages, 'author'), { name: '@missing-elements/h5p-offline-player', version: player, subpath: './plan', exports }, { until })
stopUnlessAnswered(plan.response, `@missing-elements/h5p-offline-player@${player}'s ./plan on jsDelivr`)
if (!plan.response.ok) {
  console.error(`[player] jsDelivr does not serve @missing-elements/h5p-offline-player@${player}'s ./plan (${plan.response.status}), so what it exports cannot be checked: run the publish again once it does.`)
  process.exit(1)
}
if (plan.lacking.length) {
  console.error(`[player] @missing-elements/h5p-offline-player@${player}'s ./plan does not export ${plan.lacking.join(', ')}, which the author package imports: bump the player's version, publish it, and publish the author package against that.`)
  process.exit(1)
}
console.log(`[player] @missing-elements/h5p-offline-player@${player} is published, and its ./plan exports what the author package imports`)

const normalize = await versionOf('normalize')
// The first with `faststartPlan` in `./mp4`. The range published is from packages/normalize's
// version, so one below this would let the author install beside a normalizer without it.
const NORMALIZER_FLOOR = [1, 5, 0]
const parts = normalize.split('.').map((/** @type {string} */ part) => Number.parseInt(part, 10))
// The first part that differs decides, and a version that is no three numbers is below any.
const differs = NORMALIZER_FLOOR.findIndex((floor, i) => parts[i] !== floor)
if (differs !== -1 && !(parts[differs] > NORMALIZER_FLOOR[differs])) {
  console.error(`[normalize] packages/normalize is ${normalize}, and the page's build imports faststartPlan from its ./mp4, new in ${NORMALIZER_FLOOR.join('.')}: bump the normalizer to that, publish it, and publish the author package against it.`)
  process.exit(1)
}
const normalizer = await served(`https://registry.npmjs.org/@missing-elements%2fh5p-normalize/${normalize}`, `@missing-elements/h5p-normalize@${normalize}`, { until })
stopUnlessAnswered(normalizer, `@missing-elements/h5p-normalize@${normalize} on npm`)
if (!normalizer.ok) {
  console.error(`[normalize] @missing-elements/h5p-normalize@${normalize} is not on npm (${normalizer.status}). Publish it from packages/normalize first: the author package depends on it, for its ./crc32.`)
  process.exit(1)
}
if (!(await normalizer.json()).exports?.['./crc32']) {
  console.error(`[normalize] @missing-elements/h5p-normalize@${normalize} on npm does not export ./crc32, which the page's build imports: bump the normalizer's version, publish it, and publish the author package against that.`)
  process.exit(1)
}
console.log(`[normalize] @missing-elements/h5p-normalize@${normalize} is published, and exports ./crc32`)
