import { describe, expect, it } from 'vitest'
import { differencesFrom, recordText, recordWith } from '../scripts/lib/sweep-record.mjs'

/** How the sweep holds a run to `sweep-record.json`: what counts as a difference, and what `--record` writes. */

const statement = (verb: string, score: [number, number] | null = null, of: { parent?: boolean; sub?: boolean } = {}) => ({ verb, score, parent: false, sub: false, ...of })

/** A play as the sweep's report has it. `finished` is an event of its own, and may carry no score. */
function play(
  machineName: string,
  mode: string,
  { statements = [statement('attempted'), statement('answered', [1, 3])], finished = [statement('answered', [1, 3])], problems = [] as string[] } = {}
) {
  return { machineName, mode, statements, finished, problems }
}

const sent = { statements: 'attempted, answered', finished: 'answered 1/3' }
const both = [play('H5P.Blanks', 'untrusted'), play('H5P.Blanks', 'trusted')]
const record = { 'H5P.Blanks': { untrusted: sent, trusted: sent } }

describe("the sweep's record", () => {
  it('finds nothing in a run that sent what is recorded', () => {
    expect(differencesFrom(record, both)).toEqual([])
  })

  it('names the type, the mode and both results when the order, a part or a score changed', () => {
    const changed = (what: Parameters<typeof play>[2]) => differencesFrom(record, [play('H5P.Blanks', 'untrusted', what), both[1]])

    expect(changed({ statements: [statement('answered', [1, 3]), statement('attempted')] })).toEqual([
      { machineName: 'H5P.Blanks', mode: 'untrusted', recorded: sent, sent: { statements: 'answered, attempted', finished: 'answered 1/3' } }
    ])
    expect(changed({ statements: [statement('attempted', null, { parent: true }), statement('answered', [1, 3])] })[0].sent?.statements).toBe('attempted*, answered')
    expect(changed({ finished: [statement('answered', [0, 3])] })[0].sent?.finished).toBe('answered 0/3')
  })

  it('tells a `finished` with no score from one with a score, and from none', () => {
    const finished = (events: ReturnType<typeof statement>[]) => differencesFrom({}, [play('H5P.Blanks', 'untrusted', { finished: events })])[0].sent?.finished

    expect(finished([statement('completed')])).toBe('completed')
    expect(finished([statement('completed', [0, 0]), statement('completed')])).toBe('completed 0/0, completed')
    expect(finished([])).toBe('')
  })

  it('reports a play with no record, and a recorded type the pack no longer has', () => {
    expect(differencesFrom({}, [both[0]])).toEqual([{ machineName: 'H5P.Blanks', mode: 'untrusted', recorded: null, sent }])
    expect(differencesFrom(record, [])).toEqual(['untrusted', 'trusted'].map((mode) => ({ machineName: 'H5P.Blanks', mode, recorded: sent, sent: null })))
  })

  it('leaves out what a run of some types or one mode did not play', () => {
    expect(differencesFrom(record, [], { whole: false })).toEqual([])
    expect(differencesFrom(record, [both[0]], { modes: ['untrusted'] })).toEqual([])
  })

  it('keeps the record of a play that failed, which is a failure of its own', () => {
    const failed = play('H5P.Blanks', 'untrusted', { statements: [], finished: [], problems: ['did not reach ready'] })
    const differences = differencesFrom(record, [failed, both[1]])
    expect(differences).toEqual([])
    expect(recordWith(record, differences)).toEqual(record)
  })

  it('records what differs alone, by name, and drops a type that is gone', () => {
    const before = { 'H5P.Gone': { untrusted: sent }, ...record }
    const next = recordWith(before, differencesFrom(before, [...both, play('H5P.Accordion', 'untrusted', { statements: [statement('consume')], finished: [] })]))
    expect(Object.keys(next)).toEqual(['H5P.Accordion', 'H5P.Blanks'])
    expect(next['H5P.Accordion']).toEqual({ untrusted: { statements: 'consume', finished: '' } })
  })

  it('writes a line per play, and JSON that reads back the same', () => {
    const text = recordText(record)
    expect(JSON.parse(text)).toEqual(record)
    expect(text.split('\n').filter((line) => line.includes('statements'))).toHaveLength(2)
  })
})
