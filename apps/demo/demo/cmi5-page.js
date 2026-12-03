/**
 * A cmi5 assignable unit around the player on `@missing-elements/h5p-cmi5`, which does the
 * protocol: a host needs only the three lines in `start`. `?simulate` uses a stand-in LMS.
 */

import { logInto, packageUrl, trustPrompt } from './page-common.js'
import { createCmi5Client, isCmi5Launch, startCmi5 } from '@missing-elements/h5p-cmi5'
import { pack } from '@missing-elements/h5p-libraries'

const player = document.querySelector('h5p-player')
// This site's copy of the library pack, which an untrusted package's libraries come from: the
// parts it needs, served here rather than from jsDelivr.
player.pack = pack
const status = document.querySelector('#status')
const log = document.querySelector('#log')
const exitButton = document.querySelector('#exit')
// What a learner does after Exit when the launch named no return URL: an LMS that framed the
// page is still around it, and a window of its own is theirs to close.
const leave = window.top === window ? 'You can close this window.' : 'You can go back to the course.'
const instructions = document.querySelector('#instructions')

const say = (text) => {
  status.textContent = text
}

/**
 * Anyone can link this page with cmi5 parameters, and a package's scripts would run on this origin:
 * a package from another site plays `untrusted`, so `startCmi5` leaves `src` to the page.
 */
const confirmBox = document.querySelector('#confirm-src')
const urlSrc = new URLSearchParams(location.search).get('src')?.trim() || null

/** The question before a package from another site plays with its own code. */
const trust = trustPrompt(confirmBox, document.querySelector('#confirm-open'))

const play = (src) => {
  if (!src) {
    say('No package to play: add ?src=<url of a .h5p> to the AU URL, or set launchParameters.')
    return
  }
  const address = packageUrl(src)
  if (!address) {
    say(`That is not an http or https address: ${src}`)
    return
  }
  player.trusted = false
  player.setAttribute('src', address.href)
}

/** Played untrusted, a package needs its own code: the learner decides, told where it is from. */
const askToTrust = (src) =>
  trust.ask(`from ${new URL(src, location.href).host || 'this page'}`, () => {
    player.trusted = true
    player.removeAttribute('src')
    player.setAttribute('src', src)
  })

const note = logInto(log)

player.addEventListener('error', (event) => {
  if (event.detail.code === 'runtime' && player.state === 'ready') return
  if (event.detail.missingLibraries?.carried && !player.trusted) {
    askToTrust(player.getAttribute('src'))
    return
  }
  say(event.detail.message || event.detail.code)
})

if (isCmi5Launch()) {
  instructions.hidden = true
  void start(undefined, false)
} else if (new URLSearchParams(location.search).has('simulate')) {
  instructions.hidden = true
  void start(simulatedLms(), true)
} else {
  // Opened by hand: show how an LMS launches it, and offer the simulation.
  instructions.hidden = false
  exitButton.hidden = true
  say('Not launched by an LMS: the address carries no cmi5 parameters.')
}

/** @param {boolean} simulated  the LMS is the stand-in below: nothing leaves the page */
async function start(client, simulated) {
  let returnURL = null

  // The simulated LMS logs its own cmi5-defined statements, with their bodies; the real one
  // gives nothing back to show, so the page notes that they went out.
  const onEvent = (event) => {
    switch (event.type) {
      case 'initialized': {
        returnURL = event.returnURL
        if (!simulated && !event.resumed) note('sent  initialized')
        const data = event.launchData
        const actor = event.launchParameters.actor
        const who = actor?.name ?? actor?.account?.name ?? actor?.mbox ?? 'a learner'
        const mastery = data.masteryScore === undefined ? 'no mastery score' : `mastery score ${data.masteryScore}`
        say(`${simulated ? 'Simulated launch' : event.resumed ? 'Resumed' : 'Launched'} for ${who}. Mode ${data.launchMode}, move on ${data.moveOn}, ${mastery}.${simulated ? ' Nothing leaves this page: the statements below are what an LRS would receive.' : ''}`)
        play(urlSrc ?? data.launchParameters?.trim() ?? null)
        break
      }
      case 'sent':
        note(`sent  ${event.verb}\n${JSON.stringify(event.statement, null, 2)}`)
        break
      case 'rejected':
        note(`failed to send ${event.verb}: ${event.reason}`)
        break
      case 'recorded':
        if (!simulated) note(`sent  ${[event.outcome, event.completed && 'completed'].filter(Boolean).join(', ')}`)
        say(`Recorded. ${simulated ? 'Exit sends terminated.' : returnURL ? 'Exit returns to the course.' : leave}`)
        break
      case 'skipped':
        note(`finished: ${event.reason}`)
        break
      case 'registration-unread':
        note(`could not read what earlier sessions recorded, so this one counts alone: ${event.reason}`)
        break
      case 'terminated':
        if (!simulated) note('sent  terminated')
        break
      case 'unsafe-return-url':
        note(`ignored a returnURL that is not an http or https address: ${event.value}`)
        break
    }
  }

  say('Contacting the LMS…')
  let session
  try {
    session = await startCmi5(player, { client, onEvent, src: false })
  } catch (error) {
    exitButton.hidden = true
    say(`The LMS did not answer the launch: ${error.message}`)
    return
  }

  exitButton.addEventListener('click', async () => {
    exitButton.disabled = true
    if (simulated) {
      await session.terminate()
      say('Terminated. A real launch would now return to the course.')
      return
    }
    await session.exit()
    // Still here: no return URL, and a window the page did not open will not close.
    say(`Terminated. ${leave}`)
  })
}

/**
 * A simulated LMS and LRS transport for `?simulate`. The production client builds every
 * statement; this transport only returns the LMS data and writes its posted statements to the log.
 */
function simulatedLms() {
  const launch = {
    endpoint: 'https://lrs.example/xapi/',
    fetch: 'https://lms.example/fetch',
    actor: { name: 'Ada Lovelace', account: { homePage: 'https://lms.example', name: 'ada' } },
    registration: crypto.randomUUID(),
    activityId: 'https://lms.example/courses/quiz/au'
  }
  const data = {
    contextTemplate: {
      contextActivities: { grouping: [{ id: 'https://lms.example/courses/quiz' }] },
      extensions: { 'https://w3id.org/xapi/cmi5/context/extensions/sessionid': crypto.randomUUID() }
    },
    launchMode: 'Normal',
    moveOn: 'CompletedAndPassed',
    masteryScore: 0.8
  }
  const launchUrl = `${location.origin}${location.pathname}?${new URLSearchParams({ endpoint: launch.endpoint, fetch: launch.fetch, actor: JSON.stringify(launch.actor), registration: launch.registration, activityId: launch.activityId })}`
  const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  return createCmi5Client({
    url: launchUrl,
    async fetch(input, init = {}) {
      const url = String(input)
      if (url === launch.fetch) return reply(200, { 'auth-token': 'simulated' })
      if (url.startsWith(`${launch.endpoint}activities/state?`)) return reply(200, data)
      if (url.startsWith(`${launch.endpoint}agents/profile?`)) return reply(404)
      if (url.startsWith(`${launch.endpoint}statements?`)) return reply(200, { statements: [], more: '' })
      if (url === `${launch.endpoint}statements` && init.method === 'POST') {
        const statement = JSON.parse(String(init.body))
        const verb = statement.verb?.display?.['en-US'] ?? 'statement'
        note(`sent  ${verb}\n${JSON.stringify(statement, null, 2)}`)
        return reply(200, [statement.id])
      }
      return reply(404)
    }
  })
}
