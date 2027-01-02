/**
 * What each content type sent when the sweep last recorded it, and how a run differs from that:
 * the statements in order, a part's verb marked `*`, and each `finished` with its score.
 */

const MODES = ['untrusted', 'trusted']

/** A verb as the report and the record write it: `*` for a part of the content. */
export const verbOf = ({ verb, parent, sub }) => (parent || sub ? `${verb}*` : verb)

export const finishedOf = ({ verb, score }) => (score ? `${verb} ${score[0]}/${score[1]}` : verb)

/** What the record keeps of a play. No times and no version: a pack refresh changes those alone. */
export const sentBy = (play) => ({
  statements: play.statements.map(verbOf).join(', '),
  finished: play.finished.map(finishedOf).join(', ')
})

/**
 * Where `plays` and the record part: `recorded` is null for a play it does not have, `sent` for one
 * it has and a `whole` run did not play. A play with problems is not compared: it fails as itself.
 */
export function differencesFrom(record, plays, { modes = MODES, whole = true } = {}) {
  const found = []
  for (const play of plays) {
    if (play.problems.length > 0) continue
    const recorded = record[play.machineName]?.[play.mode] ?? null
    const sent = sentBy(play)
    if (recorded?.statements === sent.statements && recorded?.finished === sent.finished) continue
    found.push({ machineName: play.machineName, mode: play.mode, recorded, sent })
  }
  if (!whole) return found
  for (const [machineName, byMode] of Object.entries(record)) {
    for (const mode of modes) {
      if (byMode[mode] && !plays.some((play) => play.machineName === machineName && play.mode === mode)) found.push({ machineName, mode, recorded: byMode[mode], sent: null })
    }
  }
  return found
}

/** The record with `differences` taken in, by name, as a run with `--record` writes it. */
export function recordWith(record, differences) {
  const next = structuredClone(record)
  for (const { machineName, mode, sent } of differences) {
    next[machineName] ??= {}
    if (sent) next[machineName][mode] = sent
    else delete next[machineName][mode]
  }
  return Object.fromEntries(Object.entries(next).filter(([, byMode]) => Object.keys(byMode).length > 0).sort(([a], [b]) => a.localeCompare(b)))
}

/** The record as JSON with a line per play, so that a diff reads as the plays that changed. */
export function recordText(record) {
  const types = Object.entries(record).map(([machineName, byMode]) => {
    const plays = MODES.filter((mode) => byMode[mode]).map((mode) => `    "${mode}": { "statements": ${JSON.stringify(byMode[mode].statements)}, "finished": ${JSON.stringify(byMode[mode].finished)} }`)
    return `  ${JSON.stringify(machineName)}: {\n${plays.join(',\n')}\n  }`
  })
  return `{\n${types.join(',\n')}\n}\n`
}

/** A result in words, for the log and the report. */
export const inWords = (result) => (result ? `${result.statements || 'no statements'}; finished: ${result.finished || 'none'}` : null)
