import { describe, expect, it } from 'vitest'
import { FIXTURES } from './utils'

/**
 * The element in a page another site frames, as a chat's card frames the play page: the test page
 * is on localhost, the frame on the loopback address the server listens on (127.0.0.1 or [::1]).
 */
describe('a player framed by another site', () => {
  const otherHost = async (): Promise<string> => {
    for (const host of ['127.0.0.1', '[::1]']) {
      try {
        await fetch(`${location.protocol}//${host}:${location.port}/tests/browser/framed/player.html`, { mode: 'no-cors' })
        return host
      } catch {
        // Not an address this server listens on.
      }
    }
    throw new Error('The test server answers on no loopback address')
  }

  const framed = async (): Promise<HTMLIFrameElement> => {
    document.body.innerHTML = ''
    const host = await otherHost()
    const iframe = document.createElement('iframe')
    iframe.style.cssText = 'width: 800px; height: 450px'
    const ready = new Promise<void>((resolve) => {
      const onMessage = (event: MessageEvent) => {
        if (event.source !== iframe.contentWindow || event.data?.type !== 'framed-ready') return
        removeEventListener('message', onMessage)
        resolve()
      }
      addEventListener('message', onMessage)
    })
    iframe.src = `${location.protocol}//${host}:${location.port}/tests/browser/framed/player.html`
    document.body.append(iframe)
    await ready
    return iframe
  }

  const played = (iframe: HTMLIFrameElement, fixture: string, name: string) =>
    new Promise<{ ok: boolean; drawn?: boolean; code?: string; message?: string }>((resolve) => {
      const onMessage = (event: MessageEvent) => {
        if (event.source !== iframe.contentWindow || event.data?.type !== 'played') return
        removeEventListener('message', onMessage)
        resolve(event.data)
      }
      addEventListener('message', onMessage)
      iframe.contentWindow!.postMessage({ type: 'play-file', fixture, name }, '*')
    })

  // WebKit's worker under a cross-site frame cannot read a File posted to it (#309).
  it('plays a picked File', async () => {
    const iframe = await framed()
    expect(await played(iframe, FIXTURES.basic, `framed-${Date.now()}.h5p`)).toEqual({ type: 'played', ok: true, drawn: true })
  })
})
