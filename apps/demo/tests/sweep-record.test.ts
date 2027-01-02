import { describe, expect, it } from 'vitest'
import { differencesFrom, recordText, recordWith } from '../scripts/lib/sweep-record.mjs'

/** How the sweep holds a run to `sweep-record.json`: what counts as a difference, and what `--record` writes. */

const statement = (verb: string, score: [number, number] | null = null, of: { parent?: boolean; sub?: boolean } = {}) => ({ verb, score, parent: false, sub: false, ...of })

function play(machineName: string, mode: string, verbs = [statement('attempted'), statement('answered', [1, 3])], problems: string[] = []) {
  return { machineName, mode, statements: verbs, finished: verbs.filter(({ score }) => score), problems }
}

const sent = { statements: 'attempted, answered', finished: 'answered 1/3' }
const both = [play('H5P.Blanks', 'untrusted'), play('H5P.Blanks', 'trusted')]
const record = { 'H5P.Blanks': { untrusted: sent, trusted: sent } }

describe("the sweep's record", () => {
  it('finds nothing in a run that sent what is recorded', () => {
    expect(differencesFrom(record, both)).toEqual([])
  })

  it('names the type, the mode and both results when the order, a part or a score changed', () => {
    const changed = (verbs: ReturnType<typeof statement>[]) => differencesFrom(record, [play('H5P.Blanks', 'untrusted', verbs), both[1]])

    expect(changed([statement('answered', [1, 3]), statement('attempted')])).toEqual([
      { machineName: 'H5P.Blanks', mode: 'untrusted', recorded: sent, sent: { statements: 'answered, attempted', finished: 'answered 1/3' } }
    ])
    expect(changed([statement('attempted', null, { parent: true }), statement('answered', [1, 3])])[0].sent?.statements).toBe('attempted*, answered')
    expect(changed([statement('attempted'), statement('answered', [0, 3])])[0].sent?.finished).toBe('answered 0/3')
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
    const failed = play('H5P.Blanks', 'untrusted', [], ['did not reach ready'])
    const differences = differencesFrom(record, [failed, both[1]])
    expect(differences).toEqual([])
    expect(recordWith(record, differences)).toEqual(record)
  })

  it('records what differs alone, by name, and drops a type that is gone', () => {
    const before = { 'H5P.Gone': { untrusted: sent }, ...record }
    const next = recordWith(before, differencesFrom(before, [...both, play('H5P.Accordion', 'untrusted', [statement('consume')])]))
    expect(Object.keys(next)).toEqual(['H5P.Accordion', 'H5P.Blanks'])
    expect(next['H5P.Accordion']).toEqual({ untrusted: { statements: 'consume', finished: '' } })
  })

  it('writes a line per play, and JSON that reads back the same', () => {
    const text = recordText(record)
    expect(JSON.parse(text)).toEqual(record)
    expect(text.split('\n').filter((line) => line.includes('statements'))).toHaveLength(2)
  })
})
