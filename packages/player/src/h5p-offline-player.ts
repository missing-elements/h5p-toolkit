import { abortable } from './abortable.js'
import jobsWorkerSource from 'virtual:h5p-jobs-worker'
import SHADOW_CSS from './shadow.css?inline'
import { FRAME_FONTS } from './frame-fonts.js'
import { languageTag } from './shared/language.js'
import type { ContentMetadata } from './shared/metadata.js'
import { JobsWorkerHandle, type JobsScript } from './jobs-worker-handle.js'
import { parseLibrarySources } from './shared/library-sources.js'
import { packLibrariesIn } from './shared/pack.js'
import {
  CONTROL_TIMEOUT_MS,
  LIBRARY_PACK_BASE,
  MAJOR_VERSION,
  PACK_INDEX_CACHE,
  SAVE_INTERVAL_S,
  LATE_SAVE_MS,
  SILENT_ANSWER_TIMEOUT_MS,
  VERSION,
  WARM_ENTRY,
  WORKER_MAJOR_UPDATE_TIMEOUT_MS,
  WORKER_UPDATE_TIMEOUT_MS
} from './shared/constants.js'
import {
  PlayerError,
  type DowngradedLibrary,
  type ErrorCode,
  type LibrarySource,
  type MissingLibraries,
  type PackLibrary,
  type PackOffer,
  type PackPlan,
  type RefreshedLibrary,
  type FrameOptions,
  type FrameUser,
  type FrameAssets,
  type FromFrameMessage,
  type FromJobsMessage,
  type WarmSpan,
  type FromWorkerMessage,
  type H5PResizerMessage,
  type PackageRecord,
  type PrefetchEntry,
  type RemoteSourceDescriptor,
  type SourceDescriptor,
  type ToJobsMessage,
  type ToWorkerMessage,
  type UserDataEntry,
  type UserDataPreload,
  type WorkerReply
} from './shared/protocol.js'
import { packageLockName } from './shared/locks.js'
import { filePkgId, loadKey, partPkgId, randomHex, remotePkgId, stateIdOf } from './shared/pkg-id.js'
import { platformOf, withProvenance } from './shared/revision.js'
import { probeSource } from './shared/source.js'
import { themeColor } from './shared/theme.js'
import { loadSegment, routesFor, type LoadRef, type Routes } from './sw/routes.js'
import { adoptOlder, adoptRevision, clearUserData, holdAddress, offered, readUserData, removeUserData, writeUserData } from './user-data-store.js'

/**
 * `<h5p-player>` plays a package and nothing else: the URL field, picker and progress belong to the
 * host page. Setting `src` or `file` loads, as on `<video>`; setting it again restarts.
 */

/** In dev the runtime is served from `public/frame-assets/`, the same flat layout as `dist/`. */
const DEV_ASSETS_BASE = '/frame-assets/'

/** File names inside the runtime's directory, relative to the assets base. */
const ASSET_FILES = {
  frameJs: 'frame.bundle.js',
  frameCss: 'h5p.css',
  bootJs: 'frame-boot.js',
  l10nJs: 'l10n.js'
} as const

// Vite's dev server pre-bundles dependencies into `node_modules/.vite/deps/`, rewriting these URLs
// to a file never put there; `unbundled` points one back at the package's own served copy.
const VITE_DEPS = '/node_modules/.vite/deps/'
const PACKAGE_DIST = '/node_modules/@missing-elements/h5p-offline-player/dist/'

function unbundled(href: string): string {
  // Turbopack gives a path (`/_next/static/media/…`), not a URL: resolved, as the frame needs one.
  const url = new URL(href, location.href)
  const at = url.pathname.indexOf(VITE_DEPS)
  if (at < 0) return url.href
  url.pathname = url.pathname.slice(0, at) + PACKAGE_DIST + url.pathname.slice(at + VITE_DEPS.length)
  url.search = ''
  return url.href
}

// A static `new URL('./file', import.meta.url)` lets a bundler emit the file and rewrite the URL.
// `@vite-ignore`: in dev `vite.plugins.ts` serves the worker, so Vite must not resolve it.
const DEFAULT_SW_URL = unbundled(new URL(/* @vite-ignore */ './h5p-sw.js', import.meta.url).href)

/**
 * The Jobs worker as a file, for a page whose policy refuses a `blob:` worker. The same script
 * the element carries as a string; a bundler emits it beside the element like the Service Worker.
 */
const DEFAULT_JOBS_URL = unbundled(new URL(/* @vite-ignore */ './h5p-jobs.js', import.meta.url).href)

const BLOB_JOBS_SCRIPT: JobsScript = {
  label: 'blob: URL',
  url: () => URL.createObjectURL(new Blob([jobsWorkerSource], { type: 'text/javascript' })),
  release: (url) => URL.revokeObjectURL(url)
}

/** The runtime inside a directory: the dev server's, the default beside the element, or an `assets-base`. */
function assetsIn(base: string): FrameAssets {
  return {
    frameJs: new URL(ASSET_FILES.frameJs, base).href,
    frameCss: new URL(ASSET_FILES.frameCss, base).href,
    bootJs: new URL(ASSET_FILES.bootJs, base).href,
    l10nJs: new URL(ASSET_FILES.l10nJs, base).href,
    fonts: FRAME_FONTS.map(({ family, style, weight, file }) => ({ family, style, weight, url: new URL(`fonts/${file}`, base).href }))
  }
}

/**
 * A `runtime`'s `l10nJs`, resolved against the page: the worker takes only an absolute http(s) URL
 * and would drop a relative one silently. Absent, the frame stays English.
 */
function l10nFile(url: unknown): { l10nJs?: string } {
  if (typeof url !== 'string' || !url) return {}
  try {
    return { l10nJs: new URL(url, document.baseURI).href }
  } catch {
    return {}
  }
}

// The runtime is its own GPL-3.0 package, so no bundler may resolve this directory: resolved against
// the worker beside this script, as against `import.meta.url` minifying folded it into a static URL.
const DEFAULT_ASSETS_DIR = 'frame-assets/'

const DEFAULT_ASSETS: FrameAssets = import.meta.env.DEV
  ? assetsIn(new URL(DEV_ASSETS_BASE, location.href).href)
  : assetsIn(new URL(DEFAULT_ASSETS_DIR, DEFAULT_SW_URL).href)

/**
 * The language an element is in: its own `lang` or the nearest above it, across a shadow root to
 * its host, as HTML resolves it. An empty `lang` says it is unknown, which reads as none.
 */
function declaredLanguage(element: Element): string | undefined {
  for (let node: Node | null = element; node; node = node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentNode) {
    if (node instanceof Element && node.hasAttribute('lang')) return node.getAttribute('lang')?.trim() || undefined
  }
  return undefined
}

export type PlayerState = 'idle' | 'probing' | 'downloading' | 'indexing' | 'ready' | 'error'

export type { UserDataEntry } from './shared/protocol.js'

/**
 * `h5p.json`'s title, licence and authors, with `mainLibrary`: what a page shows beside the
 * player. Untrusted, so held to its shapes; a licence H5P has no name for is left out.
 */
export interface PackageMetadata extends ContentMetadata {
  mainLibrary?: string
}

/** Where the package's bytes come from, as the probe classified it. See `source`. */
export type PackageSource = SourceDescriptor

/** What supplied libraries the package did not carry, or newer versions of those it did. */
export interface LibraryBundle {
  /** The `libraries` source that won; for `pack`, where its parts are. */
  url: string
  /** The origin of `url`. No third party was asked if it is the page's own, or `fromCache` is true. */
  origin: string
  /** Read from a copy downloaded earlier, not fetched now. */
  fromCache: boolean
  /** For the pack: the libraries the package carries that played at the pack's newer version. */
  refreshed?: RefreshedLibrary[]
}

export type { DowngradedLibrary, RefreshedLibrary } from './shared/protocol.js'

/** Each library of a pack, with where its part is: the `pack` export of `@missing-elements/h5p-libraries`. */
export interface LibraryPack {
  libraries: Array<PackLibrary & { url: string }>
}

/**
 * Where `libraries="pack"` finds the pack: the pinned version on jsDelivr, whose index the worker
 * carries; a copy at `pack-base`, read there; or the `pack` property, which carries its index.
 */
type PackLocation =
  | { kind: 'pinned'; url: string }
  | { kind: 'base'; url: string }
  | { kind: 'given'; url: string; libraries: Array<PackLibrary & { url: string }> }

/** How many rounds of parts one index may ask for before it is taken to be going round in circles. */
const PLAN_ROUNDS = 4

/** What the `ready` event carries: everything the element knows about the package by then. */
export interface ReadyDetail {
  pkgId: string
  source: PackageSource | null
  metadata: PackageMetadata | null
  revision: string | null
  libraryBundle: LibraryBundle | null
  downgradedLibraries: DowngradedLibrary[]
}

export interface PlayerErrorDetail {
  code: ErrorCode
  message: string
  /** Present when a package declared libraries it does not carry. See the `libraries` attribute. */
  missingLibraries?: MissingLibraries
}

/**
 * What `resume` does with the saved state: `off` keeps none; `device` keeps it in this browser per
 * package build; `host` leaves it to the page (`userdata` events out, `userData` in).
 */
export type ResumeMode = 'off' | 'device' | 'host'

/** The `userdata` event: one value the content saved, or deleted (`data: null`). */
export interface UserDataDetail extends UserDataEntry {
  pkgId: string
  /** The build it was saved against, as the statements say it; `null` before the index has said. */
  revision: string | null
}

/** `resize`: the content's height, which the element follows unless `auto-resize="off"`. */
export interface PlayerResizeDetail {
  height: number
}

/** `statechange`: the state the element has just moved to, the same as its `state` property. */
export interface PlayerStateChangeDetail {
  state: PlayerState
}

export interface PlayerProgressDetail {
  /** 0–1, or `null` while the total is unknown (a host that exposes no length). */
  fraction: number | null
  loaded: number
  total: number | null
  /** `warm`: the libraries being pulled into the cache before the frame boots, on a host that honours `Range`. */
  phase: 'download' | 'libraries' | 'warm' | 'extract'
  entry?: string
}

/**
 * The element's box, `shadow.css`, adopted as a constructable stylesheet: a host's CSP
 * `style-src 'self'` blocks an inline `<style>`, and the frame collapses to 150px.
 */
let shadowSheet: CSSStyleSheet | null = null

function adoptShadowStyles(root: ShadowRoot): void {
  if ('adoptedStyleSheets' in root && typeof CSSStyleSheet.prototype.replaceSync === 'function') {
    if (!shadowSheet) {
      shadowSheet = new CSSStyleSheet()
      shadowSheet.replaceSync(SHADOW_CSS)
    }
    root.adoptedStyleSheets = [shadowSheet]
    return
  }
  // A browser without constructable stylesheets: the inline element, and the CSP caveat above.
  const style = document.createElement('style')
  style.textContent = SHADOW_CSS
  root.prepend(style)
}

/** The values of `resume` that keep the state on the device. */
const RESUME_ON = new Set(['', 'device', 'on', 'resume', 'true'])
/** The values that say off in so many words; any other a flag does not take is off too, and said to be none. */
const SAID_OFF = new Set(['off', 'false'])
/** The values of `trusted` that trust a package: the bare attribute, its name, `true` and `on`. */
const TRUSTED_ON = new Set(['', 'trusted', 'true', 'on'])

/** A save from a frame, which the element takes by its token rather than by who sent it. */
const isUserDataMessage = (data: unknown): data is Extract<FromFrameMessage, { type: 'user-data' }> =>
  typeof data === 'object' &&
  data !== null &&
  (data as { channel?: unknown }).channel === 'h5p-player' &&
  (data as { type?: unknown }).type === 'user-data'

/** The setters a page may call before the tag is defined: see `upgradeProperties`. */
const UPGRADED_PROPERTIES = new Set(['preload', 'resume', 'saveInterval', 'trusted', 'userData', 'user', 'runtime', 'pack', 'src', 'file'])

export class H5PPlayerElement extends HTMLElement {
  /**
   * The two attributes a change of which does something at once. Every other one is read when a
   * load starts or the package is registered, so a change takes effect on the next load.
   */
  static get observedAttributes(): string[] {
    return ['src', 'auto-resize']
  }

  private iframe: HTMLIFrameElement
  private jobs: JobsWorkerHandle | null = null
  private routes: Routes | null = null
  private registration: ServiceWorkerRegistration | null = null
  /** The worker being found or brought up to date, while it is: every load meanwhile waits on it. */
  private workerSetup: Promise<Routes> | null = null
  private currentFile: File | null = null
  private currentSource: SourceDescriptor | null = null
  private load: AbortController | null = null
  private connected = false
  private internalState: PlayerState = 'idle'
  private internalPkgId: string | null = null
  /** The package's xAPI `context.revision`, once its index says. See `revision`. */
  private internalRevision: string | null = null
  /**
   * Whether the index has answered for the revision, even with none. Until then statements are held
   * so each carries it: on a host without `Range` the frame boots before the fingerprint exists.
   */
  private revisionSettled = false
  /** `h5p.json`'s metadata and content type, once the index has read them. See `metadata`. */
  private internalMetadata: PackageMetadata | null = null
  /** The libraries this load attached, bundle and pack parts, by package id: their jobs are its. */
  private attachedSources = new Map<string, SourceDescriptor>()
  /** The bundle that supplied the libraries, once one has. See `libraryBundle`. */
  private internalLibraryBundle: LibraryBundle | null = null
  /** What played at an older minor than the content names, once the index has said. See `downgradedLibraries`. */
  private internalDowngraded: DowngradedLibrary[] = []
  private heldStatements: HeldStatement[] = []
  /**
   * The package played before this load, and its revision: a statement the old document sent as it
   * left arrives while `internalPkgId` is null, and is stamped with its own build.
   */
  private previousStamp: { pkgId: string; stateId: string; revision: string | null; earlier: string[] } | null = null
  /** When the package the stamp names was replaced: its document's last words come just after. */
  private previousAt = 0
  /**
   * What the saved state is kept under: the package's address, without the validators a redeploy
   * changes (`stateIdOf`). The package's own id for a picked file, which has no address.
   */
  private internalStateId: string | null = null
  /** The other package ids the worker lists for this load's address, where an older release kept state. */
  private earlierIds: string[] = []
  /** The last `clearUserData()`: an older row found for that address later was saved before it. */
  private cleared: { stateId: string; at: number } | null = null
  /** Large deflated entries, in archive order, waiting to be pulled before the content asks. */
  private prefetchQueue: PrefetchEntry[] = []
  /** What the host handed in for the next load under `resume="host"`. */
  private hostUserData: UserDataEntry[] | null = null
  /**
   * The token the frame's document saves under. `clearUserData()` withdraws it, so a save from the
   * document still running (its last, sent as it goes) cannot bring back what the host cleared.
   */
  private userDataSession: string | null = null
  private lateSaves: ReturnType<typeof setTimeout> | undefined
  /** The inline height auto-resize last wrote, so turning it off takes back that one only. */
  private writtenHeight: string | null = null
  /**
   * The resume mode this load started with, read once: a host switching the attribute mid-load
   * would otherwise get a frame started under one mode and answered under another.
   */
  private loadResumeMode: ResumeMode = 'off'
  /** `saveInterval` as this load read it, for the same reason. */
  private loadSaveInterval = SAVE_INTERVAL_S
  /** The learner the host named, for the statements' actor; handed to the frame as it boots. */
  private userValue: FrameUser | null = null
  private runtimeValue: FrameAssets | null = null
  private packValue: Array<PackLibrary & { url: string }> | null = null
  /**
   * The mode the frame holding `userDataSession` was answered under, which its saves follow. Apart
   * from `loadResumeMode`: a straggler save can arrive after the next load has begun.
   */
  private userDataMode: ResumeMode = 'off'
  private prefetching: string | null = null
  /**
   * Where this element sent its frame, or `null` while the frame shows nothing. Not the frame's
   * `src`, which is set only for a frame out of the document: see `navigateFrame`.
   */
  private frameLocation: string | null = null
  /**
   * The `src` the markup had as the tag was defined, whose callback an upgrade replays after the
   * constructor, and after any `file` the page set before then; `undefined` once replayed.
   */
  private markupSrc: string | null | undefined

  constructor() {
    super()
    const root = this.attachShadow({ mode: 'open' })
    root.innerHTML = `<div class="viewport"><iframe part="frame" allow="fullscreen" title="${FRAME_TITLE}"></iframe></div>`
    adoptShadowStyles(root)
    this.iframe = root.querySelector('iframe')!
    this.markupSrc = this.getAttribute('src')
    this.upgradeProperties()
  }

  /**
   * Hands the accessors what a page set before the tag was defined: until then a value is a plain
   * property of the object, in front of the accessor, which would never see it or a later one.
   */
  private upgradeProperties(): void {
    const own = this as unknown as Record<string, unknown>
    // In the order the page set them; nothing loads before the element is connected.
    const set = Object.keys(this).filter((name) => UPGRADED_PROPERTIES.has(name))
    for (const name of set) {
      const value = own[name]
      delete own[name]
      own[name] = value
    }
    // No callback runs for what the constructor sets, so the order is kept here: a new `src` wins.
    if (set.includes('file') && set.indexOf('src') > set.indexOf('file')) this.currentFile = null
  }

  /* ---------------------------------------------------------------- public surface */

  get src(): string | null {
    return this.getAttribute('src')
  }

  set src(value: string | null) {
    if (value === null) this.removeAttribute('src')
    else this.setAttribute('src', value)
  }

  /**
   * Whether to pull large deflated media before it is asked for: `none` (default) fetches on
   * request, `auto` starts once the content is up, spending bandwidth on video that may never play.
   */
  get preload(): 'none' | 'auto' {
    return this.getAttribute('preload') === 'auto' ? 'auto' : 'none'
  }

  set preload(value: 'none' | 'auto') {
    this.setAttribute('preload', value)
  }

  /**
   * Whether the content resumes where the learner left off. Off by default: on a shared machine the
   * state one student leaves would be picked up by the next. Next load; see `ResumeMode`.
   */
  get resume(): ResumeMode {
    const value = this.getAttribute('resume')?.trim().toLowerCase()
    if (value === 'host') return 'host'
    // The bare attribute, `on`, its name, and `true` as a framework writes it. Anything else is
    // off: `resume="false"` once kept a learner's answers on a machine the host meant to keep clean.
    return value !== undefined && RESUME_ON.has(value) ? 'device' : 'off'
  }

  /** `resume` as a load reads it, with a word on the console for a value that is none of its own. */
  private resumeForLoad(): ResumeMode {
    const value = this.getAttribute('resume')
    if (this.resume === 'off' && value !== null && !SAID_OFF.has(value.trim().toLowerCase())) {
      console.warn(`[h5p-player] resume takes "device", "host" or "off", not ${JSON.stringify(value)}: nothing is saved.`)
    }
    return this.resume
  }

  /** A word on the console for a `trusted` that is none of its values: the package plays untrusted. */
  private warnOfTrusted(): void {
    const value = this.getAttribute('trusted')
    if (value !== null && !this.trusted && !SAID_OFF.has(value.trim().toLowerCase())) {
      console.warn(`[h5p-player] trusted takes no value, "true" or "off", not ${JSON.stringify(value)}: the package plays untrusted.`)
    }
  }

  /** A boolean too, as a framework hands a custom element `resume={saving}`. */
  set resume(value: ResumeMode | boolean | null | undefined) {
    if (value === true) this.setAttribute('resume', '')
    else if (!value || value === 'off') this.removeAttribute('resume')
    else this.setAttribute('resume', value)
  }

  /**
   * Seconds between the saves `resume` makes while the content runs, and after each `completed` or
   * `progressed` statement and on unload. 10 by default, at least 1; next load.
   */
  get saveInterval(): number {
    const value = Number(this.getAttribute('save-interval'))
    return Number.isFinite(value) && value >= 1 ? value : SAVE_INTERVAL_S
  }

  set saveInterval(value: number) {
    this.setAttribute('save-interval', String(value))
  }
  /**
   * Plays the package as it is, with its own code: for one the host made. Without it a package plays
   * as data: libraries from `libraries` (the pack if unset), only H5P's file types. Next load.
   */
  get trusted(): boolean {
    // Any other value is untrusted: React 18 writes `trusted={false}` as `trusted="false"`.
    const value = this.getAttribute('trusted')
    return value !== null && TRUSTED_ON.has(value.trim().toLowerCase())
  }

  set trusted(value: boolean) {
    this.toggleAttribute('trusted', Boolean(value))
  }


  /**
   * Under `resume="host"`, the state to hand the content on the next load: what earlier
   * `userdata` events carried, as the host kept it. Read by the load, so set it before `src`.
   */
  get userData(): UserDataEntry[] | null {
    return this.hostUserData
  }

  set userData(value: UserDataEntry[] | null) {
    this.hostUserData = value
  }

  /**
   * Forgets the state kept on this device for the package loaded now, or last. Saves from the
   * running document are dropped, so it stays cleared until the next load.
   */
  async clearUserData(): Promise<void> {
    const pkgId = this.internalPkgId ?? this.previousStamp?.pkgId
    const stateId = this.internalStateId ?? this.previousStamp?.stateId
    const earlier = this.internalPkgId ? this.earlierIds : (this.previousStamp?.earlier ?? [])
    this.userDataSession = null
    this.userDataMode = 'off'
    if (!pkgId || !stateId) return
    // The load may not know yet which ids the address had: what it then finds under them stays behind.
    this.cleared = { stateId, at: Date.now() }
    // Rows from before the state was kept by address sit under package ids, this one's and earlier deploys'.
    for (const under of new Set([stateId, pkgId, ...earlier])) await clearUserData(under)
  }

  /** A `File` from a picker. Setting it loads, and takes precedence over `src`. */
  get file(): File | null {
    return this.currentFile
  }

  set file(value: File | null) {
    this.currentFile = value
    // Like `src`: a value set before the element is connected loads on connection, and clearing
    // it empties the player rather than failing it.
    if (!this.connected) return
    if (value) void this.startLoad()
    else this.clear()
  }

  get state(): PlayerState {
    return this.internalState
  }

  get pkgId(): string | null {
    return this.internalPkgId
  }

  /**
   * Which build is playing, as each `xapi` and `finished` statement's `context.revision` says:
   * `sha256:…` over the archive's index, then any attached bundle's. `null` until indexed.
   */
  get revision(): string | null {
    return this.internalRevision
  }

  /**
   * Where the bytes come from: `range-http` (read in place, `Range` honoured), `chunked`
   * (downloaded first) or `file` (picked), with size and the host's validator. `null` until loaded.
   */
  get source(): PackageSource | null {
    return this.internalPkgId && this.currentSource ? { ...this.currentSource } : null
  }

  /** `h5p.json`'s metadata and content type, `null` until the package is indexed. See `PackageMetadata`. */
  get metadata(): PackageMetadata | null {
    return this.internalMetadata ? { ...this.internalMetadata } : null
  }

  /**
   * The bundle that supplied the libraries this package did not carry, or `null` when it carried
   * its own, or none have been supplied yet. See `LibraryBundle`.
   */
  get libraryBundle(): LibraryBundle | null {
    return this.internalLibraryBundle ? { ...this.internalLibraryBundle } : null
  }

  /**
   * Libraries the content names at a newer minor than any source has, played at the newest older
   * one (`downgrade-libraries`) as `{ library, from, to }`; empty if none. The load's own.
   */
  get downgradedLibraries(): DowngradedLibrary[] {
    return this.internalDowngraded.map((library) => ({ ...library }))
  }

  /** The resolved Service Worker scope the routes live under. Read-only, `null` until registered. */
  get scope(): string | null {
    return this.routes?.base ?? null
  }

  /* ---------------------------------------------------------------- lifecycle */

  connectedCallback(): void {
    this.connected = true
    this.stopHearingLateSaves()
    window.addEventListener('message', this.onWindowMessage)
    window.addEventListener('pagehide', this.onPageHidden)
    document.addEventListener('visibilitychange', this.onPageHidden)
    serviceWorkers()?.addEventListener('message', this.onServiceWorkerMessage)
    if (this.src || this.currentFile) void this.startLoad()
  }

  disconnectedCallback(): void {
    this.connected = false
    window.removeEventListener('message', this.onWindowMessage)
    // The frame posts its last save as removal unloads it, which arrives after this returns.
    window.addEventListener('message', this.onLateSave)
    this.lateSaves = setTimeout(() => this.stopHearingLateSaves(), LATE_SAVE_MS)
    window.removeEventListener('pagehide', this.onPageHidden)
    document.removeEventListener('visibilitychange', this.onPageHidden)
    window.removeEventListener('resize', this.onWindowResize)
    serviceWorkers()?.removeEventListener('message', this.onServiceWorkerMessage)
    this.abortLoad()
    this.jobs?.terminate()
    this.jobs = null
    // Out of the document the frame has no browsing context, so this navigates nothing; put back,
    // it would otherwise load whatever its `src` last named before the next load could say.
    this.iframe.removeAttribute('src')
    this.frameLocation = null
  }

  attributeChangedCallback(name: string, previous: string | null, next: string | null): void {
    if (previous === next) return
    if (name === 'src') {
      // A new `src` wins over a file picked earlier, as on `<video>`, connected or not; the markup's
      // own, replayed by an upgrade, does not beat a `file` the page set after it.
      const replayed = previous === null && next === this.markupSrc
      this.markupSrc = undefined
      if (!replayed) this.currentFile = null
    }
    if (!this.connected) return

    if (name === 'src') {
      // Removing `src` clears the player rather than trying to load nothing. A host that wants
      // to reload the same URL removes and re-sets it, and that must not emit an error in between.
      if (next === null) {
        this.clear()
        return
      }

      void this.startLoad()
      return
    }

    // Handing the height back to the host: the inline height this element wrote would otherwise
    // outlive the choice. Only that one: a host may have set its own since.
    if (name === 'auto-resize' && next === 'off') {
      if (this.writtenHeight !== null && this.style.height === this.writtenHeight) this.style.removeProperty('height')
      this.writtenHeight = null
    }
  }

  /**
   * Whether the element follows the content's height, unless `auto-resize="off"`. On by default, as
   * the alternative is a 150px frame; off lets a host size it, as the inline height wins.
   */
  private get autoResizes(): boolean {
    return this.getAttribute('auto-resize') !== 'off'
  }

  /* ---------------------------------------------------------------- loading */

  private abortLoad(): void {
    // Statements the content sent before the load ended are still the learner's record: they go
    // out now, without a revision if none was ever known, rather than nowhere.
    this.releaseStatements()
    this.load?.abort()
    this.load = null
    this.prefetchQueue = []
    this.prefetching = null
    if (this.internalPkgId) {
      this.postToJobs({ type: 'abort', pkgId: this.internalPkgId })
    }
  }

  /**
   * Holds a shared lock on the package while it is loaded here: eviction, in any tab, never picks a
   * locked package, so a learner mid-video is safe from a quota squeeze. Released on abort.
   */
  private holdPackage(pkgId: string, signal: AbortSignal): void {
    const locks = (navigator as { locks?: LockManager }).locks
    if (!locks) return

    const untilAborted = new Promise<void>((resolve) => {
      signal.addEventListener('abort', () => resolve(), { once: true })
    })
    // Rejects only when aborted before it was granted, which is nothing to report.
    void locks
      .request(packageLockName(pkgId, 'playing'), { mode: 'shared', signal }, () => untilAborted)
      .catch(() => {})
  }

  /**
   * Sends the frame to `url`, or empties it with `null`, adding no history step: each navigation of
   * a frame holding a document adds one, so Back walked through old packages.
   */
  private navigateFrame(url: string | null): void {
    if (url === this.frameLocation) return
    this.frameLocation = url
    // Replaced, the first navigation too: setting `src` on a frame whose first document has
    // loaded adds a step to the page's history in WebKit, and Back then empties the frame.
    const frame = this.iframe.contentWindow
    if (frame) frame.location.replace(url ?? 'about:blank')
    else if (url !== null) this.iframe.src = url
  }

  /** Empties the player without an error: what removing `src`, or setting `file` to null, means. */
  private clear(): void {
    this.abortLoad()
    this.navigateFrame(null)
    this.iframe.title = FRAME_TITLE
    this.forgetPackage()
    this.setState('idle')
  }

  /** No package loaded here any more; what it was is kept only to stamp its stragglers. */
  private forgetPackage(): void {
    if (this.internalPkgId) {
      this.previousStamp = { pkgId: this.internalPkgId, stateId: this.internalStateId ?? this.internalPkgId, revision: this.internalRevision, earlier: this.earlierIds }
      this.previousAt = Date.now()
    }
    this.internalPkgId = null
    this.internalStateId = null
    this.earlierIds = []
    this.internalRevision = null
    this.internalMetadata = null
    this.internalLibraryBundle = null
    this.internalDowngraded = []
    this.currentSource = null
    this.attachedSources.clear()
  }

  private async startLoad(): Promise<void> {
    this.abortLoad()

    const controller = new AbortController()
    this.load = controller
    const { signal } = controller
    const step = abortable(signal)

    this.navigateFrame(null)
    this.iframe.title = FRAME_TITLE
    this.forgetPackage()
    this.revisionSettled = false
    this.loadResumeMode = this.resumeForLoad()
    this.warnOfTrusted()
    this.loadSaveInterval = this.saveInterval

    try {
      this.setState('probing')

      const routes = step(await this.ensureWorker())
      const { descriptor, pkgId, stateId } = step(await this.resolveSource(signal))

      this.currentSource = descriptor
      this.internalPkgId = pkgId
      this.internalStateId = stateId
      this.holdPackage(pkgId, signal)

      // Under a key of this load's own: another player on the origin may show the same package with
      // other settings, and the row is shared. An older worker keeps the row's alone.
      const view = loadKey()
      // Asked whatever `resume` is: `clearUserData()` forgets what sits under those ids too.
      const earlier = stateId !== pkgId
      const registered = step(await this.send({ type: 'register', record: this.recordFor(pkgId, descriptor), view, ...(earlier && { earlier }) }))
      const load: LoadRef = registered.ok && registered.type === 'ack' && registered.views ? { pkgId, view } : { pkgId }
      this.earlierIds = (registered.ok && registered.type === 'ack' && registered.earlier) || []
      // A clear that came before the worker named them reaches them now, whatever `resume` is.
      if (this.cleared?.stateId === stateId) adoptOlder(stateId, this.earlierIds, this.cleared.at).catch(() => {})

      if (descriptor.type === 'file' && this.currentFile) {
        const handed = step(await this.send({ type: 'file', pkgId, file: this.currentFile }))
        // A worker that cannot read the File (WebKit, framed by another site: #309) reads a copy
        // the Jobs worker stores whole, as a download from a host without `Range` is stored.
        if (handed.ok && handed.type === 'ack' && handed.unreadable) {
          this.setState('downloading')
          step(await this.runDownload(pkgId, descriptor, signal, 'download'))
        }
      }

      // `?resume=1` and `?user=1` make the boot script ask for the state and the learner first, and
      // `state=` names what the content's id is made from. In the URL, so mixed versions cope.
      const flags = [this.loadResumeMode === 'off' ? '' : 'resume=1', this.userValue ? 'user=1' : '', stateId === pkgId ? '' : `state=${stateId}`].filter(Boolean)
      const frameUrl = `${routes.frame}${loadSegment(load)}${flags.length ? `?${flags.join('&')}` : ''}`
      let indexed: IndexResult

      if (descriptor.type === 'chunked') {
        this.setState('downloading')
        indexed = step(await this.downloadAndIndex(load, descriptor, signal, frameUrl))
      } else {
        this.setState('indexing')
        // A picked file is local, so the libraries' own dependencies are followed at once; over
        // HTTP each `library.json` would be two requests, so they are followed once warmed.
        const remote = descriptor.type === 'range-http'
        indexed = step(await this.index(load, signal, !remote))
        // Libraries are pulled in a few requests before the frame boots, as on demand each file
        // costs one or two round trips. It cannot fail the load: the frame boots on what landed.
        if (remote && indexed.warm.length > 0) {
          step(await this.runWarm(pkgId, descriptor, indexed.warm, signal))
        }
        if (remote) indexed = step(await this.index(load, signal, true))
      }

      this.iframe.title = frameTitle(indexed.title)
      this.reportDowngrades(indexed.downgraded)
      this.internalRevision = indexed.revision ?? null
      this.internalMetadata = packageMetadata(indexed)
      this.revisionSettled = true
      this.releaseStatements()
      // A state saved before this answer (frame booted early without `Range`) is stamped with the
      // build now, so the next load can check it. If the stamp fails, the load stays up.
      if (this.loadResumeMode === 'device' && this.internalRevision) {
        adoptRevision(stateId, pkgId, this.internalRevision).catch(() => {})
      }

      this.prefetchQueue = [...indexed.prefetch]
      // A download that booted early already has its frame; the final index only swapped the worker
      // onto the real one. Otherwise the registration must be `activated` first, or it 404s.
      if (this.frameLocation !== frameUrl) this.navigateFrame(frameUrl)
      else if (this.internalState === 'ready') this.advancePrefetch()
    } catch (error) {
      if (signal.aborted) return
      this.fail(error)
    }
  }

  /**
   * Downloads a package from a host that ignores `Range`, booting once the forward index says the
   * runtime has what it needs. The final index (central directory) finds missing libraries.
   */
  private async downloadAndIndex(
    load: LoadRef,
    source: SourceDescriptor,
    signal: AbortSignal,
    frameUrl: string
  ): Promise<IndexResult> {
    const step = abortable(signal)
    let booted = false
    let downloaded = false
    let attempt: Promise<void> | null = null
    // The pack's parts are attached while the package still arrives, so the frame boots early with
    // them. A part that will not come leaves the final index to decide.
    const sources = this.librarySources()
    let pack = sources.includes('pack') ? this.packLocation() : null
    const fill = sources[0] === 'pack'

    const tryBoot = () => {
      if (booted || attempt || signal.aborted) return
      let again = false
      attempt = (async () => {
        const offer = pack ? step(await this.packOffer(pack, { refresh: this.refreshesLibraries, fill })) : undefined
        const reply = step(await this.send({ type: 'index', ...load, ...(offer ? { pack: offer } : {}) }))
        if (booted || !reply.ok || reply.type !== 'indexed') return
        if (reply.plan && pack) {
          const location = pack
          // Not again on the next report, should the parts fail: the final index will try.
          pack = null
          step(await this.supplyParts(load, reply.plan, location, signal, { quiet: true }))
          pack = location
          // At once, not on the next report: a small archive may send no other.
          again = true
          return
        }
        // Only a partial index says `ready`, after the dependency walk. A whole download answers
        // none: booting on that let the runtime ask for a library before its bundle was attached.
        if (reply.ready === true) {
          booted = true
          this.iframe.title = frameTitle(reply.title)
          // The frame says `ready` long before the final index: the manifest is read already.
          this.internalMetadata = packageMetadata(reply)
          this.navigateFrame(frameUrl)
        }
      })()
        .catch(() => {
          // Too early to index, or the index cannot yet boot: the next progress report asks again.
        })
        .finally(() => {
          attempt = null
          // Once the download is whole, the final index below is the one to ask.
          if (again && !downloaded) tryBoot()
        })
    }

    step(await this.runDownload(load.pkgId, source, signal, 'download', tryBoot))
    downloaded = true
    // oxlint-disable-next-line typescript/await-thenable -- set in a closure, which narrowing cannot see
    if (attempt) step(await attempt)

    // A frame already up keeps its state; the rest of this is the worker's bookkeeping. And it
    // keeps its libraries: a folder the runtime has read is not replaced under it.
    if (!booted) this.setState('indexing')
    return this.index(load, signal, true, booted ? false : this.refreshesLibraries)
  }

  /**
   * Indexes the package; with `libraries` (untrusted defaults to the pack), fetches what it lacks
   * from those sources in order, indexing after each. Without, one call reports what is missing.
   */
  private async index(load: LoadRef, signal: AbortSignal, deep = false, refresh = this.refreshesLibraries): Promise<IndexResult> {
    const sources = this.librarySources()
    const packAt = sources.indexOf('pack')
    let pack = packAt >= 0 ? this.packLocation() : null
    let fill = packAt === 0
    let next = fill ? 1 : 0
    const step = abortable(signal)
    let packFailure: unknown = null
    let rounds = 0
    // Read once, as `refresh` is: the attribute takes effect on the next load, not halfway through.
    const mayDowngrade = this.downgradesLibraries
    let downgrade = false

    for (;;) {
      try {
        let offer: PackOffer | undefined
        if (pack) {
          try {
            offer = step(await this.packOffer(pack, { refresh, fill, downgrade }))
          } catch (error) {
            // The index of the host's copy cannot be read, and none was read before: on without
            // the pack, which a package that carries its libraries does not need.
            if (signal.aborted) throw error
            packFailure = error
            pack = null
          }
        }
        const reply = step(await this.send({ type: 'index', ...load, ...(deep ? { deep } : {}), ...(offer ? { pack: offer } : {}) }))
        if (!(reply.ok && reply.type === 'indexed' && reply.plan && pack)) return indexResultOf(reply)

        if (++rounds > PLAN_ROUNDS) throw new PlayerError('bad-archive', 'The library pack kept asking for parts it had already supplied')
        try {
          step(await this.supplyParts(load, reply.plan, pack, signal))
        } catch (error) {
          if (signal.aborted) throw error
          // A refresh that cannot be had is given up: the package plays as exported, never fails.
          if (refresh && reply.plan.refreshed.length > 0) {
            refresh = false
            continue
          }
          packFailure = error
          pack = null
        }
      } catch (error) {
        const missing = error instanceof PlayerError ? error.missingLibraries : undefined
        if (!missing) throw error
        const source = sources[next++]
        if (source === 'pack') {
          if (pack) fill = true
          continue
        }
        if (!source) {
          // Only after every source, so a later one with the version named beats an older (#85).
          if (!downgrade && mayDowngrade) {
            downgrade = true
            // Kept with the load's settings, so a worker started again serves the same folders.
            step(await this.send({ type: 'attach-libraries', ...load, downgrade: true }))
            continue
          }
          if (!packFailure) throw error
          const reason = packFailure instanceof Error ? packFailure.message : String(packFailure)
          throw new PlayerError(
            'bad-archive',
            `This package is missing ${missing.folders.join(', ')}, and the library pack did not supply them: ${reason}`,
            { cause: packFailure, missingLibraries: missing }
          )
        }

        try {
          step(await this.supplyLibraries(load, missing, source, signal))
        } catch (failure) {
          if (signal.aborted || next >= sources.length) throw failure
        }
        // Round again: either it is complete now, or the index names what is still absent and
        // the next source, if there is one, is asked for that.
      }
    }
  }

  /** `refresh-libraries`: on unless `off`. Read by the load. */
  private get refreshesLibraries(): boolean {
    return this.getAttribute('refresh-libraries')?.trim() !== 'off'
  }

  /** `downgrade-libraries`: on unless `off`. Read by the load. */
  private get downgradesLibraries(): boolean {
    return this.getAttribute('downgrade-libraries')?.trim() !== 'off'
  }

  /**
   * Records what played at an older minor than the content names (`downgradedLibraries`, console):
   * the version it was made for is in no source, so what it added is left out.
   */
  private reportDowngrades(downgraded: DowngradedLibrary[] | undefined): void {
    if (!downgraded?.length) return
    this.internalDowngraded = downgraded
    console.warn(
      `[h5p-player] played at an older version than the content names, since no library source has it: ` +
        `${downgraded.map(({ library, from, to }) => `${library} ${from} → ${to}`).join(', ')}. ` +
        'What the newer version added is left out; downgrade-libraries="off" refuses such a package instead.'
    )
  }

  /** Where `libraries="pack"` is: the `pack` property, else a `pack-base`, else the pinned pack on jsDelivr. */
  private packLocation(): PackLocation {
    if (this.packValue?.length) {
      return { kind: 'given', url: new URL('.', this.packValue[0].url).href, libraries: this.packValue }
    }
    const base = this.getAttribute('pack-base')?.trim()
    if (base) return { kind: 'base', url: new URL(base.endsWith('/') ? base : `${base}/`, document.baseURI).href }
    return { kind: 'pinned', url: LIBRARY_PACK_BASE }
  }

  /** The pack as an `index` offers it: the worker's own index for the pinned one, else the copy's. */
  private async packOffer(
    pack: PackLocation,
    { refresh, fill, downgrade = false }: { refresh: boolean; fill: boolean; downgrade?: boolean }
  ): Promise<PackOffer> {
    const asked = { refresh, fill, ...(downgrade ? { downgrade } : {}) }
    if (pack.kind === 'pinned') return { pinned: true, ...asked }
    return { libraries: pack.kind === 'given' ? pack.libraries : await packIndexAt(pack.url), ...asked }
  }

  /**
   * Downloads the pack parts an index asked for, all at once, each checked against its hash, and
   * attaches them with the folders they replace; a kept part needs no request.
   */
  private async supplyParts(load: LoadRef, plan: PackPlan, pack: PackLocation, signal: AbortSignal, { quiet = false } = {}): Promise<void> {
    const step = abortable(signal)
    const parts = step(await Promise.all(
      plan.parts.map(async (part) => ({
        pkgId: step(await partPkgId(part.sha256)),
        sha256: part.sha256,
        source: { type: 'chunked', url: part.url, size: part.size, validator: null } satisfies SourceDescriptor
      }))
    ))
    step(await Promise.all(
      parts.map(({ pkgId, source }) =>
        // The pack is the host's choice: it serves its libraries whatever the package's trust.
        this.send({ type: 'register', record: { ...this.recordFor(pkgId, source), role: 'libraries', untrusted: undefined } })
      )
    ))
    for (const { pkgId, source } of parts) {
      this.holdPackage(pkgId, signal)
      this.attachedSources.set(pkgId, source)
    }

    if (!quiet) this.setState('downloading')
    const fetched = step(await this.runPartDownloads(parts, signal))

    if (!quiet) this.setState('indexing')
    step(await Promise.all(parts.map(({ pkgId }) => this.send({ type: 'index', pkgId }))))
    step(await this.send({ type: 'attach-libraries', ...load, parts: parts.map(({ pkgId }) => pkgId), superseded: plan.superseded }))

    const before = this.internalLibraryBundle?.refreshed ? this.internalLibraryBundle : null
    this.internalLibraryBundle = {
      url: pack.url,
      origin: new URL(pack.url).origin,
      fromCache: !fetched && (before?.fromCache ?? true),
      refreshed: [...(before?.refreshed ?? []), ...plan.refreshed]
    }
  }

  /**
   * Has the Jobs worker download the parts, all at once, and reports them as one `libraries`
   * progress. Resolves whether a byte came over the network: a part kept from before answers at once.
   */
  private runPartDownloads(parts: Array<{ pkgId: string; sha256: string; source: SourceDescriptor & { type: 'chunked' } }>, signal: AbortSignal): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const pending = new Set(parts.map(({ pkgId }) => pkgId))
      if (pending.size === 0) return resolve(false)
      const jobs = this.ensureJobs()
      const total = parts.reduce((sum, { source }) => sum + (source.size ?? 0), 0)
      const loaded = new Map<string, number>()
      let fetched = false

      const finish = (error?: PlayerError) => {
        jobs.removeEventListener('message', onMessage)
        if (error) reject(error)
        else resolve(fetched)
      }
      const onMessage = (event: MessageEvent<FromJobsMessage>) => {
        const message = event.data
        if (!pending.has(message.pkgId) || message.entry) return
        if (message.type === 'progress') {
          fetched = true
          loaded.set(message.pkgId, message.loaded)
          const sum = [...loaded.values()].reduce((a, b) => a + b, 0)
          this.emitProgress({ phase: 'libraries', loaded: sum, total, fraction: fractionOf({ loaded: sum, total }) })
          return
        }
        pending.delete(message.pkgId)
        if (message.type === 'failed') finish(new PlayerError(message.code, message.message))
        else if (pending.size === 0) finish()
      }

      jobs.addEventListener('message', onMessage)
      signal.addEventListener('abort', () => finish(), { once: true })
      for (const { pkgId, sha256, source } of parts) this.postToJobs({ type: 'download', pkgId, source, sha256 })
    })
  }

  /**
   * Registers a second package as the source of the missing libraries. Every failure on the way
   * (unreachable URL, not an archive, lacking them too) is reported as one: these are missing.
   */
  private async supplyLibraries(
    load: LoadRef,
    missing: MissingLibraries,
    source: { url: string },
    signal: AbortSignal
  ): Promise<void> {
    const url = new URL(source.url, document.baseURI).href
    const step = abortable(signal)

    try {
      let descriptor: RemoteSourceDescriptor
      try {
        descriptor = step(await probeSource(url, signal, { code: true }))
      } catch (error) {
        if (signal.aborted) throw error
        // Source unreachable, but a bundle downloaded from it earlier serves as well: an installed
        // app plays a stripped export offline. Silence is a no: workers before 0.1.7 never answer.
        const reply = step(await this.send({ type: 'find-downloaded-libraries', url }, SILENT_ANSWER_TIMEOUT_MS).catch(() => null))
        const earlier = reply?.ok && reply.type === 'downloaded-libraries' ? reply.pkgId : null
        if (!earlier) throw error

        this.setState('indexing')
        step(await this.send({ type: 'index', pkgId: earlier }))
        step(await this.send({ type: 'attach-libraries', ...load, libraryPkgId: earlier }))
        this.holdPackage(earlier, signal)
        // Read from the chunk store, which knows the size: the URL only names it.
        this.attachedSources.set(earlier, { type: 'chunked', url, size: null })
        this.internalLibraryBundle = { url, origin: new URL(url).origin, fromCache: true }
        return
      }
      const libraryPkgId = step(await remotePkgId(url, descriptor.validator))

      // Downloaded once, not read over `Range` even where supported: a bundle is read exhaustively,
      // so a few hundred ranged round trips cost far more than a few megabytes at once.
      const bundle: SourceDescriptor = {
        type: 'chunked',
        url,
        size: descriptor.size,
        validator: descriptor.validator,
        sameOrigin: descriptor.sameOrigin
      }

      step(await this.send({
        type: 'register',
        // The bundle is the host's choice: it serves its libraries whatever the package's trust.
        record: { ...this.recordFor(libraryPkgId, bundle), role: 'libraries', untrusted: undefined }
      }))

      this.setState('downloading')
      step(await this.runDownload(libraryPkgId, bundle, signal, 'libraries'))

      this.setState('indexing')
      step(await this.send({ type: 'index', pkgId: libraryPkgId }))
      step(await this.send({ type: 'attach-libraries', ...load, libraryPkgId }))
      // Held like the package: eviction would otherwise be free to take the bundle it reads from.
      this.holdPackage(libraryPkgId, signal)
      this.attachedSources.set(libraryPkgId, bundle)
      this.internalLibraryBundle = { url, origin: new URL(url).origin, fromCache: false }
    } catch (error) {
      if (signal.aborted) throw error
      const reason = error instanceof Error ? error.message : String(error)
      throw new PlayerError(
        'bad-archive',
        `This package is missing ${missing.folders.join(', ')}, and ${url} did not supply them: ` +
          `${reason}`,
        { cause: error, missingLibraries: missing }
      )
    }
  }

  /**
   * Origins the host vouches for, added to the frame's policy for content reaching somewhere the
   * built-in list cannot know of (a tenant's Panopto host, an in-house CDN). Only hosts are kept.
   */
  private allowOrigins(): string[] {
    const value = this.getAttribute('allow-origins')?.trim()
    return value ? value.split(/\s+/) : []
  }

  /**
   * The `libraries` attribute, read by `parseLibrarySources`. An untrusted package's own folders do
   * not count, so without the attribute it takes the pack: otherwise nothing could play it.
   */
  private librarySources(): LibrarySource[] {
    return parseLibrarySources(this.getAttribute('libraries')?.trim() || (this.trusted ? null : 'pack'))
  }

  private async resolveSource(
    signal: AbortSignal
  ): Promise<{ descriptor: SourceDescriptor; pkgId: string; stateId: string }> {
    if (this.currentFile) {
      const file = this.currentFile
      const descriptor: SourceDescriptor = {
        type: 'file',
        name: file.name,
        size: file.size,
        lastModified: file.lastModified
      }
      const pkgId = await filePkgId(file)
      return { descriptor, pkgId, stateId: pkgId }
    }

    const src = this.src
    if (!src) throw new PlayerError('network', 'No src or file was set')

    const url = new URL(src, document.baseURI).href
    const descriptor = await probeSource(url, signal, { code: this.trusted })
    return { descriptor, pkgId: await remotePkgId(url, descriptor.validator), stateId: await stateIdOf(url) }
  }

  private recordFor(pkgId: string, source: SourceDescriptor): PackageRecord {
    return {
      pkgId,
      source,
      frameAssets: this.frameAssets(),
      allowOrigins: this.allowOrigins(),
      frameOptions: this.frameOptions(source),
      language: this.frameLanguage(),
      ...(this.trusted ? {} : { untrusted: true }),
      status: 'registered',
      lastPlayed: Date.now(),
      version: VERSION
    }
  }

  /**
   * The learner, as the actor of every statement: `{ name, mail }`. Read by the load, so set it
   * before `src`; not stored, it goes to the frame in the reply it waits for before booting.
   */
  get user(): FrameUser | null {
    return this.userValue
  }

  set user(value: FrameUser | null) {
    this.userValue = value && typeof value.name === 'string' && typeof value.mail === 'string' ? { name: value.name, mail: value.mail } : null
  }

  /**
   * The display and loading options, read when the package is registered so a restarted worker
   * synthesizes the same frame. A bare attribute turns an option on, `off` turns it off.
   */
  private frameOptions(source: SourceDescriptor): FrameOptions | undefined {
    const text = (name: string) => this.getAttribute(name)?.trim() || undefined
    const flag = (name: string) => (this.hasAttribute(name) ? this.getAttribute(name)?.trim() !== 'off' : undefined)
    const resolve = (value: string) => {
      try {
        return new URL(value, document.baseURI).href
      } catch {
        // Not a URL: left out here, as the worker's sanitising of the record would drop it.
        return undefined
      }
    }
    const urls = (name: string) => (text(name) ?? '').split(/\s+/).filter(Boolean).flatMap((value) => resolve(value) ?? [])
    const sourceUrl = 'url' in source && typeof source.url === 'string' ? source.url : undefined

    const options: FrameOptions = {}
    const flags = { frame: 'frame', copyright: 'copyright', icon: 'icon', embed: 'embed', export: 'export', fullScreen: 'fullscreen', reportingIsEnabled: 'reporting' } as const
    for (const [key, name] of Object.entries(flags) as Array<[keyof typeof flags, string]>) {
      const value = flag(name)
      if (value !== undefined) options[key] = value
    }
    // `export` needs a file to offer: `download-url`, or the package URL when there is one.
    const downloadUrl = text('download-url') ?? (options.export ? sourceUrl : undefined)
    if (downloadUrl) {
      const resolved = resolve(downloadUrl)
      if (resolved) options.downloadUrl = resolved
    }
    const embedCode = text('embed-code')
    if (embedCode) options.embedCode = embedCode
    const resizeCode = text('resize-code')
    if (resizeCode) options.resizeCode = resizeCode
    const customCss = urls('custom-css')
    if (customCss.length) options.customCss = customCss
    const customJs = urls('custom-js')
    if (customJs.length) options.customJs = customJs
    // The package URL: the frame's own carries the package hash and changes with every build.
    const activityId = text('activity-id') ?? sourceUrl
    if (activityId) options.activityId = activityId
    const color = text('theme-color')
    if (color && themeColor(color)) options.themeColor = themeColor(color)
    else if (color) console.warn(`[h5p-player] theme-color takes a hex colour, such as #b00020, not ${JSON.stringify(color)}: the content keeps H5P's colours.`)
    return Object.keys(options).length ? options : undefined
  }

  /**
   * Runtime files, as the `runtime` export of `@missing-elements/h5p-runtime`; set before `src`,
   * beats `assets-base`. Needs `frameJs`, `frameCss`, `bootJs`; no `l10nJs`: English.
   */
  get runtime(): FrameAssets | null {
    return this.runtimeValue
  }

  set runtime(value: FrameAssets | null) {
    // A runtime up to 0.2 names h5p-standalone's loader as well, `mainJs`, and is kept with it:
    // the worker still writes the frame document such a runtime's boot script expects.
    const files = value && [value.frameJs, value.frameCss, value.bootJs]
    this.runtimeValue = files && files.every((url) => typeof url === 'string' && url)
      ? {
          ...(typeof value.mainJs === 'string' && value.mainJs ? { mainJs: value.mainJs } : {}),
          frameJs: value.frameJs,
          frameCss: value.frameCss,
          bootJs: value.bootJs,
          ...l10nFile(value.l10nJs),
          fonts: Array.isArray(value.fonts)
            ? value.fonts.filter((font) => font && typeof font === 'object').map(({ family, style, weight, url }) => ({ family, style, weight, url }))
            : []
        }
      : null
  }

  /**
   * The library pack as a bundler emits it (`pack` export of `@missing-elements/h5p-libraries`):
   * `libraries="pack"` plays from it, not jsDelivr. Set before `src`; beats `pack-base`.
   */
  get pack(): LibraryPack | null {
    return this.packValue ? { libraries: this.packValue } : null
  }

  set pack(value: LibraryPack | null) {
    const libraries = Array.isArray(value?.libraries)
      ? packLibrariesIn(
          value.libraries.map((library) => {
            try {
              return { ...library, url: new URL(library.url, document.baseURI).href }
            } catch {
              return null
            }
          })
        )
      : []
    this.packValue = libraries.length ? libraries : null
  }

  /** The `runtime` property, else an `assets-base`, else `frame-assets/` beside the element. */
  private frameAssets(): FrameAssets {
    if (this.runtimeValue) return this.runtimeValue
    const raw = this.getAttribute('assets-base')?.trim()
    if (!raw) return DEFAULT_ASSETS
    return assetsIn(new URL(raw.endsWith('/') ? raw : `${raw}/`, document.baseURI).href)
  }

  /**
   * The element's `lang`, or the one inherited from the page, read by the load. The frame uses the
   * content's own language; this is for a package naming none, else the core stays English.
   */
  private frameLanguage(): string | undefined {
    return languageTag(declaredLanguage(this))
  }


  /** Runs the pre-play download for a host that does not honour `Range`, reporting progress. */
  private runDownload(
    pkgId: string,
    source: SourceDescriptor,
    signal: AbortSignal,
    phase: 'download' | 'libraries',
    onProgress?: () => void
  ): Promise<void> {
    return this.awaitJob({ type: 'download', pkgId, source }, undefined, phase, signal, { onProgress, failureRejects: true })
  }

  /**
   * Has the Jobs worker pull the archive's library spans into the cache, and waits. The job answers
   * `done` however it went (a full store or silent host only shortens it), so this never rejects.
   */
  private runWarm(pkgId: string, source: SourceDescriptor, spans: WarmSpan[], signal: AbortSignal): Promise<void> {
    return this.awaitJob({ type: 'warm', pkgId, source, spans }, WARM_ENTRY, 'warm', signal, { failureRejects: false })
  }

  /**
   * Posts a job to the Jobs worker and waits for its end, relaying progress as `phase`; its
   * messages carry `entry`: none for a download, `WARM_ENTRY` for the warm.
   */
  private awaitJob(
    job: Extract<ToJobsMessage, { type: 'download' | 'warm' }>,
    entry: string | undefined,
    phase: PlayerProgressDetail['phase'],
    signal: AbortSignal,
    { onProgress, failureRejects }: { onProgress?: () => void; failureRejects: boolean }
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const jobs = this.ensureJobs()

      const onMessage = (event: MessageEvent<FromJobsMessage>) => {
        const message = event.data
        if (message.pkgId !== job.pkgId || (message.entry || undefined) !== entry) return

        if (message.type === 'progress') {
          this.emitProgress({ phase, loaded: message.loaded, total: message.total, fraction: fractionOf(message) })
          onProgress?.()
          return
        }

        jobs.removeEventListener('message', onMessage)
        if (message.type === 'done' || !failureRejects) resolve()
        else reject(new PlayerError(message.code, message.message))
      }

      jobs.addEventListener('message', onMessage)
      signal.addEventListener('abort', () => {
        jobs.removeEventListener('message', onMessage)
        resolve()
      })

      this.postToJobs(job)
    })
  }

  /* ---------------------------------------------------------------- Service Worker */

  /**
   * Finds the routes, registering our own worker under an `h5p/` sub-scope unless a host mounted
   * the handlers into theirs, so one at `/` is never displaced. One setup at a time (#49).
   */
  private ensureWorker(): Promise<Routes> {
    // A load starting while the worker is brought up to date (30 s across a major) waits on it.
    if (!this.workerSetup) {
      this.workerSetup = this.setUpWorker().finally(() => {
        this.workerSetup = null
      })
    }
    return this.workerSetup
  }

  private async setUpWorker(): Promise<Routes> {
    if (this.routes && this.registration) {
      if (await stillRegistered(this.registration)) return this.routes

      // Clearing site data unregisters the worker silently; the cached handle looks fine, but its
      // routes fall through to the origin's own index.html, nesting the host page in the frame.
      this.routes = null
      this.registration = null
    }

    const container = serviceWorkers()
    if (!container) {
      throw new PlayerError(
        'no-worker',
        'This browser has no Service Worker support, the page is not on https/localhost, or it is in a frame sandboxed without allow-same-origin'
      )
    }

    const mounted = await this.findMountedRoutes(container)
    if (mounted) {
      this.routes = mounted.routes
      this.registration = mounted.registration
      return mounted.routes
    }

    const swUrl = this.getAttribute('sw')?.trim() || DEFAULT_SW_URL
    const resolved = new URL(swUrl, document.baseURI)

    if (resolved.origin !== location.origin) {
      throw new PlayerError('no-worker', 'The Service Worker script must be served same-origin')
    }

    const scope = new URL('h5p/', resolved).href

    let registration: ServiceWorkerRegistration
    try {
      registration = await container.register(resolved.href, { scope })
    } catch (error) {
      throw new PlayerError('no-worker', `Could not register ${resolved.href}`, { cause: error })
    }

    // Not `navigator.serviceWorker.ready`: that tracks the page's own controller, and for a
    // nested scope like this one it may never resolve.
    await activated(registration)

    this.registration = registration
    this.routes = routesFor(registration.scope)
    await this.ensureCurrentWorker(registration)
    return this.routes
  }

  /** A host that enforces one worker mounts our handlers in theirs; those routes answer `_ping`. */
  private async findMountedRoutes(container: ServiceWorkerContainer): Promise<
    { routes: Routes; registration: ServiceWorkerRegistration } | null
  > {
    if (!container.controller) return null

    try {
      const registration = await container.ready
      const routes = routesFor(registration.scope)
      const response = await fetch(routes.ping, { cache: 'no-store' })
      if (!response.ok) return null

      const body = (await response.json()) as { version?: string }
      warnIfDifferent(body.version)
      return { routes, registration }
    } catch {
      // No worker controls the page, or what controls it does not answer the ping as the mounted
      // handlers do: not the single-worker setup, and the element registers a worker of its own.
      return null
    }
  }

  /**
   * Brings the worker up to the element's version before the frame boots: registering again with an
   * unchanged URL fetches nothing, so the new one would swap in mid-boot under an old document.
   */
  private async ensureCurrentWorker(registration: ServiceWorkerRegistration): Promise<void> {
    const before = await this.workerVersion()
    if (before === null || before === VERSION) return

    // Bounded: offline, the load goes on. Another major cannot serve at all, so it waits longer.
    const wait = majorOf(before) === MAJOR_VERSION ? WORKER_UPDATE_TIMEOUT_MS : WORKER_MAJOR_UPDATE_TIMEOUT_MS
    await withTimeout(updateWorker(registration, wait), wait, undefined)
    // Asked again rather than trusting what the update reported: with `skipWaiting`, a new
    // worker can be active before `update()` has resolved, leaving nothing in `installing`.
    warnIfDifferent((await this.workerVersion()) ?? before)
  }

  /**
   * The worker's version over the control channel, not the `_ping` route, which only answers a
   * client the worker controls, and the page is not. `null` if unknown: it must not fail a load.
   */
  private async workerVersion(): Promise<string | null> {
    try {
      const reply = await this.send({ type: 'ping' }, WORKER_UPDATE_TIMEOUT_MS)
      return reply.ok && reply.type === 'pong' ? reply.version : null
    } catch {
      return null
    }
  }

  /** Sends a control message to the worker and waits for its reply on a private port. */
  private async send(message: ToWorkerMessage, timeoutMs = CONTROL_TIMEOUT_MS): Promise<WorkerReply> {
    const worker = this.registration?.active
    if (!worker) throw new PlayerError('no-worker', 'The Service Worker is not active')

    // A timer of its own rather than `withTimeout`: the port has to be closed when the time is
    // up, or it stays entangled for the GC to find.
    const reply = await new Promise<WorkerReply>((resolve, reject) => {
      const channel = new MessageChannel()
      const timer = setTimeout(() => {
        channel.port1.close()
        reject(new PlayerError('no-worker', `The worker did not answer "${message.type}"`))
      }, timeoutMs)

      channel.port1.onmessage = (event: MessageEvent<WorkerReply>) => {
        clearTimeout(timer)
        // Closed, or every control message leaves an entangled port behind for the GC to find.
        channel.port1.close()
        resolve(event.data)
      }

      worker.postMessage(message, [channel.port2])
    })

    // The structured part travels with the error: deciding to fetch missing libraries needs to
    // know which ones, and for which content type.
    if (!reply.ok) {
      throw new PlayerError(reply.code, reply.message, { missingLibraries: reply.missingLibraries })
    }
    return reply
  }

  /* ---------------------------------------------------------------- Jobs worker */

  /**
   * The carried script first, as a `blob:` URL, then `h5p-jobs.js` if the page's policy refuses it.
   * A host naming its own copy with `jobs` gets that first: no `blob:` violation report.
   */
  private ensureJobs(): JobsWorkerHandle {
    if (this.jobs) return this.jobs

    const named = this.getAttribute('jobs')?.trim()
    const scriptAt = (href: string): JobsScript => ({ label: href, url: () => new URL(href, document.baseURI).href })
    this.jobs = new JobsWorkerHandle(named ? [scriptAt(named), BLOB_JOBS_SCRIPT] : [BLOB_JOBS_SCRIPT, scriptAt(DEFAULT_JOBS_URL)])

    this.jobs.addEventListener('message', (event: MessageEvent<FromJobsMessage>) => {
      const message = event.data
      // A warm reports under a reserved entry name; `runWarm` is listening for it, and a report
      // that reached here as an extraction would surface as one.
      if (message.entry === WARM_ENTRY) return
      if (message.type === 'progress' && message.entry) {
        this.emitProgress({
          phase: 'extract',
          entry: message.entry,
          loaded: message.loaded,
          total: message.total,
          fraction: fractionOf(message)
        })
      }
      if ((message.type === 'done' || message.type === 'failed') && message.entry) {
        if (message.entry === this.prefetching) {
          this.prefetching = null
          this.advancePrefetch()
        }
      }
      if (message.type === 'failed' && message.entry) {
        // An entry that fails to extract is a broken media file, not a broken package: the
        // runtime keeps going, so this is reported without tearing the player down.
        this.dispatchEvent(
          new CustomEvent<PlayerErrorDetail>('error', {
            detail: { code: message.code, message: `${message.entry}: ${message.message}` }
          })
        )
      }
    })

    return this.jobs
  }

  /**
   * Starts the next queued entry, one at a time: these are whole videos, and two in parallel halve
   * the rate of the one the learner reaches first. A demand request goes straight through.
   */
  private advancePrefetch(): void {
    if (this.preload !== 'auto') return
    if (this.prefetching) return

    const next = this.prefetchQueue.shift()
    if (!next) return

    const pkgId = this.internalPkgId
    const source = this.currentSource
    if (!pkgId || !source) return

    this.prefetching = next.entry
    // Marked, so it queues behind anything the runtime is actually waiting on.
    this.postToJobs({ type: 'extract', pkgId, entry: next.entry, location: next.location, source, prefetch: true })
  }

  private postToJobs(message: ToJobsMessage): void {
    if (message.type === 'abort' && !this.jobs) return

    const jobs = this.ensureJobs()
    // A local-file package needs the `File` itself; it is cloned once per job message.
    if (message.type !== 'abort' && this.currentFile && this.currentSource?.type === 'file') {
      jobs.postMessage({ ...message, file: this.currentFile })
      return
    }
    jobs.postMessage(message)
  }

  /* ---------------------------------------------------------------- messages in */

  private stopHearingLateSaves(): void {
    clearTimeout(this.lateSaves)
    window.removeEventListener('message', this.onLateSave)
  }

  /** Only the save, by its token, from a frame that is gone: nothing else of it is the host's now. */
  private onLateSave = (event: MessageEvent<unknown>): void => {
    if (event.origin === location.origin && isUserDataMessage(event.data)) this.onUserData(event.data)
  }

  private onWindowMessage = (event: MessageEvent<unknown>): void => {
    // A page posts strings to itself too (a bundler's hot reload does), and `in` throws on one.
    if (typeof event.data !== 'object' || event.data === null) return
    const data = event.data as FromFrameMessage | H5PResizerMessage
    // The frame is same-origin by construction; anything else claiming to be it is not it.
    if (event.origin !== location.origin) return

    // Before the source check and package filter: the runtime saves as its document goes away,
    // after `internalPkgId` moved on and `event.source` names nothing. The token says which it was.
    if (isUserDataMessage(data)) {
      this.onUserData(data)
      return
    }

    // A statement the previous document sent as the next load replaced it arrives with
    // `event.source` null (Chromium). Only for the package just replaced, and just: null proves little.
    if (
      event.source === null &&
      'channel' in data &&
      data.channel === 'h5p-player' &&
      (data.type === 'xapi' || data.type === 'finished') &&
      data.pkgId !== this.internalPkgId &&
      data.pkgId === this.previousStamp?.pkgId &&
      Date.now() - this.previousAt < LATE_SAVE_MS
    ) {
      this.emitStatement(heldStatement(data))
      return
    }

    if (event.source !== this.iframe.contentWindow) return

    if ('context' in data && data.context === 'h5p') {
      this.onResizerMessage(data)
      return
    }

    if (!('channel' in data) || data.channel !== 'h5p-player') return
    if (this.internalPkgId && data.pkgId !== this.internalPkgId) return

    switch (data.type) {
      case 'need-user-data':
        void this.answerUserData(data.pkgId)
        return

      case 'ready':
        // A frame booted early still says it after its load failed (which ends the load): failed stands.
        if (this.internalState === 'error' && this.load === null) return
        this.setState('ready')
        // Only now: until the content is up, the archive reads that boot it are competing for
        // the same connection, and a 200 MB video would make the player itself slower to appear.
        this.advancePrefetch()
        this.dispatchEvent(
          new CustomEvent<ReadyDetail>('ready', {
            detail: {
              pkgId: data.pkgId,
              source: this.source,
              metadata: this.metadata,
              revision: this.internalRevision,
              libraryBundle: this.libraryBundle,
              downgradedLibraries: this.downgradedLibraries
            }
          })
        )
        return

      case 'xapi':
      case 'finished':
        this.emitStatement(heldStatement(data))
        return

      case 'error':
        this.dispatchEvent(
          new CustomEvent<PlayerErrorDetail>('error', {
            detail: { code: 'runtime', message: data.message }
          })
        )
        // Before `ready` an error is a failed boot. After it the content is up and likely working
        // (errors are routine), so the state stays: hiding on `error` would hide working content.
        if (this.internalState !== 'ready') this.setState('error')
        return

      case 'relay':
        this.handleWorkerRequest(data.payload)
    }
  }

  /**
   * Answers the frame's request for saved state, with a fresh token for its saves. A value saved
   * against another build goes as `null` (the runtime shows 'content has changed' and deletes it).
   */
  private async answerUserData(pkgId: string): Promise<void> {
    const mode = this.loadResumeMode
    const cleared = this.cleared
    let entries: UserDataEntry[] = []
    if (mode === 'host') {
      entries = (this.hostUserData ?? []).map(({ dataType, subContentId, data }) => ({
        dataType: String(dataType),
        subContentId: String(subContentId),
        data: data === null ? null : String(data)
      }))
    } else if (mode === 'device') {
      const stateId = this.internalStateId ?? pkgId
      let rows: Awaited<ReturnType<typeof readUserData>> = []
      try {
        // Saved before the state was kept by address: under a package id, this build's or a deploy's before.
        const since = this.cleared?.stateId === stateId ? this.cleared.at : 0
        if (stateId !== pkgId) await adoptOlder(stateId, [pkgId, ...this.earlierIds], since)
        if (pkgId !== this.internalPkgId) return
        // From here the address is this build's: a tab left on other content cannot save over it.
        await holdAddress(stateId, { build: pkgId, revision: this.internalRevision })
        rows = await readUserData(stateId)
      } catch {
        // No store, no state: the content starts over, and the saves to come will fail the same way.
      }
      if (pkgId !== this.internalPkgId) return
      entries = offered(rows, pkgId, this.internalRevision)
    }

    // A clear while this looked: nothing is handed over, and the session it closed stays closed.
    const withdrawn = this.cleared !== cleared
    if (withdrawn) entries = []
    const session = createNonce()
    if (!withdrawn) {
      this.userDataMode = mode
      this.userDataSession = session
    }
    const preload: UserDataPreload = {
      channel: 'h5p-player',
      type: 'user-data',
      session,
      saveInterval: this.loadSaveInterval,
      entries,
      ...(this.userValue ? { user: this.userValue } : {})
    }
    this.iframe.contentWindow?.postMessage(preload, location.origin)
  }

  /** The runtime saved a value, or deleted one. Kept here, or handed to the host, and told either way. */
  private onUserData(message: Extract<FromFrameMessage, { type: 'user-data' }>): void {
    if (!this.userDataSession || message.session !== this.userDataSession) return
    // A frame booted for a named learner carries the shim without `resume`, and a content type
    // may save through it; with `resume` off the host asked for no `userdata` events.
    if (this.userDataMode === 'off') return
    const { pkgId, dataType, subContentId, data } = message
    const previous = this.previousStamp
    const revision =
      pkgId === this.internalPkgId
        ? this.internalRevision
        : previous && previous.pkgId === pkgId
          ? previous.revision
          : null

    if (this.userDataMode === 'device') {
      const stateId = pkgId === this.internalPkgId ? this.internalStateId : previous?.pkgId === pkgId ? previous.stateId : null
      const kept = stateId ?? pkgId
      const write =
        data === null
          ? // Under the package's own id too, where a row from before the state was kept by address sits.
            Promise.all([...new Set([kept, pkgId])].map((under) => removeUserData(under, dataType, subContentId, { build: pkgId, revision })))
          : writeUserData({ pkgId: kept, build: pkgId, dataType, subContentId, revision, data, updatedAt: Date.now() })
      write.catch(() => {
        // Storage refused or gone. The content keeps running; the host hears the save below and
        // can keep it itself.
      })
    }

    this.dispatchEvent(
      new CustomEvent<UserDataDetail>('userdata', {
        detail: { pkgId, revision, dataType, subContentId, data }
      })
    )
  }

  /** The worker can also reach the element directly when the page itself is controlled. */
  private onServiceWorkerMessage = (event: MessageEvent<FromWorkerMessage>): void => {
    if (event.data?.type === 'need-job' || event.data?.type === 'need-file') {
      this.handleWorkerRequest(event.data)
    }
  }

  private handleWorkerRequest(message: FromWorkerMessage): void {
    // A bundle's or a pack part's large entry is extracted under its own package id.
    const attached = this.attachedSources.get(message.pkgId)
    if (message.pkgId !== this.internalPkgId && !(attached && message.type === 'need-job')) return

    if (message.type === 'need-file') {
      if (!this.currentFile) return
      // The worker is waiting on this with a timeout of its own; a failure here surfaces there.
      // One that cannot read the File (#309) gets the stored copy it reads next time.
      const source = this.currentSource
      this.send({ type: 'file', pkgId: message.pkgId, file: this.currentFile })
        .then((handed) => {
          if (handed.ok && handed.type === 'ack' && handed.unreadable && source) this.postToJobs({ type: 'download', pkgId: message.pkgId, source })
        })
        .catch(() => {})
      return
    }

    const source = message.pkgId === this.internalPkgId ? this.currentSource : attached
    if (!source) return
    this.postToJobs({
      type: 'extract',
      pkgId: message.pkgId,
      entry: message.entry,
      location: message.location,
      source
    })
  }

  /* ---------------------------------------------------------------- H5P's resizer protocol */

  /**
   * The embedder half of H5P's own iframe resizing, as `h5p-resizer.js` does for h5p.org embeds.
   * H5P drives it from the `resize` events content types raise; the frame's DOM cannot tell.
   */
  private onResizerMessage(message: H5PResizerMessage): void {
    const respond = (action: string, payload: Record<string, unknown> = {}) => {
      this.iframe.contentWindow?.postMessage({ ...payload, context: 'h5p', action }, location.origin)
    }

    switch (message.action) {
      case 'hello':
        // Until answered the frame keeps full height and reports no size. The dropped measurement
        // is a forced layout, as in h5p-resizer.js: else Chrome gives the content a stale width.
        this.iframe.getBoundingClientRect()
        window.addEventListener('resize', this.onWindowResize)
        respond('hello')
        return

      case 'prepareResize': {
        const { scrollHeight = 0, clientHeight = 0 } = message
        if (this.iframe.clientHeight === scrollHeight && scrollHeight === clientHeight) return

        // Let the content fall back to its own height before it measures, so a shrink is seen.
        if (this.autoResizes && clientHeight > 0) this.writeHeight(clientHeight)
        respond('resizePrepared')
        return
      }

      case 'resize': {
        const height = message.scrollHeight ?? 0
        if (height <= 0) return

        this.dispatchEvent(new CustomEvent<PlayerResizeDetail>('resize', { detail: { height } }))
        if (this.autoResizes) this.writeHeight(height)
        return
      }
    }
  }

  private writeHeight(pixels: number): void {
    this.style.height = `${pixels}px`
    this.writtenHeight = this.style.height
  }

  /** Tells the content to lay out again when the window changes, as the reference embedder does. */
  private onWindowResize = (): void => {
    this.iframe.contentWindow?.postMessage({ context: 'h5p', action: 'resize' }, location.origin)
  }

  /* ---------------------------------------------------------------- events out */

  private setState(state: PlayerState): void {
    if (this.internalState === state) return
    this.internalState = state
    this.setAttribute('state', state)
    this.dispatchEvent(new CustomEvent<PlayerStateChangeDetail>('statechange', { detail: { state } }))
  }

  /** Dispatches a statement from the content, or holds it until the revision is known. */
  private emitStatement(held: HeldStatement): void {
    const previous = this.previousStamp
    if (previous && held.pkgId === previous.pkgId && held.pkgId !== this.internalPkgId) {
      this.dispatchStatement(held, previous.revision)
      return
    }
    if (!this.revisionSettled) {
      this.heldStatements.push(held)
      return
    }
    this.dispatchStatement(held, this.internalRevision)
  }

  private releaseStatements(): void {
    const held = this.heldStatements
    this.heldStatements = []
    for (const each of held) this.dispatchStatement(each, this.internalRevision)
  }

  /**
   * The page is going away, or may be (a hidden phone tab is often never shown again): held
   * statements go out now, revision or not. Mobile fires `visibilitychange` reliably.
   */
  private onPageHidden = (event: Event): void => {
    if (event.type === 'visibilitychange' && document.visibilityState !== 'hidden') return
    this.releaseStatements()
  }

  /** `context.revision` and `context.platform` go in here, the one place a statement leaves. */
  private dispatchStatement({ type, statement, verb }: HeldStatement, revision: string | null): void {
    const stamped = withProvenance(statement, revision, platformOf(VERSION))
    const detail = type === 'xapi' ? { statement: stamped, verb } : { statement: stamped }
    this.dispatchEvent(new CustomEvent(type, { detail }))
  }

  private emitProgress(detail: PlayerProgressDetail): void {
    this.dispatchEvent(new CustomEvent<PlayerProgressDetail>('progress', { detail }))
  }

  private fail(error: unknown): void {
    const code: ErrorCode = error instanceof PlayerError ? error.code : 'network'
    const message = error instanceof Error ? error.message : String(error)
    const missingLibraries = error instanceof PlayerError ? error.missingLibraries : undefined

    // A package that failed to load is not loaded: its `playing` lock goes, so another load, here
    // or in another tab, may evict what it left, and any job still running for it stops.
    this.abortLoad()
    // No revision will come now: what a frame booted early still sends goes out as it comes.
    this.revisionSettled = true
    this.setState('error')
    this.dispatchEvent(
      new CustomEvent<PlayerErrorDetail>('error', { detail: { code, message, missingLibraries } })
    )
  }
}

/* ------------------------------------------------------------------ helpers */

/** A statement from the content, and the package whose frame sent it. */
interface HeldStatement {
  type: 'xapi' | 'finished'
  pkgId: string
  statement: unknown
  verb?: string
}

/** What an index hands the load: the media worth starting early, and the spans worth pulling first. */
interface IndexResult {
  /** The entries the worker flagged as needing a background inflate, if it flagged any. */
  prefetch: PrefetchEntry[]
  warm: WarmSpan[]
  /** `h5p.json`'s title, which names the frame for assistive technology. */
  title?: string
  /** The xAPI `context.revision`; absent from a worker older than the element. */
  revision?: string
  /** `h5p.json`'s metadata and content type; absent from a worker older than the element. */
  metadata?: ContentMetadata
  mainLibrary?: string
  /** For a deep index: the libraries served at an older minor than asked for. */
  downgraded?: DowngradedLibrary[]
}

/**
 * What a screen reader announces for the frame: "frame, <title>". The package's own title says
 * which content it is; the generic name is for before indexing, and for a `h5p.json` with no title.
 */
const FRAME_TITLE = 'H5P content'

function frameTitle(title: string | undefined): string {
  const trimmed = title?.trim()
  return trimmed ? trimmed : FRAME_TITLE
}

function nothingIndexed(): IndexResult {
  return { prefetch: [], warm: [] }
}

function indexResultOf(reply: WorkerReply): IndexResult {
  if (!reply.ok || reply.type !== 'indexed') return nothingIndexed()
  return {
    prefetch: reply.prefetch ?? [],
    warm: reply.warm ?? [],
    title: reply.title,
    revision: reply.revision,
    metadata: reply.metadata,
    mainLibrary: reply.mainLibrary,
    downgraded: reply.downgraded
  }
}

/** The indexes of pack copies read on this page, by folder: a load indexes several times. */
const packIndexes = new Map<string, Promise<Array<PackLibrary & { url: string }>>>()

/**
 * The index of a pack copy at `base`, read once a page. Kept in the Cache API as last read so
 * planning works offline; the network is asked first, so a replaced copy is read anew.
 */
function packIndexAt(base: string): Promise<Array<PackLibrary & { url: string }>> {
  let reading = packIndexes.get(base)
  if (!reading) {
    reading = readPackIndex(base)
    packIndexes.set(base, reading)
    reading.catch(() => packIndexes.delete(base))
  }
  return reading
}

async function readPackIndex(base: string): Promise<Array<PackLibrary & { url: string }>> {
  const url = new URL('index.json', base).href
  const cache = await caches.open(PACK_INDEX_CACHE).catch(() => null)
  let response: Response
  try {
    response = await fetch(url, { cache: 'no-cache' })
    if (!response.ok) throw new PlayerError('network', `${url} returned ${response.status}`)
    await cache?.put(url, response.clone()).catch(() => {})
  } catch (error) {
    const kept = await cache?.match(url).catch(() => undefined)
    if (!kept) throw error instanceof PlayerError ? error : new PlayerError('network', `${url} could not be read`, { cause: error })
    response = kept
  }
  const index = (await response.json().catch(() => null)) as { libraries?: unknown } | null
  const entries = Array.isArray(index?.libraries) ? index.libraries : []
  const libraries = packLibrariesIn(
    entries.map((entry: unknown) =>
      entry && typeof entry === 'object' && typeof (entry as { folder?: unknown }).folder === 'string'
        ? { ...entry, url: new URL(`${(entry as { folder: string }).folder}.h5p`, base).href }
        : null
    )
  )
  if (libraries.length === 0) throw new PlayerError('bad-archive', `${url} is not the index of a library pack`)
  return libraries
}

/** The manifest's metadata with the content type, as `metadata` gives them; `null` with neither. */
function packageMetadata({ metadata, mainLibrary }: { metadata?: ContentMetadata; mainLibrary?: string }): PackageMetadata | null {
  return metadata || mainLibrary ? { ...metadata, ...(mainLibrary ? { mainLibrary } : {}) } : null
}

/** A statement from the frame in the shape `emitStatement` holds it. */
function heldStatement(data: Extract<FromFrameMessage, { type: 'xapi' | 'finished' }>): HeldStatement {
  return data.type === 'xapi'
    ? { type: 'xapi', pkgId: data.pkgId, statement: data.statement, verb: data.verb }
    : { type: 'finished', pkgId: data.pkgId, statement: data.statement }
}

/**
 * How far a job has got. Capped at 1: a download's total is the probe's, and jsDelivr answers a
 * ranged request with its compressed copy's length, so the file arrives past it.
 */
function fractionOf(message: { loaded: number; total: number | null }): number | null {
  return message.total ? Math.min(1, message.loaded / message.total) : null
}

/** A token the frame cannot guess: which document's saves the element accepts. */
function createNonce(): string {
  return randomHex(16)
}

/**
 * The page's Service Worker container, or `null` where it has none. Not an `in` check: in a frame
 * sandboxed without `allow-same-origin` the property is there and reading it throws (#57).
 */
function serviceWorkers(): ServiceWorkerContainer | null {
  try {
    return navigator.serviceWorker ?? null
  } catch {
    return null
  }
}

/**
 * False once a registration has been torn down, which clearing site data does silently. Another
 * registration at the scope does not count: this one has no worker once its clients go.
 */
async function stillRegistered(registration: ServiceWorkerRegistration): Promise<boolean> {
  try {
    const current = await serviceWorkers()?.getRegistration(registration.scope)
    return current === registration && current.active != null
  } catch {
    // A registration that cannot be asked about is as good as gone: the load registers again.
    return false
  }
}

/**
 * Resolves when this registration's newest worker is activated, not the old one about to be
 * replaced. Bounded while an older worker can serve: a host worker may sit in `waiting`.
 */
function activated(registration: ServiceWorkerRegistration, wait = WORKER_UPDATE_TIMEOUT_MS): Promise<ServiceWorker> {
  const running = registration.active?.state === 'activated' ? registration.active : null
  const worker = registration.installing ?? registration.waiting ?? registration.active
  if (!worker) return Promise.reject(new PlayerError('no-worker', 'The registration has no worker'))
  if (worker.state === 'activated') return Promise.resolve(worker)

  const settled = new Promise<ServiceWorker>((resolve, reject) => {
    const onChange = () => {
      if (worker.state === 'activated') {
        worker.removeEventListener('statechange', onChange)
        resolve(registration.active ?? worker)
      } else if (worker.state === 'redundant') {
        worker.removeEventListener('statechange', onChange)
        if (running && running !== worker) resolve(running)
        else reject(new PlayerError('no-worker', 'The Service Worker became redundant'))
      }
    }
    worker.addEventListener('statechange', onChange)
  })
  return running && running !== worker ? withTimeout(settled, wait, running) : settled
}

/**
 * Fetches the registration's script and, when its bytes changed, waits up to `wait` for the new
 * worker to take over (`mountH5P` skips waiting). Settles quietly when nothing new was installed.
 */
async function updateWorker(registration: ServiceWorkerRegistration, wait: number): Promise<void> {
  try {
    await registration.update()
    if (registration.installing || registration.waiting) await activated(registration, wait)
  } catch {
    // Offline, a refused script, a worker that failed to install: the running one serves.
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms)
  })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}

/** A version's major, `0` of `0.10.0`; `NaN` for what is not a version, which matches no major. */
function majorOf(version: string): number {
  return Number(/^(\d+)\./.exec(version)?.[1] ?? NaN)
}

function warnIfDifferent(workerVersion: string | undefined): void {
  if (workerVersion && workerVersion !== VERSION) {
    console.warn(
      `[h5p-player] element is ${VERSION} but the Service Worker is ${workerVersion}. ` +
        'If this persists after a reload, re-copy h5p-sw.js so the two match.'
    )
  }
}

if (!customElements.get('h5p-player')) {
  customElements.define('h5p-player', H5PPlayerElement)
}

declare global {
  interface HTMLElementTagNameMap {
    'h5p-player': H5PPlayerElement
  }
}

export default H5PPlayerElement
