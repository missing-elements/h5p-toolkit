import { USER_DATA_DB_NAME, USER_DATA_STORE } from './shared/constants.js'
import type { UserDataEntry } from './shared/protocol.js'

/**
 * The learner's saved state on this device, a row per value, stamped with its `revision` (`null`
 * until the index says: `adoptRevision`). Opened per call: clearing site data strands no handle.
 */
export interface UserDataRow {
  /** `<pkgId>/<dataType>/<subContentId>`. */
  key: string
  /** What the state is kept under: the package's address (`stateIdOf`), or its id on an older row. */
  pkgId: string
  /** The package id that saved it, which the address alone does not say. Absent on an older row. */
  build?: string
  dataType: string
  subContentId: string
  revision: string | null
  /** The value as the runtime produced it: a JSON string. */
  data: string
  updatedAt: number
}

export function userDataKey(pkgId: string, dataType: string, subContentId: string): string {
  return `${pkgId}/${dataType}/${subContentId}`
}

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/**
 * This database's own version, apart from the worker's `DB_VERSION`: a page that bumped the
 * worker's would leave a worker still running the older code unable to open it.
 */
const USER_DATA_DB_VERSION = 1

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(USER_DATA_DB_NAME, USER_DATA_DB_VERSION)
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(USER_DATA_STORE, { keyPath: 'key' })
      store.createIndex('pkgId', 'pkgId')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('The user-data database is blocked by another connection'))
  })
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => Promise<T>): Promise<T> {
  const db = await openDatabase()
  try {
    const transaction = db.transaction(USER_DATA_STORE, mode)
    const result = await run(transaction.objectStore(USER_DATA_STORE))
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
    return result
  } finally {
    db.close()
  }
}

/** Every value saved for a package. */
export function readUserData(pkgId: string): Promise<UserDataRow[]> {
  return withStore('readonly', (store) =>
    promisify(store.index('pkgId').getAll(pkgId) as IDBRequest<UserDataRow[]>)
  )
}

/** Who saves, or holds an address: a package id, and the revision of its content once that is known. */
export interface Saver {
  build: string
  revision: string | null
}

/** Where a row's package id would be, on the row that says which build holds an address. */
const HOLDER = '\u0000holder'
const holderKey = (stateId: string) => `${HOLDER}/${stateId}`

/** By revision where both name one, as a redeploy gives a file it did not change another id. */
const sameContent = (a: Saver, b: Saver) => (a.revision && b.revision ? a.revision === b.revision : a.build === b.build)

/**
 * Takes an address for the build a load plays. A document of other content still running, in a
 * tab left open on what the address had before, then saves nothing here: see `superseded`.
 */
export function holdAddress(stateId: string, holder: Saver): Promise<void> {
  return withStore('readwrite', async (store) => {
    const row = { ...holder, key: holderKey(stateId), pkgId: HOLDER, dataType: '', subContentId: '', data: '', updatedAt: Date.now() }
    await promisify(store.put(row satisfies UserDataRow))
  })
}

/** Whether a load of other content has taken the address since this saver's document began. */
async function superseded(store: IDBObjectStore, stateId: string, by: Saver): Promise<boolean> {
  const holder = await promisify(store.get(holderKey(stateId)) as IDBRequest<UserDataRow | undefined>)
  return holder !== undefined && !sameContent({ build: buildOf(holder), revision: holder.revision }, by)
}

/** Keeps a value, unless the address has gone to other content: that build's state is not replaced. */
export function writeUserData(row: Omit<UserDataRow, 'key'>): Promise<void> {
  return withStore('readwrite', async (store) => {
    if (await superseded(store, row.pkgId, { build: row.build ?? row.pkgId, revision: row.revision })) return
    await promisify(store.put({ ...row, key: userDataKey(row.pkgId, row.dataType, row.subContentId) }))
  })
}

/** Deletes a value; for a saver (`by`), only while the address is still its content's. */
export function removeUserData(pkgId: string, dataType: string, subContentId: string, by?: Saver): Promise<void> {
  return withStore('readwrite', async (store) => {
    if (by && (await superseded(store, pkgId, by))) return
    await promisify(store.delete(userDataKey(pkgId, dataType, subContentId)))
  })
}

/** Forgets everything saved for a package. */
export function clearUserData(pkgId: string): Promise<void> {
  return withStore('readwrite', async (store) => {
    const keys = await promisify(store.index('pkgId').getAllKeys(pkgId))
    for (const key of keys) await promisify(store.delete(key))
  })
}

/** Stamps the rows this build saved before it was known with the revision the index then gave. */
export function adoptRevision(stateId: string, build: string, revision: string): Promise<void> {
  return withStore('readwrite', async (store) => {
    const rows = await promisify(store.index('pkgId').getAll(stateId) as IDBRequest<UserDataRow[]>)
    for (const row of rows) {
      if (row.revision === null && buildOf(row) === build) await promisify(store.put({ ...row, revision }))
    }
    // And the row that holds the address for it, so that the same content under another id can save.
    const holder = await promisify(store.get(holderKey(stateId)) as IDBRequest<UserDataRow | undefined>)
    if (holder && holder.revision === null && holder.build === build) await promisify(store.put({ ...holder, revision }))
  })
}

const buildOf = (row: UserDataRow) => row.build ?? row.pkgId

/**
 * Moves to the address what older releases kept under package ids, the first id's value winning:
 * all at once, as one value saved again there would hide the rest. Not what a clear at `since` meant.
 */
export function adoptOlder(stateId: string, olderIds: readonly string[], since = 0): Promise<void> {
  return withStore('readwrite', async (store) => {
    const under = (id: string) => promisify(store.index('pkgId').getAll(id) as IDBRequest<UserDataRow[]>)
    const valueOf = (row: UserDataRow) => userDataKey(stateId, row.dataType, row.subContentId)
    const held = new Set((await under(stateId)).map(valueOf))
    for (const older of olderIds) {
      if (older === stateId) continue
      for (const row of await under(older)) {
        const key = valueOf(row)
        if (!held.has(key) && row.updatedAt > since) {
          await promisify(store.put({ ...row, key, pkgId: stateId, build: buildOf(row) }))
          held.add(key)
        }
        await promisify(store.delete(row.key))
      }
    }
  })
}

/**
 * What a load is handed of the saved rows. One of another revision goes as `null` (the runtime
 * says the content changed, and deletes it); one whose build cannot be told is kept back.
 */
export function offered(rows: readonly UserDataRow[], build: string, revision: string | null): UserDataEntry[] {
  const entries: UserDataEntry[] = []
  for (const row of rows) {
    const { dataType, subContentId } = row
    if (revision && row.revision) entries.push({ dataType, subContentId, data: row.revision === revision ? row.data : null })
    // No revision to compare: only the build's own id says it is the same, as it did for every row.
    else if (buildOf(row) === build) entries.push({ dataType, subContentId, data: row.data })
  }
  return entries
}
