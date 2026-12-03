import { describe, expect, it } from 'vitest'
import '../../src/h5p-offline-player'
import { FIXTURES, UNTRUSTED, createPlayer, messageOf, play, settle, waitForSettled } from './utils'

/**
 * An address that redirects. Trusted, or as a bundle, the code read from it would be the choice of
 * whoever redirects, so only a redirect within its own origin is followed (#340).
 */
describe('a redirected address', () => {
  // The loopback address this server listens on beside localhost: another origin, the same files.
  const otherOrigin = async (): Promise<string> => {
    for (const host of ['127.0.0.1', '[::1]']) {
      const origin = `${location.protocol}//${host}:${location.port}`
      try {
        await fetch(`${origin}/redirect/basic.h5p`, { method: 'HEAD' })
        return origin
      } catch {
        // Not an address this server listens on.
      }
    }
    throw new Error('The test server answers on no loopback address')
  }
  const redirected = (fixture: string, to: string) => `/redirect/${fixture}?to=${encodeURIComponent(to)}`

  it('plays a trusted package and a bundle that redirect within their own origin', async () => {
    await play(redirected('basic.h5p', location.origin))
    const player = await play(FIXTURES.needsLibraries, { libraries: redirected('libraries.h5p', location.origin) })
    expect(player.libraryBundle?.origin).toBe(location.origin)
  })

  it('refuses a trusted package redirected to another origin, naming both', async () => {
    const other = await otherOrigin()
    const src = redirected('basic.h5p', other)
    const { player, result } = await settle(src)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.detail.code).toBe('network')
    expect(result.detail.message).toBe(
      `${new URL(src, location.href).href} redirects to ${other}. A package played with its own code, and a library bundle, ` +
        `are read only from the origin their address names: give its address on ${other}.`
    )
    expect(player.state).toBe('error')
    expect(player.pkgId).toBeFalsy()
  })

  it('plays an untrusted package redirected to another origin, as its code does not run', async () => {
    const other = await otherOrigin()
    const player = createPlayer({ ...UNTRUSTED, libraries: FIXTURES.libraries })
    const settled = waitForSettled(player)
    player.setAttribute('src', redirected('untrusted.h5p', other))
    expect(await settled).toEqual({ ok: true })
    // The bundle's copy of the content type drew it, not the package's own.
    expect(messageOf(player)).toBe('Content from an untrusted package.')
  })

  it('refuses a bundle redirected to another origin, as one that does not supply the libraries', async () => {
    const other = await otherOrigin()
    const { result } = await settle(FIXTURES.needsLibraries, { libraries: redirected('libraries.h5p', other) })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.detail.missingLibraries).toBeTruthy()
    expect(result.detail.message).toContain(' did not supply them: ')
    expect(result.detail.message).toContain(` redirects to ${other}. `)
  })
})
