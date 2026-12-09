/**
 * Refuses to publish until the player's `./plan`, with each name the writer imports (#382), and the normalizer's
 * `./crc32` are on npm: a pin without them fails (#108, #109); compatibility.md does not cover `./plan`.
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { exportsLacking, served, stopUnlessAnswered, waitUntil } from '../../../scripts/published.mjs'

// One wait for both, in CI, where each was published moments before in the same run (#253).
const until = waitUntil()

/**
 * @param {string} folder the package's folder under packages/
 * @param {string} name
 * @param {string} subpath the export the embed package imports
 * @param {string} why what imports it
 * @returns {Promise<{ version: string, exports: any }>}
 */
async function published(folder, name, subpath, why) {
  const { version } = JSON.parse(await readFile(resolve(import.meta.dirname, '..', '..', folder, 'package.json'), 'utf8'))
  const response = await served(`https://registry.npmjs.org/${name.replaceAll('/', '%2f')}/${version}`, `${name}@${version}`, { until })
  stopUnlessAnswered(response, `${name}@${version} on npm`)
  if (!response.ok) {
    console.error(`[${folder}] ${name}@${version} is not on npm (${response.status}). Publish it from packages/${folder} first: the embed package depends on it, for its ${subpath}.`)
    process.exit(1)
  }
  const { exports } = await response.json()
  if (!exports?.[subpath]) {
    console.error(`[${folder}] ${name}@${version} on npm does not export ${subpath}, which ${why} imports: bump its version, publish it, and publish the embed package against that.`)
    process.exit(1)
  }
  console.log(`[${folder}] ${name}@${version} is published, and exports ${subpath}`)
  return { version, exports }
}

const player = '@missing-elements/h5p-offline-player'
const { version, exports } = await published('player', player, './plan', 'the SCORM writer')
const plan = await exportsLacking(resolve(import.meta.dirname, '..'), { name: player, version, subpath: './plan', exports }, { until })
stopUnlessAnswered(plan.response, `${player}@${version}'s ./plan on jsDelivr`)
if (!plan.response.ok) {
  console.error(`[player] jsDelivr does not serve ${player}@${version}'s ./plan (${plan.response.status}), so what it exports cannot be checked: run the publish again once it does.`)
  process.exit(1)
}
if (plan.lacking.length) {
  console.error(`[player] ${player}@${version}'s ./plan does not export ${plan.lacking.join(', ')}, which the SCORM writer imports: bump the player's version, publish it, and publish the embed package against that.`)
  process.exit(1)
}
console.log(`[player] ${player}@${version}'s ./plan exports what the SCORM writer imports`)
await published('normalize', '@missing-elements/h5p-normalize', './crc32', 'the SCORM writer')
