import { describe, expect, it } from 'vitest'
import { offered, type UserDataRow } from '../../src/user-data-store'

/**
 * What a load is handed of the state saved for its address: a redeploy gives the same bytes
 * another package id, so the id no longer says which build a row is of; the revision does.
 */
const row = (fields: Partial<UserDataRow>): UserDataRow => ({
  key: 'address/state/0',
  pkgId: 'address',
  build: 'build-1',
  dataType: 'state',
  subContentId: '0',
  revision: 'sha256:one',
  data: '{"clicks":1}',
  updatedAt: 0,
  ...fields
})
const state = (data: string | null) => [{ dataType: 'state', subContentId: '0', data }]

describe('offered', () => {
  it('hands back a row of the same revision, whichever package id saved it', () => {
    expect(offered([row({ build: 'build-1' })], 'build-2', 'sha256:one')).toEqual(state('{"clicks":1}'))
  })

  it('hands a row of another revision over as null, for the runtime to say so and delete it', () => {
    expect(offered([row({})], 'build-1', 'sha256:two')).toEqual(state(null))
    expect(offered([row({})], 'build-2', 'sha256:two')).toEqual(state(null))
  })

  it('hands a row back unchecked while the revision is unknown, when the same package id saved it', () => {
    // A host without Range: the frame boots before the index can say which build this is.
    expect(offered([row({})], 'build-1', null)).toEqual(state('{"clicks":1}'))
    // And a row saved before its own index answered, never stamped.
    expect(offered([row({ revision: null })], 'build-1', 'sha256:one')).toEqual(state('{"clicks":1}'))
  })

  it('keeps a row back, neither offered nor called stale, when nothing says which build it is of', () => {
    expect(offered([row({})], 'build-2', null)).toEqual([])
    expect(offered([row({ revision: null })], 'build-2', 'sha256:one')).toEqual([])
  })

  it('reads a row from before the state was kept by address as its own package id', () => {
    const older = row({ pkgId: 'build-1', build: undefined, revision: null })
    expect(offered([older], 'build-1', null)).toEqual(state('{"clicks":1}'))
    expect(offered([older], 'build-2', null)).toEqual([])
  })

  it('judges each row by itself', () => {
    const rows = [row({}), row({ subContentId: 'a', revision: 'sha256:two', data: '{"clicks":5}' })]
    expect(offered(rows, 'build-1', 'sha256:one')).toEqual([
      { dataType: 'state', subContentId: '0', data: '{"clicks":1}' },
      { dataType: 'state', subContentId: 'a', data: null }
    ])
  })
})
