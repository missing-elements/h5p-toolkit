import { beforeEach, describe, expect, it } from 'vitest'
import '../../src/h5p-offline-player'
import type { H5PPlayerElement, UserDataDetail } from '../../src/h5p-offline-player'
import { LATE_SAVE_MS, USER_DATA_DB_NAME } from '../../src/shared/constants'
import { stateIdOf } from '../../src/shared/pkg-id'
import { adoptOlder, clearUserData, readUserData, writeUserData } from '../../src/user-data-store'
import { FIXTURES, clearPackageCaches, createPlayer, frameDocument, frameWindow, play, waitFor, waitForEvent, waitForSettled } from './utils'

/**
 * Save and resume: the runtime asks the content for its state and the element keeps it, here or
 * with the host, so the next load resumes. The fixture counts presses of Complete.
 */

/** How long after a `completed` statement H5P core saves the content's state. */
const CORE_SAVE_DELAY_MS = 3000

const count = (player: H5PPlayerElement) =>
  frameDocument(player).querySelector('.h5p-offline-test-count')?.textContent

const complete = (player: H5PPlayerElement) =>
  (frameDocument(player).querySelector('.h5p-offline-test-complete') as HTMLButtonElement).click()

/** A press of Complete, and the save it leads to. */
async function completeAndSave(player: H5PPlayerElement): Promise<UserDataDetail> {
  const saved = waitForEvent<UserDataDetail>(player, 'userdata', 10_000)
  complete(player)
  return (await saved).detail
}

/** The rows kept for the package at `src`: under its address, which a redeploy leaves alone. */
const keptFor = async (src: string) => readUserData(await stateIdOf(new URL(src, location.href).href))
const kept = (player: H5PPlayerElement) => keptFor(player.getAttribute('src')!)

/** A deploy of the test host: every file gets new validators, and with `as` other bytes at its address. */
const redeploy = (deploy: number, as?: string) => fetch(`/redeployed/__deploy?n=${deploy}${as ? `&as=${as}` : ''}`)

/** One press saved on deploy 1, left as an earlier release kept it: under that deploy's package id, which is returned. */
async function savedUnderADeploysId(): Promise<string> {
  await redeploy(1)
  const player = await play(FIXTURES.redeployed, { resume: '' })
  const before = player.pkgId!
  expect((await completeAndSave(player)).data).toBe('{"clicks":1}')
  player.remove()

  const [{ pkgId: address, dataType, subContentId, revision, data, updatedAt }] = await kept(player)
  await clearUserData(address)
  await writeUserData({ pkgId: before, dataType, subContentId, revision, data, updatedAt })
  return before
}

/** A second player beside the one on the page, as another tab holds one: `play` leaves only its own. */
async function playBeside(src: string, attributes: Record<string, string> = {}): Promise<H5PPlayerElement> {
  const player = document.createElement('h5p-player') as H5PPlayerElement
  player.style.height = '400px'
  for (const [name, value] of Object.entries({ trusted: '', ...attributes })) player.setAttribute(name, value)
  document.body.append(player)
  const settled = waitForSettled(player)
  player.setAttribute('src', src)
  expect((await settled).ok).toBe(true)
  return player
}

/**
 * The package ids and values kept at a player's address. Read after a save is heard, no wait: the
 * database opens connections in order, and a read waits for a write begun before it on the store.
 */
async function keptBuilds(player: H5PPlayerElement): Promise<Array<[string | undefined, string]>> {
  return (await kept(player)).map((row) => [row.build, row.data])
}

/** Runs `then` when the frame asks for the state, after the element has begun to look it up. */
function onStateAsked(then: () => void): void {
  // Added after the element's own listener, so it runs after it, while its lookup awaits.
  const listener = (event: MessageEvent<{ type?: string }>) => {
    if (event.data?.type !== 'need-user-data') return
    window.removeEventListener('message', listener)
    then()
  }
  window.addEventListener('message', listener)
}

function forgetEverything(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(USER_DATA_DB_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => resolve()
  })
}

describe('resume', () => {
  beforeEach(forgetEverything)

  it('saves the state on this device and hands it back on the next load of the package', async () => {
    const player = await play(FIXTURES.basic, { resume: '' })
    expect(count(player)).toBe('0')

    complete(player)
    const saved = await completeAndSave(player)
    expect(saved).toEqual({
      pkgId: player.pkgId,
      revision: player.revision,
      dataType: 'state',
      subContentId: '0',
      data: '{"clicks":2}'
    })
    expect(player.revision).toMatch(/^sha256:/)

    const again = await play(FIXTURES.basic, { resume: '' })
    expect(count(again)).toBe('2')
    // And it goes on from there, not from a copy of the old state.
    expect((await completeAndSave(again)).data).toBe('{"clicks":3}')
  })

  it('gives the content the same id on every load of a package, a number as a site gives one', async () => {
    // Interactive Book takes its place back only under the same content id, and Cornell Notes reads
    // its copy by id only for a number (#127); the id was random on every load until then.
    const contentId = (player: H5PPlayerElement) => {
      const view = frameWindow(player) as unknown as { H5P: { instances: Array<{ contentId: unknown }> }; H5PIntegration: { contents: Record<string, unknown> } }
      return { instance: view.H5P.instances[0].contentId, key: Object.keys(view.H5PIntegration.contents)[0] }
    }
    const player = await play(FIXTURES.basic)
    const first = contentId(player)
    // From the address, not the package id: that changes with the validators a host sends.
    const stateId = await stateIdOf(new URL(FIXTURES.basic, location.href).href)
    expect(first.instance).toBe(parseInt(stateId.slice(0, 12), 16))
    expect(first.key).toBe(`cid-${first.instance}`)
    expect(contentId(await play(FIXTURES.basic))).toEqual(first)
    expect(contentId(await play(FIXTURES.english)).instance).not.toBe(first.instance)
  })

  it('saves every ten seconds by default, and as often as save-interval asks', async () => {
    type Integration = Window & { H5PIntegration?: { saveFreq?: unknown } }
    const standard = await play(FIXTURES.basic, { resume: '' })
    expect((frameWindow(standard) as Integration).H5PIntegration?.saveFreq).toBe(10)

    const slower = await play(FIXTURES.basic, { resume: '', 'save-interval': '30' })
    expect(slower.saveInterval).toBe(30)
    expect((frameWindow(slower) as Integration).H5PIntegration?.saveFreq).toBe(30)

    // A value that is no interval leaves the default.
    const nonsense = await play(FIXTURES.basic, { resume: '', 'save-interval': '0' })
    expect(nonsense.saveInterval).toBe(10)
    expect((frameWindow(nonsense) as Integration).H5PIntegration?.saveFreq).toBe(10)
  })

  it('saves nothing, and hands nothing back, without the attribute', async () => {
    const player = await play(FIXTURES.basic)
    const frame = frameWindow(player) as Window & { H5PIntegration?: { saveFreq?: unknown } }
    expect(frame.H5PIntegration?.saveFreq).toBe(false)
    expect(frame.location.href).not.toContain('resume')

    complete(player)
    // Nothing announces a save that does not happen: the core's delay, and a margin.
    await new Promise((resolve) => setTimeout(resolve, CORE_SAVE_DELAY_MS + 500))
    expect(await kept(player)).toEqual([])
  })

  it('offers a state saved against another build as a fresh start, the way H5P does', async () => {
    const first = await play(FIXTURES.basic, { resume: '' })
    const pkgId = first.pkgId!
    await writeUserData({
      pkgId,
      dataType: 'state',
      subContentId: '0',
      revision: 'sha256:some-other-build',
      data: '{"clicks":9}',
      updatedAt: Date.now()
    })

    const player = await play(FIXTURES.basic, { resume: '' })
    expect(count(player)).toBe('0')
    const dialog = frameDocument(player).querySelector('.h5p-content-user-data-reset-dialog')
    expect(dialog?.textContent).toContain('starting over')
    // The dialog wires its OK button one tick after opening.
    await waitFor(() => dialog!.classList.contains('h5p-open'))

    // OK on the dialog deletes the stale state, through the element, so it is not offered again.
    const deleted = waitForEvent<UserDataDetail>(player, 'userdata')
    ;(dialog!.querySelector('.h5p-dialog-ok-button') as HTMLElement).click()
    expect((await deleted).detail.data).toBeNull()
    expect(await readUserData(pkgId)).toEqual([])
  })

  it('hands the state back when a redeploy changed only the validators the host sends', async () => {
    await redeploy(1)
    const player = await play(FIXTURES.redeployed, { resume: '' })
    expect((await completeAndSave(player)).data).toBe('{"clicks":1}')

    // The same bytes at the same address, with the ETag and Last-Modified of a new deploy.
    await redeploy(2)
    const again = await play(FIXTURES.redeployed, { resume: '' })
    // Its bytes are kept apart, as another build's would be, and the index says it is the same one.
    expect(again.pkgId).not.toBe(player.pkgId)
    expect(again.revision).toBe(player.revision)
    expect(count(again)).toBe('1')
    expect((await completeAndSave(again)).data).toBe('{"clicks":2}')
  })

  it('brings along every value an earlier release kept under the package id, not only the one saved again', async () => {
    const first = await play(FIXTURES.basic, { resume: '' })
    const pkgId = first.pkgId!
    const older = { pkgId, subContentId: '0', revision: first.revision, updatedAt: Date.now() }
    await writeUserData({ ...older, dataType: 'state', data: '{"clicks":4}' })
    await writeUserData({ ...older, dataType: 'notes', data: '"kept"' })

    const player = await play(FIXTURES.basic, { resume: '' })
    expect(count(player)).toBe('4')
    // One value saved again must not leave the other where the next load does not look.
    expect((await completeAndSave(player)).data).toBe('{"clicks":5}')
    const rows = (await kept(player)).map((row) => [row.dataType, row.build, row.data])
    expect(rows.sort()).toEqual([
      ['notes', pkgId, '"kept"'],
      ['state', pkgId, '{"clicks":5}']
    ])
    expect(await readUserData(pkgId)).toEqual([])
  })

  it('finds the state an earlier release left under the id of a deploy before this one', async () => {
    const before = await savedUnderADeploysId()

    // The deploy that brings this release gives the file other validators, as every deploy does.
    await redeploy(2)
    const again = await play(FIXTURES.redeployed, { resume: '' })
    expect(again.pkgId).not.toBe(before)
    expect(count(again)).toBe('1')
    expect((await kept(again)).map((row) => [row.build, row.data])).toEqual([[before, '{"clicks":1}']])
    expect(await readUserData(before)).toEqual([])
  })

  it('forgets on clearUserData() what an earlier release left under another id, though the load keeps no state', async () => {
    const before = await savedUnderADeploysId()
    await redeploy(2)

    // With `resume` off the load reads no state, and is still asked to forget the package's.
    const player = await play(FIXTURES.redeployed)
    await player.clearUserData()
    expect(await readUserData(before)).toEqual([])

    const again = await play(FIXTURES.redeployed, { resume: '' })
    expect(count(again)).toBe('0')
  })

  it('stays cleared when clearUserData() comes before the load knows which ids the address had', async () => {
    await savedUnderADeploysId()
    await redeploy(2)

    const player = createPlayer({ resume: '' })
    const settled = waitForSettled(player)
    player.setAttribute('src', FIXTURES.redeployed)
    // As soon as the package is known: the worker has not answered the registration yet.
    while (!player.pkgId) await new Promise((resolve) => setTimeout(resolve))
    await player.clearUserData()

    await settled
    expect(count(player)).toBe('0')
    expect(await kept(player)).toEqual([])
  })

  it('stays cleared for another element too, when the load that was asked kept no state', async () => {
    const before = await savedUnderADeploysId()
    await redeploy(2)

    const player = createPlayer()
    const settled = waitForSettled(player)
    player.setAttribute('src', FIXTURES.redeployed)
    while (!player.pkgId) await new Promise((resolve) => setTimeout(resolve))
    await player.clearUserData()
    await settled
    await waitFor(async () => (await readUserData(before)).length === 0, 3_000)

    // An element that never heard of the clear: it has nothing to bring back.
    const again = await play(FIXTURES.redeployed, { resume: '' })
    expect(count(again)).toBe('0')
  })

  it('does not move to the address a state saved before the package was cleared', async () => {
    const row = { dataType: 'state', revision: 'sha256:one', data: '{"clicks":1}' }
    await writeUserData({ ...row, pkgId: 'a-deploy', subContentId: '0', updatedAt: 1000 })
    await writeUserData({ ...row, pkgId: 'another', subContentId: 'a', updatedAt: 3000 })

    await adoptOlder('address', ['a-deploy', 'another'], 2000)
    expect((await readUserData('address')).map(({ subContentId, build }) => [subContentId, build])).toEqual([['a', 'another']])
    expect(await readUserData('a-deploy')).toEqual([])
  })

  it('gives the content the same id across such a redeploy, as its place is kept under it', async () => {
    const contentId = (player: H5PPlayerElement) => (frameWindow(player) as unknown as { H5P: { instances: Array<{ contentId: unknown }> } }).H5P.instances[0].contentId
    await redeploy(1)
    const first = contentId(await play(FIXTURES.redeployed))

    await redeploy(2)
    expect(contentId(await play(FIXTURES.redeployed))).toBe(first)
  })

  it('offers a fresh start when a redeploy changed the package at its address', async () => {
    await redeploy(1)
    const player = await play(FIXTURES.redeployed, { resume: '' })
    await completeAndSave(player)

    // Another package's bytes where this one was: the state is of a build that is gone.
    await redeploy(2, 'english.h5p')
    const changed = await play(FIXTURES.redeployed, { resume: '' })
    expect(changed.revision).not.toBe(player.revision)
    expect(count(changed)).toBe('0')
    expect(frameDocument(changed).querySelector('.h5p-content-user-data-reset-dialog')?.textContent).toContain('starting over')
  })

  it('drops a save from a document still running what a redeploy replaced at the address', async () => {
    await redeploy(1)
    const old = await play(FIXTURES.redeployed, { resume: '' })
    // Other bytes at the address, and the tab left open on the old ones is still there.
    await redeploy(2, 'english.h5p')
    const current = await playBeside(FIXTURES.redeployed, { resume: '' })
    expect(current.revision).not.toBe(old.revision)
    expect((await completeAndSave(current)).data).toBe('{"clicks":1}')

    // The host of the old tab still hears its save; the device keeps what the build there now saved.
    expect((await completeAndSave(old)).data).toBe('{"clicks":1}')
    expect(await keptBuilds(current)).toEqual([[current.pkgId, '{"clicks":1}']])
  })

  it('keeps a save from a tab opened before a redeploy that changed only the validators', async () => {
    await redeploy(1)
    const old = await play(FIXTURES.redeployed, { resume: '' })
    await redeploy(2)
    const current = await playBeside(FIXTURES.redeployed, { resume: '' })
    expect(current.pkgId).not.toBe(old.pkgId)

    // The same content under another id: either tab's save is the address's.
    expect((await completeAndSave(old)).data).toBe('{"clicks":1}')
    expect(await keptBuilds(old)).toEqual([[old.pkgId, '{"clicks":1}']])
  })

  it('stays cleared when clearUserData() comes while the load looks the state up', async () => {
    await completeAndSave(await play(FIXTURES.basic, { resume: '' }))

    const player = createPlayer({ resume: '' })
    onStateAsked(() => void player.clearUserData())
    const settled = waitForSettled(player)
    player.setAttribute('src', FIXTURES.basic)
    expect((await settled).ok).toBe(true)
    expect(count(player)).toBe('0')

    // The document it answered saves nothing: the clear closed its session, and the answer keeps it closed.
    complete(player)
    await new Promise((resolve) => setTimeout(resolve, CORE_SAVE_DELAY_MS + 500))
    expect(await kept(player)).toEqual([])
  })

  it('takes no address for a load the element has moved on from while it looked the state up', async () => {
    await redeploy(1)
    const player = createPlayer({ resume: '' })
    // Asked by the redeployed package's frame, and answered after the element has gone to another.
    onStateAsked(() => player.setAttribute('src', FIXTURES.basic))
    const settled = waitForSettled(player)
    player.setAttribute('src', FIXTURES.redeployed)
    expect((await settled).ok).toBe(true)
    expect(player.getAttribute('src')).toBe(FIXTURES.basic)

    // The holder of each address is a row under a name no package id has; the one it left must not be there.
    const address = await stateIdOf(new URL(FIXTURES.redeployed, location.href).href)
    const holders = await readUserData('\u0000holder')
    expect(holders.map((row) => row.key)).not.toContain(`\u0000holder/${address}`)
  })

  it('keeps the last save of a package as the frame moves on to the next one', async () => {
    const player = await play(FIXTURES.basic, { resume: '' })
    const pkgId = player.pkgId!
    const revision = player.revision

    // Pressed and moved on at once: the three-second save has not happened when the frame
    // navigates, so this rides on the runtime's own unload handler.
    const saved = waitForEvent<UserDataDetail>(player, 'userdata', 10_000)
    complete(player)
    const settled = waitForSettled(player)
    player.setAttribute('src', FIXTURES.unversioned)

    const detail = (await saved).detail
    expect(detail.pkgId).toBe(pkgId)
    expect(detail.revision).toBe(revision)
    expect(detail.data).toBe('{"clicks":1}')
    expect((await settled).ok).toBe(true)

    // Kept under the address it was played from, with the package id that saved it beside it.
    const rows = await keptFor(FIXTURES.basic)
    expect(rows.map((row) => [row.build, row.revision, row.data])).toEqual([[pkgId, revision, '{"clicks":1}']])
  })

  it('keeps the last save of a package as the host removes the element', async () => {
    // Removed at once after a press: the frame's unload posts it a task after the element has left
    // the document, as a single-page app leaves a route.
    const player = await play(FIXTURES.basic, { resume: '' })
    complete(player)
    player.remove()
    await waitFor(async () => (await kept(player))[0]?.data === '{"clicks":1}', 3000)

    const host = createPlayer({ resume: 'host' })
    const heard: string[] = []
    host.addEventListener('userdata', (event) => void heard.push((event as CustomEvent<UserDataDetail>).detail.data!))
    const settled = waitForSettled(host)
    host.setAttribute('src', FIXTURES.basic)
    expect((await settled).ok).toBe(true)
    complete(host)
    host.remove()
    await waitFor(() => heard.length > 0, 3000)
    expect(heard).toEqual(['{"clicks":1}'])
  })

  it('hears the last save once when the element is moved, and the saves of the load it starts', async () => {
    const player = createPlayer({ resume: 'host' })
    const heard: string[] = []
    player.addEventListener('userdata', (event) => void heard.push((event as CustomEvent<UserDataDetail>).detail.data!))
    let settled = waitForSettled(player)
    player.setAttribute('src', FIXTURES.basic)
    expect((await settled).ok).toBe(true)
    complete(player)

    // Out and back in one task: the frame unloads, and the element loads the package again.
    settled = waitForSettled(player)
    player.remove()
    document.body.append(player)
    expect((await settled).ok).toBe(true)
    await waitFor(() => heard.length > 0, 3000)
    await new Promise((resolve) => setTimeout(resolve, LATE_SAVE_MS + 500))
    expect(heard).toEqual(['{"clicks":1}'])
  })

  it('forgets the state on clearUserData(), and the running document cannot bring it back', async () => {
    const player = await play(FIXTURES.basic, { resume: '' })
    await completeAndSave(player)
    expect(await kept(player)).toHaveLength(1)

    await player.clearUserData()
    expect(await kept(player)).toEqual([])

    // The document still running saves again — a second press, and its unload as the next load
    // replaces it — and none of it lands.
    complete(player)
    const again = await play(FIXTURES.basic, { resume: '' })
    expect(count(again)).toBe('0')
    expect(await kept(again)).toEqual([])
  })

  it('keeps the active resume mode until the next load', async () => {
    const player = await play(FIXTURES.basic, { resume: '' })
    await completeAndSave(player)
    expect((await kept(player))[0]?.data).toBe('{"clicks":1}')

    // The property is documented as taking effect on the next load. The running frame is still
    // the device-resume frame, so its next save must not be dropped when the host changes mode.
    player.resume = 'off'
    await completeAndSave(player)
    expect((await kept(player))[0]?.data).toBe('{"clicks":2}')

    const again = await play(FIXTURES.basic)
    expect(count(again)).toBe('0')
  })

  it('lets the host keep the state itself', async () => {
    const player = createPlayer({ resume: 'host' })
    player.userData = [{ dataType: 'state', subContentId: '0', data: '{"clicks":5}' }]
    const settled = waitForSettled(player)
    player.setAttribute('src', FIXTURES.basic)
    expect((await settled).ok).toBe(true)
    expect(count(player)).toBe('5')

    const saved = await completeAndSave(player)
    expect(saved.data).toBe('{"clicks":6}')
    expect(saved.revision).toBe(player.revision)
    // The host's store, not this device's.
    expect(await kept(player)).toEqual([])
  })

  it('stamps a state saved before the index answered, on a host that ignores Range', async () => {
    const player = await play(FIXTURES.noRangeBasic, { resume: '' })
    const saved = await completeAndSave(player)
    expect(saved.revision).toBe(player.revision)
    await waitFor(async () => (await kept(player))[0]?.revision === player.revision)

    const again = await play(FIXTURES.noRangeBasic, { resume: '' })
    expect(count(again)).toBe('1')
  })

  it('finishes the load under the mode it started with, when the host switches resume off midway', async () => {
    // 20 MB at 2 MB/s: the frame boots from the forward index in the first second, a save 3 s later
    // lands before the central directory (about 10 s). Own query, so the package is cold.
    await clearPackageCaches()
    const player = createPlayer({ resume: '' })
    const settled = waitForSettled(player, 60_000)
    player.setAttribute('src', `${FIXTURES.noRangeLargeStored}?throttle=2000000&case=resume-mode`)
    expect(await settled).toEqual({ ok: true })
    expect(player.revision).toBeNull()

    const saved = await completeAndSave(player)
    expect(saved.revision).toBeNull()
    expect((await kept(player))[0]?.revision).toBeNull()

    // `resume` takes effect on the next load. This load began with it on, so stamping the early
    // save with the build, once the index names it, is still this load's to do.
    player.resume = 'off'
    await waitFor(() => player.revision !== null, 60_000)
    await waitFor(async () => (await kept(player))[0]?.revision === player.revision)
  })

  it('takes only its own values for on, so one meant as off keeps nothing', async () => {
    const modeOf = (value: string) => createPlayer({ resume: value }).resume
    // The bare attribute, `on` beside `off`, its own name as a boolean attribute may repeat it, and a framework's `true`.
    for (const on of ['', 'device', 'DEVICE', 'on', 'resume', 'true']) expect(modeOf(on), `resume="${on}"`).toBe('device')
    expect(modeOf('host')).toBe('host')
    for (const off of ['off', 'false', '0', 'no', 'none', 'local']) expect(modeOf(off), `resume="${off}"`).toBe('off')

    // As a property, which is how React 19 hands a custom element `resume={saving}`.
    const player = createPlayer() as H5PPlayerElement & { resume: unknown }
    player.resume = false
    expect([player.resume, player.hasAttribute('resume')]).toEqual(['off', false])
    player.resume = true
    expect(player.resume).toBe('device')

    // A value that is none of them is off, and a load says so; `false` is one a framework writes.
    const warn = console.warn
    const said: string[] = []
    console.warn = (...words: unknown[]) => void said.push(words.join(' '))
    try {
      await play(FIXTURES.basic, { resume: 'false' })
      expect(said.filter((line) => line.includes('resume takes'))).toEqual([])
      await play(FIXTURES.basic, { resume: 'local' })
      expect(said.filter((line) => line.includes('resume takes'))).toEqual(['[h5p-player] resume takes "device", "host" or "off", not "local": nothing is saved.'])
    } finally {
      console.warn = warn
    }
  })

  it('saves nothing under resume="false"', async () => {
    const player = await play(FIXTURES.basic, { resume: 'false' })
    expect((frameWindow(player) as Window & { H5PIntegration?: { saveFreq?: unknown } }).H5PIntegration?.saveFreq).toBe(false)

    complete(player)
    await new Promise((resolve) => setTimeout(resolve, CORE_SAVE_DELAY_MS + 500))
    expect(await readUserData(player.pkgId!)).toEqual([])
  })
})
