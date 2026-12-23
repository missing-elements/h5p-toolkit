import { hostsKept } from './source'

/** Where a browser keeps the video hosts a person chose to always load, by name. */
const KEY = 'video-hosts'

/** The hosts kept, or null where the browser gives the page no storage, as some do in a frame. */
export function keptHosts(): string[] | null {
  try {
    return hostsKept(localStorage.getItem(KEY))
  } catch {
    return null
  }
}

/** Keeps these hosts in place of those kept, and says whether the browser took them. */
export function keepHosts(hosts: string[]): boolean {
  try {
    if (hosts.length) localStorage.setItem(KEY, JSON.stringify([...new Set(hosts)].sort()))
    else localStorage.removeItem(KEY)
    return true
  } catch {
    return false
  }
}
